"""One cancellable input/output stream per assistant turn. No transcripts on disk."""
import asyncio
import contextlib
import gzip
import json
import os
from pathlib import Path
import re
import struct
import uuid

import numpy as np
import websockets

ROOT = Path(__file__).resolve().parents[2] / "jarvis" / "runtime"
LOCAL_ENGINES = {"moss", "m5", "pocket"}
PROFILES = {"melo", "cosy", *LOCAL_ENGINES}
CLOUD_ENGINES = {"doubao", "qwen-live"}
STYLES = {
    "natural": "自然亲切地说普通话，像朋友面对面聊天。根据内容调整语气，避免播音腔。",
    "warm": "语气温柔、耐心、放松，像在安慰一位熟悉的朋友。",
    "bright": "语气轻快，带着笑意和一点惊喜，表达自然，不要夸张。",
    "calm": "语气沉稳，表达清楚简洁，语速适中。"
}


def preferences():
    try:
        path = Path(os.getenv("JARVIS_SPEECH_SETTINGS") or ROOT / "speech.json")
        cfg = json.loads(path.read_text(encoding="utf-8-sig"))
        if not isinstance(cfg, dict):
            cfg = {}
    except (OSError, ValueError):
        cfg = {}
    choices_engine = PROFILES
    if os.getenv("JARVIS_ALLOW_CLOUD_TTS") == "1":
        choices_engine = PROFILES | CLOUD_ENGINES
    return tuple(v if isinstance(v := cfg.get(key), str) and v in choices else default
                 for key, choices, default in (("engine", choices_engine, "melo"),
                                                ("style", STYLES, "natural"),
                                                ("mode", {"auto", "full", "half"}, "auto")))


def _u(n):
    return struct.pack(">I", n)


def _packet(event, session="", body=None):
    sid = session.encode()
    data = json.dumps(body or {}, ensure_ascii=False).encode()
    return b"\x11\x14\x10\x00" + _u(event) + (_u(len(sid)) + sid if sid else b"") + _u(len(data)) + data


def _unpack(raw, sid):
    if not isinstance(raw, bytes) or len(raw) < 12 or raw[0] >> 4 != 1:
        raise ValueError("Unknown speech frame")
    kind, flags = raw[1] >> 4, raw[1] & 15
    offset = (raw[0] & 15) * 4
    if kind == 15 or not flags & 4:
        raise RuntimeError("Speech protocol error")
    if flags & 3:
        offset += 4
    event = struct.unpack_from(">I", raw, offset)[0]
    offset += 4
    if event >= 100 or event in (50, 51, 52):
        size = struct.unpack_from(">I", raw, offset)[0]
        offset += 4
        if event >= 100 and raw[offset:offset + size] != sid.encode():
            raise ValueError("Speech session mismatch")
        offset += size
    size = struct.unpack_from(">I", raw, offset)[0]
    data = raw[offset+4:]
    if len(data) != size:
        raise ValueError("Truncated speech frame")
    if raw[2] & 15 == 1:
        data = gzip.decompress(data)
    if event in (51, 151, 153) or kind == 15:
        raise RuntimeError("Speech session rejected")
    return event, data


class Doubao:
    url = "wss://openspeech.bytedance.com/api/v3/tts/bidirection"

    def __init__(self, style):
        self.sid = str(uuid.uuid4())
        self.headers = {"X-Api-Resource-Id": "seed-tts-2.0", "X-Api-Connect-Id": str(uuid.uuid4())}
        key = os.getenv("DOUBAO_TTS_API_KEY")
        if key:
            self.headers["X-Api-Key"] = key
        else:
            self.headers.update({"X-Api-App-Id": os.environ["DOUBAO_TTS_APP_ID"],
                                 "X-Api-Access-Key": os.environ["DOUBAO_TTS_ACCESS_TOKEN"]})
        self.params = {
            "speaker": os.getenv("DOUBAO_TTS_VOICE", "zh_female_vv_uranus_bigtts"),
            "audio_params": {"format": "pcm", "sample_rate": 24000},
            "additions": json.dumps({"context_texts": [STYLES[style]], "disable_markdown_filter": False},
                                    ensure_ascii=False),
        }

    def message(self, event, **values):
        return _packet(event, self.sid, {"event": event, "namespace": "BidirectionalTTS",
                       "req_params": {**self.params, **values}})

    async def start(self, ws):
        for msg, expected in [(_packet(1), 50), (self.message(100), 150)]:
            await ws.send(msg)
            if _unpack(await ws.recv(), self.sid)[0] != expected:
                raise RuntimeError("Speech handshake failed")

    def append(self, text):
        return self.message(200, text=text)

    def end(self, cancel=False):
        return _packet(101 if cancel else 102, self.sid)

    def decode(self, raw):
        event, data = _unpack(raw, self.sid)
        if event == 152:
            result = json.loads(data or b"{}")
            if result.get("status_code", 20000000) not in (20000000, 0):
                raise RuntimeError("Speech synthesis failed")
            return None
        return data if event == 352 else b""


