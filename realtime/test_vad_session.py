from __future__ import annotations

import unittest

import numpy as np

from .vad_session import RealtimeSession, VADConfig


class FakeVad:
    def __init__(self, probabilities: list[float]):
        self.probabilities = iter(probabilities)

    def reset(self) -> None:
        pass

    def __call__(self, _chunk: np.ndarray, _sample_rate: int) -> float:
        return next(self.probabilities)


def make_session(probabilities: list[float]) -> RealtimeSession:
    session = RealtimeSession.__new__(RealtimeSession)
    session.config = VADConfig(threshold=0.6, min_speech_ms=384, min_silence_ms=800)
    session.vad = FakeVad(probabilities)
    session.min_speech = int(session.config.sample_rate * session.config.min_speech_ms / 1000)
    session.min_silence = int(session.config.sample_rate * session.config.min_silence_ms / 1000)
    session.preroll_frames = 1
    session.reset()
    session.generating = True
    return session


class RealtimeSessionBargeInTest(unittest.TestCase):
    def test_speech_interrupts_when_the_normal_speaking_boundary_is_reached(self) -> None:
        session = make_session([0.8] * 6)
        frame = np.zeros(1024, dtype=np.float32)

        for _ in range(5):
            self.assertEqual(session.push_chunk(frame), "listening")
        self.assertEqual(session.push_chunk(frame), "interrupt")
        self.assertTrue(session.speaking)
        self.assertTrue(session.interrupt)

    def test_subthreshold_audio_does_not_interrupt_agent(self) -> None:
        session = make_session([0.55] * 6)
        frame = np.zeros(1024, dtype=np.float32)

        for _ in range(6):
            self.assertEqual(session.push_chunk(frame), "listening")
        self.assertFalse(session.speaking)
        self.assertFalse(session.interrupt)


if __name__ == "__main__":
    unittest.main()
