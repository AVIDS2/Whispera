"""OpenAI-compatible voice adapters. The desktop UI never reads back credentials."""
import io
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time
import uuid
import wave
from urllib.parse import urlsplit

import numpy as np
import requests

ROOT = Path(__file__).resolve().parents[2] / "jarvis/runtime/models"
KINDS = {"asr": "transcriptions", "tts": "speech"}


def protect(raw, decrypt=False):
    if os.name != "nt":
        raise RuntimeError("Windows credential storage required")
    action = ("$b=[Convert]::FromBase64String($s);$r=[Security.Cryptography.ProtectedData]::Unprotect($b,$null,'CurrentUser');[Console]::Write([Text.Encoding]::UTF8.GetString($r))"
              if decrypt else
              "$b=[Text.Encoding]::UTF8.GetBytes($s);$r=[Security.Cryptography.ProtectedData]::Protect($b,$null,'CurrentUser');[Console]::Write([Convert]::ToBase64String($r))")
    cmd = "Add-Type -AssemblyName System.Security;$s=[Console]::In.ReadToEnd();" + action
    return subprocess.run(["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", cmd],
                          input=raw, text=True, capture_output=True, check=True, timeout=8,
                          creationflags=subprocess.CREATE_NO_WINDOW).stdout


def config(kind, inputs, previous=None):
    base = inputs["baseUrl"].strip().rstrip("/")
    base = base.removesuffix("/audio/" + KINDS[kind])
    url = urlsplit(base)
    if (not url.hostname or url.username is not None or re.search(r"[?#\\\s]", base) or len(base) > 480
            or not (url.scheme == "https" or url.scheme == "http" and url.hostname in ("localhost", "127.0.0.1", "::1"))):
        raise ValueError("Invalid API base")
    key = inputs.get("secret") or ""
    if not key and previous and previous["baseUrl"] == base:
        key = previous["secret"]
    model, voice = inputs["model"].strip(), inputs.get("voice", "").strip()
    for token in [model, key] + ([voice] if kind == "tts" else []):
        if not re.fullmatch(r"[!-~]{1,512}", token):
            raise ValueError("Invalid API settings")
    return dict(baseUrl=base, model=model, voice=voice, secret=key)


def load(kind):
    path = ROOT / (kind + ".profile")
    return config(kind, json.loads(protect(path.read_text("ascii"), True))) if path.exists() else None


def settings(m):
    kind = m["kind"]
    if kind not in KINDS:
        raise ValueError()
    path = ROOT / (kind + ".profile")
    if m["op"] == "remove":
        path.unlink(missing_ok=True)
        return {}
    old = load(kind)
    if m["op"] == "read":
        value = old or {}
    elif m["op"] in ("test", "apply"):
        value = config(kind, m, old)
        adapter = ApiSpeech(kind, value)
        start = time.monotonic()
        if kind == "asr":
            adapter.transcribe(np.zeros(16000, dtype=np.float32))
        else:
            for _ in adapter.stream_tts("你好"):
                pass
        if m["op"] == "test":
            return dict(ms=round((time.monotonic() - start) * 1000))
        ROOT.mkdir(parents=True, exist_ok=True)
        tmp = path.with_suffix("." + uuid.uuid4().hex)
        try:
            tmp.write_text(protect(json.dumps(value)), encoding="ascii")
            tmp.replace(path)
        finally:
            tmp.unlink(missing_ok=True)
    else:
        raise ValueError()
    return {k: v for k, v in value.items() if k != "secret"}


def configured(kind):
    cfg = load(kind)
    return ApiSpeech(kind, cfg) if cfg else None


class ApiSpeech:
    is_warmed = True

    def __init__(self, kind, cfg):
        self.url = cfg["baseUrl"] + "/audio/" + KINDS[kind]
        self.model = cfg["model"]
        self.voice = cfg.get("voice")
        self.http = requests.Session()
        self.http.trust_env = False
        self.http.headers.update({"Authorization": "Bearer " + cfg["secret"]})

    def warmup(self, *args, **kwargs):
        return {"cached": True}

    def sample_rate(self, _options=None):
        return 24000

    def list_lora_checkpoints(self):
        return []

    def transcribe(self, samples):
        buf = io.BytesIO()
        with wave.open(buf, "wb") as f:
            f.setparams((1, 2, 16000, 0, "NONE", ""))
            f.writeframes((np.clip(samples, -1, 1) * 32767).astype("<i2").tobytes())
        with self.http.post(self.url, data={"model": self.model, "response_format": "json"},
                            files={"file": ("voice.wav", buf.getvalue(), "audio/wav")},
                            allow_redirects=False, stream=True, timeout=(4, 15)) as response:
            if response.status_code != 200:
                raise ValueError("Speech recognition API rejected request")
            data = bytearray()
            for part in response.iter_content(4096):
                data.extend(part)
                if len(data) > 262144:
                    raise ValueError("Recognition response too large")
            text = json.loads(data)["text"]
            if not isinstance(text, str) or len(text) > 16000:
                raise ValueError("Invalid recognition response")
            return text.strip()

    def stream_tts(self, text, options=None):
        payload = dict(model=self.model, input=text, voice=self.voice, response_format="pcm")
        with self.http.post(self.url, json=payload, stream=True, allow_redirects=False, timeout=(4, 15)) as response:
            content = response.headers.get("content-type", "").lower().replace(" ", "")
            if (response.status_code != 200 or content.split(";")[0] not in ("audio/pcm", "application/octet-stream", "audio/raw")
                    or "rate=" in content and "rate=24000" not in content):
                raise ValueError("Expected 24 kHz PCM speech")
            tail, received = b"", 0
            for data in response.iter_content(2048):
                part = tail + data
                size = len(part) & ~1
                tail = part[size:]
                received += size
                if received > 120 * 48000:
                    raise ValueError("Speech response too large")
                if size:
                    if received == size and part.startswith((b"RIFF", b"ID3", b"OggS", b"fLaC")):
                        raise ValueError("Expected raw PCM")
                    yield np.frombuffer(part[:size], dtype="<i2").astype(np.float32) / 32768
            if not received or tail:
                raise ValueError("Incomplete speech response")


if __name__ == "__main__":
    try:
        print(json.dumps(dict(ok=True, data=settings(json.load(sys.stdin)))))
    except Exception:
        print(json.dumps(dict(ok=False)))