class Qwen:
    def __init__(self, style):
        space = os.getenv("DASHSCOPE_WORKSPACE_ID", "").strip()
        if space and not re.fullmatch(r"[A-Za-z0-9-]{1,80}", space):
            raise ValueError("Invalid workspace")
        domain = space + ".cn-beijing.maas.aliyuncs.com" if space else "dashscope.aliyuncs.com"
        self.url = "wss://" + domain + "/api-ws/v1/inference"
        self.headers = {"Authorization": "Bearer " + os.environ["DASHSCOPE_API_KEY"]}
        self.sid = str(uuid.uuid4())
        self.params = dict(text_type="PlainText", voice=os.getenv("QWEN_TTS_VOICE", "longanhuan_v3.1"),
                           format="pcm", sample_rate=24000, enable_markdown_filter=True,
                           instruction=STYLES[style])

    def message(self, action, **fields):
        return json.dumps(dict(header=dict(action=action, task_id=self.sid, streaming="duplex"), payload=fields))

    def event(self, raw):
        h = json.loads(raw)["header"]
        if h.get("task_id") != self.sid or h["event"] == "task-failed":
            raise RuntimeError("Speech task rejected")
        return h["event"]

    async def start(self, ws):
        await ws.send(self.message("run-task", task_group="audio", task="tts", function="SpeechSynthesizer",
                                   model="qwen-audio-3.1-tts-flash", parameters=self.params, input={}))
        if self.event(await ws.recv()) != "task-started":
            raise RuntimeError("Speech handshake failed")

    def append(self, text):
        return self.message("continue-task", input={"text": text})

    def end(self, cancel=False):
        return self.message("finish-task", input={"directive": "cancel"} if cancel else {})

    def decode(self, raw):
        if isinstance(raw, bytes):
            return raw
        return None if self.event(raw) == "task-finished" else b""


async def exchange(ws, driver, text):
    """Append deltas while reading PCM. Finish is sent only on the LLM's sentinel."""
    await asyncio.wait_for(driver.start(ws), 6)

    async def send():
        while True:
            value = await text.get()
            if value is None:
                await ws.send(driver.end())
                return
            if value:
                await ws.send(driver.append(value))

    writer = asyncio.create_task(send())
    received = complete = False
    carry = b""
    try:
        while True:
            if writer.done():
                writer.result()
            raw = await asyncio.wait_for(ws.recv(), 20)
            data = driver.decode(raw)
            if data is None:
                if not writer.done() or carry or not received:
                    raise RuntimeError("Incomplete speech stream")
                writer.result()
                complete = True
                return
            if not data:
                continue
            data = carry + data
            n = len(data) & ~1
            carry = data[n:]
            if n:
                received = True
                for start in range(0, n, 4800):
                    yield np.frombuffer(data[start:min(n, start+4800)], dtype="<i2").astype(np.float32) / 32768
    finally:
        writer.cancel()
        await asyncio.gather(writer, return_exceptions=True)
        if not complete:
            with contextlib.suppress(Exception):
                await asyncio.wait_for(ws.send(driver.end(cancel=True)), .25)
        if isinstance(driver, Doubao):
            with contextlib.suppress(Exception):
                await asyncio.wait_for(ws.send(_packet(2)), .25)


async def speech(engine, style, text):
    if engine in LOCAL_ENGINES:
        from .local_voice import voice
        async with contextlib.aclosing(voice.generate(engine, text)) as chunks:
            async for audio in chunks:
                yield audio
        return
    if engine == "cosy":
        from .cosy_client import worker
        async with contextlib.aclosing(worker.generate(style, text)) as chunks:
            async for audio in chunks:
                yield audio
        return
    driver = {"doubao": Doubao, "qwen-live": Qwen}[engine](style)
    async with websockets.connect(driver.url, additional_headers=driver.headers, proxy=None,
                                  open_timeout=5, close_timeout=.4, max_size=10*1024*1024) as ws:
        async with contextlib.aclosing(exchange(ws, driver, text)) as chunks:
            async for audio in chunks:
                yield audio
