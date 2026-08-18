from __future__ import annotations

import argparse
import json
import math
import sys
from collections import deque
from pathlib import Path
from time import perf_counter, sleep

import numpy as np


REPO_ROOT = Path(__file__).resolve().parents[1]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from realtime.echo_canceller import EchoCancellationConfig, RealtimeEchoCanceller, WasapiLoopbackReference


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
        return {"source": "synthetic", "queued_frames": len(self.frames)}


def rms(samples: np.ndarray) -> float:
    return math.sqrt(float(np.mean(np.square(samples.astype(np.float64)))))


def synthetic_benchmark(seconds: int, delay_ms: int) -> dict[str, object]:
    config = EchoCancellationConfig(enabled=True, stream_delay_ms=delay_ms)
    sample_rate = config.sample_rate
    frame_samples = int(sample_rate * config.frame_ms / 1000)
    count = seconds * sample_rate
    time_axis = np.arange(count) / sample_rate
    rng = np.random.default_rng(17)
    # A changing, colored wide-band signal is a closer AEC stress test than a
    # stationary sine wave, whose periodicity makes delay estimates ambiguous.
    reference_noise = np.convolve(rng.normal(0, 1, count), np.ones(5) / 5, mode="same")
    reference_envelope = 0.35 + 0.65 * np.sin(2 * np.pi * 0.9 * time_axis) ** 2
    reference = (reference_noise / np.std(reference_noise) * 4500 * reference_envelope).astype(np.int16)
    near_end = np.zeros(count, dtype=np.int16)
    delay_samples = int(sample_rate * delay_ms / 1000)
    echo = np.zeros(count, dtype=np.int16)
    echo[delay_samples:] = (reference[:-delay_samples].astype(np.float32) * 0.45).astype(np.int16)
    microphone = np.clip(near_end.astype(np.int32) + echo.astype(np.int32), -32768, 32767).astype(np.int16)
    frames = [reference[offset : offset + frame_samples] for offset in range(0, count, frame_samples)]
    canceller = RealtimeEchoCanceller(config, reference=SequenceReference(frames))

    started_at = perf_counter()
    output = np.frombuffer(canceller.process(microphone.tobytes(), received_at=float(seconds)), dtype=np.int16)
    wall_ms = (perf_counter() - started_at) * 1000.0
    converged = slice(sample_rate, None)
    input_error = rms(microphone[converged])
    output_error = rms(output[converged])
    return {
        "mode": "synthetic",
        "audio_seconds": seconds,
        "wall_ms": round(wall_ms, 2),
        "realtime_factor": round(wall_ms / (seconds * 1000.0), 5),
        "echo_suppression_db": round(20.0 * math.log10(input_error / max(output_error, 1e-9)), 2),
        "input_rms": round(rms(microphone[converged]), 2),
        "output_rms": round(rms(output[converged]), 2),
        "near_end_rms": round(rms(near_end[converged]), 2),
        "diagnostics": canceller.diagnostics(),
    }


def live_capture_smoke(seconds: int) -> dict[str, object]:
    config = EchoCancellationConfig(enabled=True)
    reference = WasapiLoopbackReference(config)
    started_at = perf_counter()
    reference.start()
    sleep(seconds)
    diagnostics = reference.diagnostics()
    reference.close()
    return {
        "mode": "live_wasapi_capture",
        "wall_ms": round((perf_counter() - started_at) * 1000.0, 2),
        "diagnostics": diagnostics,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Benchmark optional Windows WebRTC echo cancellation")
    parser.add_argument("--seconds", type=int, default=8)
    parser.add_argument("--delay-ms", type=int, default=50)
    parser.add_argument("--live-capture", action="store_true")
    args = parser.parse_args()
    result = live_capture_smoke(args.seconds) if args.live_capture else synthetic_benchmark(args.seconds, args.delay_ms)
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
