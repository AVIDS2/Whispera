"""Isolate CosyVoice's PyTorch stack in a single lazily loaded child process."""
import asyncio
import contextlib
import json
import os
from pathlib import Path
import subprocess

import numpy as np

from .duplex_tts import ROOT, STYLES


class CosyWorker:
    def __init__(self):
        self.process = None
        self.lock = asyncio.Lock()
        self.idle = None

    async def stop(self):
        if self.idle:
            self.idle.cancel()
            self.idle = None
        proc, self.process = self.process, None
        if proc is not None and proc.returncode is None:
            with contextlib.suppress(ProcessLookupError):
                # Close the pipe as well as the launcher. On Windows a venv's
                # python.exe can be a shim with a separate interpreter child.
                proc.stdin.close()
                proc.kill()
            await proc.wait()

    async def start(self):
        if self.idle:
            self.idle.cancel()
        if self.process and self.process.returncode is None:
            return self.process
        selected = (ROOT / "cosy-model" / ".verified").read_text(encoding="ascii").strip()
        if selected not in ("cosy-env", "cosy-cpu"):
            raise RuntimeError("Unknown CosyVoice environment")
        python = ROOT / selected / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
        self.process = await asyncio.create_subprocess_exec(
            str(python), "-B", "-u", str(Path(__file__).with_name("cosy_worker.py")),
            cwd=str(ROOT), env={k:v for k,v in os.environ.items()
                                if not k.endswith(("_KEY", "_TOKEN", "_PASSWORD"))},
            stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE,
            stderr=None if os.environ.get("JARVIS_COSY_DEBUG")=="1" else asyncio.subprocess.DEVNULL,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        if await asyncio.wait_for(self.process.stdout.readline(), 80) != b"ready\n":
            raise RuntimeError("CosyVoice worker startup failed")
        return self.process

    async def generate(self, style, text):
        async with self.lock:
            complete = False
            writer = None
            try:
                proc = await self.start()

                async def send():
                    proc.stdin.write((json.dumps(STYLES[style])+"\n").encode())
                    while True:
                        delta = await text.get()
                        proc.stdin.write((json.dumps(delta)+"\n").encode())
                        await proc.stdin.drain()
                        if delta is None:
                            return

                writer = asyncio.create_task(send())
                received = False
                while True:
                    size = int.from_bytes(await asyncio.wait_for(proc.stdout.readexactly(4), 90), "big")
                    if size == 0:
                        if not received or not writer.done():
                            raise RuntimeError("CosyVoice produced incomplete speech")
                        writer.result()
                        complete = True
                        break
                    if size > 8_000_000 or size % 4:
                        raise ValueError("Invalid PCM block")
                    raw = await asyncio.wait_for(proc.stdout.readexactly(size), 10)
                    pcm = np.frombuffer(raw, dtype="<f4")
                    if not np.isfinite(pcm).all():
                        raise ValueError("Non-finite audio")
                    received = True
                    for i in range(0, len(pcm), 2400):
                        yield pcm[i:i+2400]
            finally:
                if writer:
                    writer.cancel()
                    await asyncio.gather(writer, return_exceptions=True)
                if complete:
                    self.idle = asyncio.get_running_loop().call_later(300, lambda: asyncio.create_task(self.stop()))
                else:
                    # Upstream has no safe mid-generation reset. Discard its KV/cache and writer.
                    await self.stop()


worker = CosyWorker()
