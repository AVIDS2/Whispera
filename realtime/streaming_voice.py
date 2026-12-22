"""Streaming profile: local bilingual recognition and cloud PCM synthesis."""
from pathlib import Path
import os

import numpy as np
import requests

from .mimo_tts_service import _normalize_for_speech


class StreamingRecognizer:
    def __init__(self):
        import sherpa_onnx

        root = Path(os.getenv("JARVIS_ASR_DIR") or Path(__file__).resolve().parents[2] / "jarvis/runtime/asr-stream")
        paths = {}
        for name in ("encoder", "decoder", "joiner"):
            files = sorted(root.glob(f"*{name}*.onnx"))
            if not files:
                raise RuntimeError(f"Missing {name} in {root}. Run setup-streaming.ps1.")
            paths[name] = str(files[0])
        self.engine = sherpa_onnx.OnlineRecognizer.from_transducer(
            tokens=str(root / "tokens.txt"), num_threads=2, sample_rate=16000, feature_dim=80,
            enable_endpoint_detection=False, **paths,
        )
        self.is_warmed = False

    def warmup(self, force=False):
        cached = self.is_warmed and not force
        if not cached:
            self.turn().finish([])
            self.is_warmed = True
        return {"cached": cached}

    def turn(self):
        return RecognitionTurn(self.engine)


class RecognitionTurn:
    def __init__(self, engine):
        self.engine = engine
        self.stream = engine.create_stream()
        self.cursor = 0

    def consume(self, frames):
        for frame in frames[self.cursor:]:
            self.stream.accept_waveform(16000, frame)
            self.cursor += 1
        while self.engine.is_ready(self.stream):
            self.engine.decode_stream(self.stream)
        return self.engine.get_result(self.stream).strip()

    def finish(self, frames):
        self.consume(frames)
        # Flush the transducer lookahead with synthetic silence, without waiting in real time.
        self.stream.accept_waveform(16000, np.zeros(24000, dtype=np.float32))
        self.stream.input_finished()
        return self.consume([])


class RouterSpeech:
    voices = {"longanhuan_v3.1": "安欢", "yuxiaoyun_v3.1": "余晓云", "anmingyuan_v3.1": "安明远"}

    def __init__(self):
        self.key = os.getenv("OPENROUTER_API_KEY", "").strip()
        if not self.key:
            raise ValueError("OPENROUTER_API_KEY is required for streaming speech")
        self.http = requests.Session()
        self.is_warmed = False

    def warmup(self, _options=None, force=False):
        cached = self.is_warmed and not force
        if not cached:
            # Negotiate the TLS connection before the first spoken segment.
            try:
                with self.http.get("https://openrouter.ai/api/v1/audio/speech/models", timeout=(2, 2)) as r:
                    r.raise_for_status()
            except requests.RequestException:
                return {"cached": False, "connection_ready": False}
        self.is_warmed = True
        return {"cached": cached}

    def sample_rate(self, _options=None):
        return 24000

    def list_lora_checkpoints(self):
        return [{"path": key, "label": name, "base_model": "Qwen Audio", "default": i == 0}
                for i, (key, name) in enumerate(self.voices.items())]

    def stream_tts(self, text, options=None):
        content = _normalize_for_speech(text.strip())
        if not content:
            return
        voice = options.lora_selection if options else None
        payload = {"model": "qwen/qwen-audio-3.1-tts-flash", "input": content,
                   "voice": voice if voice in self.voices else next(iter(self.voices)),
                   "response_format": "pcm"}
        with self.http.post("https://openrouter.ai/api/v1/audio/speech", json=payload,
                            headers={"Authorization": f"Bearer {self.key}"},
                            stream=True, timeout=(5, 15)) as response:
            response.raise_for_status()
            mime = response.headers.get("content-type", "").replace(" ", "")
            if not mime.startswith("audio/pcm") or ("rate=" in mime and "rate=24000" not in mime):
                raise RuntimeError("Unexpected speech audio format")
            received = False
            tail = b""
            for part in response.iter_content(2048):
                part = tail + part
                size = len(part) // 2 * 2
                tail = part[size:]
                if size:
                    received = True
                    yield np.frombuffer(part[:size], dtype="<i2").astype(np.float32) / 32768
            if tail or not received:
                raise RuntimeError("Incomplete speech audio")
