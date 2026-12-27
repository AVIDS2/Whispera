"""Pipecat end-of-turn prediction. Silero remains the only speech/interrupt detector."""
import asyncio
import logging
import os
from time import perf_counter

import numpy as np

log = logging.getLogger(__name__)


class PauseDetector:
    def __init__(self, analyzer):
        self.analyzer = analyzer
        self.job = None
        self.pause_id = None
        self.retry = False
        self.score = 0.0

    @classmethod
    async def create(cls):
        def load():
            from pipecat.audio.turn.smart_turn.local_smart_turn_v3 import LocalSmartTurnAnalyzerV3
            analyzer = LocalSmartTurnAnalyzerV3(sample_rate=16000, cpu_count=min(3, os.cpu_count() or 1))
            analyzer.set_sample_rate(16000)
            return analyzer
        try:
            return cls(await asyncio.to_thread(load))
        except Exception as exc:
            log.warning("Smart Turn unavailable (%s), using silence fallback", type(exc).__name__)
            return None

    async def predict(self, frames):
        try:
            self.analyzer.clear()
            pcm = (np.concatenate(frames).clip(-1, 32767 / 32768) * 32768).astype("<i2")
            self.analyzer.append_audio(pcm.tobytes(), True)
            state, metrics = await asyncio.wait_for(self.analyzer.analyze_end_of_turn(), 0.35)
            score = float(getattr(metrics, "probability", 0.0))
            if os.getenv("JARVIS_QA_ENDPOINTS")=="1":
                log.warning("Smart Turn endpoint confidence %.4f", score)
            return score, metrics is not None and state.name == "COMPLETE"
        except Exception as exc:
            log.warning("Smart Turn prediction failed (%s), using silence fallback", type(exc).__name__)
            return False

    def poll(self, vad, status):
        # Never await inference on the WebSocket input path. Resuming speech
        # invalidates a pending result, even if it arrives during a later pause.
        if status != "listening" or not vad.speaking or not vad.silence_samples:
            if self.job:
                self.job.cancel()
                self.job = None
            self.pause_id = None
            return status
        if self.pause_id != vad.pause_id and vad.silence_samples >= vad.config.chunk_window:
            if self.job:
                self.job.cancel()
            self.pause_id = vad.pause_id
            self.retry = False
            self.score = 0.0
            self.job = asyncio.create_task(self.predict(vad.buffer[-125:]))
        # A short greeting is often followed by a breath and the actual request.
        seconds = vad.speech_samples / vad.config.sample_rate
        # Preserve 512 ms for uncertain long utterances. Even two strong
        # scores may miss a clause break. Only two exceptionally strong
        # estimates permit the 192 ms path.
        minimum = 9 if seconds < 0.55 else (4 if seconds < 1.2 else 8)
        if self.job and self.job.done() and self.pause_id == vad.pause_id:
            result = self.job.result()
            score, complete = result if isinstance(result, tuple) else (0.0, result)
            # Two consecutive high-confidence endpoints on the same uninterrupted
            # pause. No early tools, tentative transcripts or shortened greetings.
            if seconds >= 1.2 and complete and score >= .85:
                if not self.score:
                    self.score = score
                    self.job = asyncio.create_task(self.predict(vad.buffer[-125:]))
                    return status
                confidence = min(self.score, score)
                # A Mandarin comma followed by a qualifier can still score
                # .95 twice. Wait through a normal breath on that path.
                minimum = 3 if confidence >= .98 else 6 if confidence >= .90 else 7
            if vad.silence_samples < minimum * vad.config.chunk_window:
                return status
            self.job = None
            if complete:
                return vad.finish_pause(perf_counter())
            if not self.retry and seconds >= 1.2:
                # A first score at 64 ms may have seen too little silence.
                self.retry = True
                self.job = asyncio.create_task(self.predict(vad.buffer[-125:]))
        return status

    async def close(self):
        if self.job:
            self.job.cancel()
            await asyncio.gather(self.job, return_exceptions=True)
        await self.analyzer.cleanup()
