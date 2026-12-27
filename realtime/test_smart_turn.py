import asyncio
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock

import numpy as np
from .smart_turn import PauseDetector
from .test_vad_session import make_session


class TestSmartTurn(unittest.IsolatedAsyncioTestCase):
    async def test_long_instruction_keeps_clause_after_brief_pause(self):
        vad = make_session([0.9] * 32 + [0.1] * 7 + [0.9] * 6 + [0.1] * 8)
        vad.generating = False
        detector = PauseDetector(SimpleNamespace(cleanup=AsyncMock()))
        detector.predict = AsyncMock(return_value=True)
        frame = np.ones(1024, dtype=np.float32)
        for i in range(53):
            status = detector.poll(vad, vad.push_chunk(frame))
            self.assertEqual(status, "speech_end" if i == 52 else "listening")
            if detector.job:
                await detector.job
        self.assertEqual(vad.consume_completed_timing().vad_tail_ms, 512)
        await detector.close()

    async def exercise(self, complete, resume=False, failure=False):
        vad = make_session([0.9] * 2 + [0.1] * 3 + [0.9 if resume else 0.1] + [0.1] * 13)
        vad.generating = False
        analyzer = SimpleNamespace(
            clear=lambda: None, append_audio=lambda *args: None,
            analyze_end_of_turn=AsyncMock(return_value=(
                SimpleNamespace(name="COMPLETE" if complete else "INCOMPLETE"), object())),
            cleanup=AsyncMock(),
        )
        if failure:
            analyzer.analyze_end_of_turn.side_effect = RuntimeError("unavailable")
        detector = PauseDetector(analyzer)
        def feed():
            return detector.poll(vad, vad.push_chunk(np.ones(1024, dtype=np.float32)))
        for _ in range(5):
            self.assertEqual(feed(), "listening")
        await detector.job
        if resume:
            self.assertEqual(feed(), "listening")
            self.assertIsNone(detector.job)
        elif complete and not failure:
            for _ in range(5):
                self.assertEqual(feed(), "listening")
            self.assertEqual(feed(), "speech_end")
            self.assertEqual(vad.consume_completed_timing().vad_tail_ms, 576)
        else:
            for _ in range(9):
                self.assertEqual(feed(), "listening")
            self.assertEqual(feed(), "speech_end")
        await detector.close()
        analyzer.cleanup.assert_awaited_once()

    async def test_early_complete(self):
        await self.exercise(True)

    async def test_resumed_speech_invalidates_prediction(self):
        await self.exercise(True, resume=True)

    async def test_incomplete_falls_back_to_silence(self):
        await self.exercise(False)

    async def test_inference_failure_falls_back_to_silence(self):
        await self.exercise(True, failure=True)

    async def test_early_path_needs_two_high_scores_on_same_pause(self):
        for scores,expected in [([(.99,True),(.99,True)],3),([(.9557,True),(.9768,True)],6),([(.89,True),(.86,True)],7),([(.96,True),(.51,True)],8),([(.70,True)],8)]:
            vad=make_session([.95]*29+[.05]*8)
            vad.generating=False
            detector=PauseDetector(SimpleNamespace(cleanup=AsyncMock()))
            detector.predict=AsyncMock(side_effect=scores)
            for i in range(29+expected):
                status=detector.poll(vad,vad.push_chunk(np.ones(1024,dtype=np.float32)))
                if detector.job:
                    await detector.job
                self.assertEqual(status,"speech_end" if i==28+expected else "listening")
            await detector.close()
