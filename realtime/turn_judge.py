"""Never await the neural controller on the microphone path."""
import asyncio
import logging
import os
from time import perf_counter

import numpy as np

from .local_voice import LAB, launch_worker, shutdown

log = logging.getLogger(__name__)
FRAME = 1280


class TurnJudge:
    def __init__(self):
        self.queue = asyncio.Queue(maxsize=2)
        self.ready = asyncio.Event()
        self.count = 0
        self.dropped = 0
        self.epoch = 0
        self.reset()
        self.closed = False
        self.task = asyncio.create_task(self._run())

    def reset(self):
        self.epoch += 1
        self.latest = None
        self.audio = np.empty((2, 0), "f")
        self.last_at = None
        while not self.queue.empty():
            self.queue.get_nowait()

    def observe(self, mic, playback, now):
        if not self.ready.is_set():
            return
        if self.last_at and now-self.last_at > .25:
            self.reset()
        self.last_at = now
        self.audio = np.concatenate([self.audio,np.stack((mic,playback))],axis=1)
        while self.audio.shape[1] >= FRAME:
            if self.queue.full():
                self.dropped += 1
                self.reset()
                return
            frame,self.audio = self.audio[:,:FRAME],self.audio[:,FRAME:]
            end = now-self.audio.shape[1]/16000
            self.queue.put_nowait((self.epoch,end,frame.astype("<f4",copy=False).tobytes()))

    def decision(self, now):
        if self.latest and 0 <= now-self.latest[0] <= .18:
            return self.latest[1:]
        return None

    async def _run(self):
        proc = None
        try:
            proc = await launch_worker("turn_worker.py")
            if await asyncio.wait_for(proc.stdout.readline(),60) != b"ready\n":
                raise RuntimeError("Controller unavailable")
            self.ready.set()
            previous = None
            while not self.closed:
                epoch, end, chunk = await self.queue.get()
                proc.stdin.write(bytes([epoch != previous])+chunk)
                await proc.stdin.drain()
                raw = await asyncio.wait_for(proc.stdout.readexactly(16),1.5)
                scores = np.frombuffer(raw,dtype="<f4")
                if not np.isfinite(scores).all():
                    raise RuntimeError("Invalid turn probabilities")
                previous = epoch
                self.count += 1
                if epoch == self.epoch and perf_counter()-end < .18:
                    self.latest = end, float(scores[2]), float(scores[3])
        except Exception as exc:
            log.warning("Using acoustic barge-in only (%s)",type(exc).__name__)
        finally:
            self.ready.clear()
            self.reset()
            await shutdown(proc)

    async def close(self):
        self.closed = True
        self.task.cancel()
        await asyncio.gather(self.task,return_exceptions=True)


def create_judge():
    if os.getenv("JARVIS_TURN_CONTROLLER")=="0" or not (LAB/"turn.ready").is_file():
        return None
    return TurnJudge()
