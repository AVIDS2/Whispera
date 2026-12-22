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
    session.config = VADConfig()
    session.vad = FakeVad(probabilities)
    session.min_speech = int(session.config.sample_rate * session.config.min_speech_ms / 1000)
    session.min_silence = int(session.config.sample_rate * session.config.min_silence_ms / 1000)
    session.preroll_frames = 1
    session.reset()
    session.generating = True
    return session


class RealtimeSessionBargeInTest(unittest.TestCase):
    def test_speech_interrupts_when_the_normal_speaking_boundary_is_reached(self) -> None:
        session = make_session([0.8] * 2)
        frame = np.zeros(1024, dtype=np.float32)

        self.assertEqual(session.push_chunk(frame), "listening")
        self.assertEqual(session.push_chunk(frame), "interrupt")
        self.assertTrue(session.speaking)
        self.assertTrue(session.interrupt)

    def test_interrupt_does_not_discard_later_frames_in_capture_packet(self):
        session = make_session([0.9] * 4)
        pcm = np.arange(4096, dtype=np.float32)
        self.assertEqual(session.push_chunk(pcm), "interrupt")
        np.testing.assert_array_equal(session.get_audio(), pcm)

    def test_worklet_slices_keep_all_samples_without_silence_padding(self):
        session = make_session([0.9] * 2)
        pcm = np.arange(2048, dtype=np.float32)
        for frame in np.split(pcm, 4):
            status = session.push_chunk(frame)
        self.assertEqual(status, "interrupt")
        np.testing.assert_array_equal(session.get_audio(), pcm)

    def test_next_packet_after_silence_retains_following_speech(self):
        session = make_session([0.9] * 2 + [0.1] * 13 + [0.9] * 2)
        session.generating = False
        pcm = np.arange(17 * 1024, dtype=np.float32)
        self.assertEqual(session.push_chunk(pcm[:-512]), "speech_end")
        session.get_audio()
        session.push_chunk(pcm[-512:])
        np.testing.assert_array_equal(session.get_audio(), pcm[-2048:])

    def test_subthreshold_audio_does_not_interrupt_agent(self) -> None:
        session = make_session([0.45] * 2)
        frame = np.zeros(1024, dtype=np.float32)

        for _ in range(2):
            self.assertEqual(session.push_chunk(frame), "listening")
        self.assertFalse(session.speaking)
        self.assertFalse(session.interrupt)


if __name__ == "__main__":
    unittest.main()
