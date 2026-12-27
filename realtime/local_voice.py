"""One bidirectional session per turn. Native frame streaming within each committed prefix."""
import asyncio
import contextlib
import json
import os
from pathlib import Path
import struct
import subprocess

import numpy as np

from .mimo_tts_service import _normalize_for_speech
from .text_segmenter import StreamingTextSegmenter

LAB = Path(__file__).resolve().parents[2] / "jarvis/runtime/voice-lab"
PYTHON = LAB / "env" / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
PROVIDERS = {"moss", "m5", "pocket"}


def prefer_short_voice(text):
    chars = [part for part in text.strip() if part.isalnum()]
    return len(chars) <= 4 or (len(chars) <= 12 and all(c.isascii() for c in chars))


async def launch_worker(name, *args):
    env = {k:v for k,v in os.environ.items() if not k.endswith(("_KEY","_PASSWORD","_TOKEN","_SECRET"))
           and not k.startswith(("PYTHON","HF_","DASHSCOPE","DOUBAO","MINIMIND","DEEPSEEK","MIMO"))}
    env.update(HF_HUB_OFFLINE="1",TRANSFORMERS_OFFLINE="1",TOKENIZERS_PARALLELISM="false",PYTHONUTF8="1")
    return await asyncio.create_subprocess_exec(
        str(PYTHON), "-B", "-u", str(Path(__file__).with_name(name)), *args,
        cwd=str(LAB), env=env, stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE,
        stderr=None if os.getenv("JARVIS_VOICE_DEBUG")=="1" else asyncio.subprocess.DEVNULL,
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))


async def shutdown(proc):
    if proc and proc.returncode is None:
        proc.stdin.close()
        with contextlib.suppress(ProcessLookupError):
            proc.kill()
        # A cancelled writer can have a partial packet buffered on stdout.
        with contextlib.suppress(Exception):
            await asyncio.wait_for(proc.communicate(), 2)


async def prefixes(text):
    splitter = StreamingTextSegmenter(hard_limit=72, early_clause=True)
    while True:
        try:
            delta = await asyncio.wait_for(text.get(), .115 if splitter.first else .38)
        except asyncio.TimeoutError:
            value = splitter.flush_pending()
            if value:
                yield value
            continue
        if delta is None:
            final = splitter.flush()
            if final:
                yield final
            break
        for item in splitter.feed(delta):
            yield item


class VoiceProcess:
    def __init__(self):
        self.lock = asyncio.Lock()
        self.proc = self.engine = None
        self.turn = 0
        self.reader = None

    async def stop(self):
        if self.reader:
            self.reader.cancel()
            await asyncio.gather(self.reader, return_exceptions=True)
            self.reader = None
        proc,self.proc = self.proc,None
        self.engine = None
        await shutdown(proc)

    async def prepare(self, engine):
        if engine not in PROVIDERS:
            raise ValueError("Unknown local engine")
        if self.engine == engine and self.proc and self.proc.returncode is None:
            return
        await self.stop()
        self.proc = await launch_worker("local_voice_worker.py", engine)
        try:
            if await asyncio.wait_for(self.proc.stdout.readline(), 60) != b"ready\n":
                raise RuntimeError("Local voice did not start")
        except BaseException:
            await self.stop()
            raise
        self.engine = engine

    async def warm(self, engine):
        async with self.lock:
            await self.prepare(engine)

    async def _packet(self):
        turn, size = struct.unpack(">II", await self.proc.stdout.readexactly(8))
        if size > 4_000_000 or size%4:
            raise ValueError("Invalid PCM length")
        return turn, await self.proc.stdout.readexactly(size)

    async def generate(self, engine, text):
        async with self.lock:
            await self.prepare(engine)
            self.turn += 1
            turn = self.turn
            proc = self.proc
            def command(op, content=""):
                proc.stdin.write((json.dumps([turn,op,content])+"\n").encode())
            async def send():
                async for item in prefixes(text):
                    normalized = _normalize_for_speech(item)
                    if normalized:
                        command("text",normalized)
                        await proc.stdin.drain()
                command("end")
                await proc.stdin.drain()

            sender = asyncio.create_task(send())
            complete = voiced = False
            try:
                while True:
                    if sender.done():
                        sender.result()
                    if self.reader is None:
                        self.reader = asyncio.create_task(self._packet())
                    # Do not cancel midway through a frame. After an interrupt
                    # the next turn finishes reading it and drops the stale ID.
                    msg_id, raw = await asyncio.wait_for(asyncio.shield(self.reader),15)
                    self.reader = None
                    if msg_id != turn:
                        continue
                    if not raw:
                        if not voiced or not sender.done():
                            raise RuntimeError("Empty or incomplete local synthesis")
                        sender.result()
                        complete = True
                        return
                    x = np.frombuffer(raw,dtype="<f4")
                    if not np.isfinite(x).all():
                        raise ValueError("Invalid PCM")
                    if not voiced:
                        idx = np.flatnonzero(np.abs(x)>.004)
                        if not len(idx):
                            continue
                        x = x[max(0,idx[0]-360):]
                        voiced = True
                    for i in range(0,len(x),1920):
                        yield np.clip(x[i:i+1920],-1.,1.)
            except Exception:
                await self.stop()
                raise
            finally:
                sender.cancel()
                await asyncio.gather(sender,return_exceptions=True)
                if not complete and self.proc is proc:
                    with contextlib.suppress(BrokenPipeError,ConnectionError):
                        command("cancel")


voice = VoiceProcess()
