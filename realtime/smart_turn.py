"""Pipecat end-of-turn prediction. Silero remains the only speech/interrupt detector."""
import asyncio
import logging
from time import perf_counter

import numpy as np

log = logging.getLogger(__name__)


class PauseDetector:
    def __init__(self, analyzer):
        self.analyzer = analyzer
        self.job = None
        self.pause_id = None
        self.retry = False

    @classmethod
    async def create(cls):
        def load():
            from pipecat.audio.turn.smart_turn.local_smart_turn_v3 import LocalSmartTurnAnalyzerV3
            analyzer = LocalSmartTurnAnalyzerV3(sample_rate=16000)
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
            return metrics is not None and state.name == "COMPLETE"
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
            self.job = asyncio.create_task(self.predict(vad.buffer[-125:]))
        # A short greeting is often followed by a breath and the actual request.
        seconds = vad.speech_samples / vad.config.sample_rate
        minimum = 9 if seconds < 0.55 else (4 if seconds < 1.2 else 3)
        if (self.job and self.job.done() and self.pause_id == vad.pause_id
                and vad.silence_samples >= minimum * vad.config.chunk_window):
            job, self.job = self.job, None
            if job.result():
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
