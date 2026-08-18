from __future__ import annotations

import math
import importlib.util
import unittest
from collections import deque

import numpy as np

from .echo_canceller import EchoCancellationConfig, RealtimeEchoCanceller


class SequenceReference:
    def __init__(self, frames: list[np.ndarray]):
        self.frames = deque(frames)

    def start(self) -> None:
        return None

    def close(self) -> None:
        return None

    def frame_for(self, _target_time: float) -> np.ndarray | None:
        return self.frames.popleft() if self.frames else None

    def diagnostics(self) -> dict[str, object]:
        return {"source": "test_sequence", "queued_frames": len(self.frames)}


@unittest.skipUnless(importlib.util.find_spec("aec_audio_processing"), "optional AEC wheel not installed")
class RealtimeEchoCancellerTests(unittest.TestCase):
    def setUp(self) -> None:
        self.config = EchoCancellationConfig(enabled=True, stream_delay_ms=50)
        self.frame_samples = int(self.config.sample_rate * self.config.frame_ms / 1000)

    def test_preserves_stream_length_across_unaligned_chunks(self) -> None:
        reference = SequenceReference([np.zeros(self.frame_samples, dtype=np.int16) for _ in range(4)])
        canceller = RealtimeEchoCanceller(self.config, reference=reference)
        first = np.arange(223, dtype=np.int16).tobytes()
        second = np.arange(417, dtype=np.int16).tobytes()

        first_output = canceller.process(first, received_at=1.0)
        second_output = canceller.process(second, received_at=1.03)

        self.assertEqual(len(first_output), self.frame_samples * 2)
        self.assertEqual(len(first_output) + len(second_output), len(first) + len(second))
        self.assertEqual(canceller.diagnostics()["pending_samples"], 0)

    def test_suppresses_synthetic_far_end_echo_without_erasing_near_end(self) -> None:
        sample_rate = self.config.sample_rate
        seconds = 8
        sample_count = sample_rate * seconds
        time_axis = np.arange(sample_count) / sample_rate
        reference_audio = (np.sin(2 * np.pi * 440 * time_axis) * 7000).astype(np.int16)
        rng = np.random.default_rng(7)
        near_end = rng.normal(0, 500, sample_count).astype(np.int16)
        delay_samples = int(sample_rate * self.config.stream_delay_ms / 1000)
        echo = np.zeros(sample_count, dtype=np.int16)
        echo[delay_samples:] = (reference_audio[:-delay_samples].astype(np.float32) * 0.45).astype(np.int16)
        microphone = np.clip(
            near_end.astype(np.int32) + echo.astype(np.int32),
            -32768,
            32767,
        ).astype(np.int16)
        frames = [
            reference_audio[offset : offset + self.frame_samples]
            for offset in range(0, sample_count, self.frame_samples)
        ]
        canceller = RealtimeEchoCanceller(self.config, reference=SequenceReference(frames))

        output = np.frombuffer(canceller.process(microphone.tobytes(), received_at=seconds), dtype=np.int16)

        converged = slice(sample_rate, None)
        input_error = self._rms(microphone[converged].astype(np.float64) - near_end[converged])
        output_error = self._rms(output[converged].astype(np.float64) - near_end[converged])
        improvement_db = 20.0 * math.log10(input_error / max(output_error, 1e-9))
        self.assertGreater(improvement_db, 8.0)
        self.assertLess(canceller.diagnostics()["average_processing_ms"], 1.0)

    def test_near_end_voice_remains_correlated_when_reference_is_silent(self) -> None:
        sample_rate = self.config.sample_rate
        seconds = 3
        time_axis = np.arange(sample_rate * seconds) / sample_rate
        near_end = (
            np.sin(2 * np.pi * 183 * time_axis) * 2500
            + np.sin(2 * np.pi * 366 * time_axis) * 900
        ).astype(np.int16)
        frames = [np.zeros(self.frame_samples, dtype=np.int16) for _ in range(seconds * 100)]
        canceller = RealtimeEchoCanceller(self.config, reference=SequenceReference(frames))

        output = np.frombuffer(canceller.process(near_end.tobytes(), received_at=seconds), dtype=np.int16)
        # WebRTC APM has a short startup transient and a small filter delay.
        near_end = near_end[sample_rate // 2 :]
        output = output[sample_rate // 2 :]

        correlations = []
        for lag in range(-self.frame_samples, self.frame_samples + 1):
            if lag >= 0:
                left, right = near_end[lag:], output[: output.size - lag or None]
            else:
                left, right = near_end[: near_end.size + lag], output[-lag:]
            correlations.append(float(np.corrcoef(left, right)[0, 1]))
        self.assertGreater(max(correlations), 0.9)
        self.assertGreater(self._rms(output) / self._rms(near_end), 0.7)

    @staticmethod
    def _rms(samples: np.ndarray) -> float:
        return math.sqrt(float(np.mean(np.square(samples))))


if __name__ == "__main__":
    unittest.main()
