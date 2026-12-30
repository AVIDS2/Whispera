"""Streaming recognition, local bilingual speech and a legacy opt-in cloud adapter."""
from pathlib import Path
import asyncio
import logging
import os
import re
from threading import Lock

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
        self.engine = None
        self._lock = Lock()
        self._online = lambda: sherpa_onnx.OnlineRecognizer.from_transducer(
            tokens=str(root / "tokens.txt"), num_threads=2, sample_rate=16000, feature_dim=80,
            enable_endpoint_detection=False, **paths,
        )
        self.final_engine = None
        directory = Path(os.getenv("JARVIS_FINAL_ASR_DIR") or root.parent / "sherpa-onnx-sense-voice-zh-en-ja-ko-yue-int8-2024-07-17")
        if os.getenv("JARVIS_ASR_REFINE", "1") != "0" and (directory / "model.int8.onnx").is_file():
            try:
                self.final_engine = sherpa_onnx.OfflineRecognizer.from_sense_voice(
                    model=str(directory / "model.int8.onnx"), tokens=str(directory / "tokens.txt"),
                    language="auto", use_itn=True, num_threads=4,
                )
            except Exception as exc:
                logging.getLogger(__name__).warning("Final ASR unavailable: %s", type(exc).__name__)
        if self.final_engine is None:
            self.online()
        self.is_warmed = False

    def online(self):
        with self._lock:
            if self.engine is None:
                self.engine = self._online()
            return self.engine

    def warmup(self, force=False):
        cached = self.is_warmed and not force
        if not cached:
            # Empty text is normal for silence. It must not prime the much
            # larger online decoder just because the final pass heard nothing.
            silence = np.zeros(8000, dtype=np.float32)
            if self.final_engine is not None:
                stream = self.final_engine.create_stream()
                stream.accept_waveform(16000, silence)
                self.final_engine.decode_stream(stream)
            else:
                self.turn().finish([silence])
            self.is_warmed = True
        return {"cached": cached}

    def turn(self):
        return RecognitionTurn(self.engine, self.final_engine, self.online)


class RecognitionTurn:
    def __init__(self, engine, final_engine=None, load_online=None):
        self.engine = engine
        self.final_engine = final_engine
        self.load_online = load_online
        self.stream = None
        self.cursor = 0

    def consume(self, frames):
        # Short manual recordings go straight to the same final pass. Only
        # allocate an online decoder for captions, long audio or a fallback.
        if self.stream is None:
            if self.engine is None:
                self.engine = self.load_online()
            self.stream = self.engine.create_stream()
        for frame in frames[self.cursor:]:
            self.stream.accept_waveform(16000, frame)
            self.cursor += 1
        while self.engine.is_ready(self.stream):
            self.engine.decode_stream(self.stream)
        return self.engine.get_result(self.stream).strip()

    def finish(self, frames):
        # Partial captions use the online engine. Decode the full short utterance
        # during VAD hangover for punctuation, numerals and Mandarin homophones.
        if self.final_engine is not None and 0 < len(frames) <= 185:
            try:
                stream = self.final_engine.create_stream()
                stream.accept_waveform(16000, np.concatenate(frames))
                self.final_engine.decode_stream(stream)
                result = stream.result.text.strip()
                if result:
                    return result
            except Exception as exc:
                logging.getLogger(__name__).warning("Final pass fell back to streaming ASR: %s", type(exc).__name__)
        self.consume(frames)
        # Flush the transducer lookahead with synthetic silence, without waiting in real time.
        self.stream.accept_waveform(16000, np.zeros(20480, dtype=np.float32))
        self.stream.input_finished()
        return self.consume([])


class PendingTranscript:
    """Finish the current stream during a pause. Only VAD can commit it.

    A finished transducer cannot accept more audio. If the speaker resumes,
    replay the buffered turn off the socket loop. Limit speculative work on
    long or fragmented speech and never forward tentative text to the agent.
    """

    def __init__(self, recognizer):
        self.recognizer = recognizer
        self.turn = recognizer.turn()
        self.job = None
        self.pause = None
        self.restarts = 0

    def discard(self):
        if self.job:
            if self.job.done() and not self.job.cancelled():
                self.job.exception()  # Discard failures from superseded pauses.
            self.job.cancel()
            self.job = None

    def advance(self, frames, pause):
        if self.pause is not None and pause != self.pause:
            self.discard()
            self.turn = self.recognizer.turn()
            self.pause = None
            self.restarts += 1
        if self.pause is not None:
            return None
        partial = None
        speculative = pause is not None and len(frames) <= 150 and self.restarts < 6
        if speculative and self.job and not self.job.done() and getattr(self.turn,"final_engine",None) is not None:
            # SenseVoice decodes the complete waveform on a new stream. It need
            # not wait behind the last incremental transducer caption. Keep the
            # still-running worker's stream isolated from fallback decoding.
            self.discard()
            self.turn = self.recognizer.turn()
        if self.job:
            if not self.job.done():
                return None
            partial = self.job.result()
            self.job = None
        if speculative:
            self.pause = pause
            self.job = asyncio.create_task(asyncio.to_thread(self.turn.finish, frames.copy()))
        elif len(frames) - self.turn.cursor >= 2:
            self.job = asyncio.create_task(asyncio.to_thread(self.turn.consume, frames.copy()))
        return partial

    async def finish(self, frames, pause):
        if self.pause is not None and self.pause != pause:
            self.discard()
            self.turn = self.recognizer.turn()
        if self.job:
            result = await self.job
            if self.pause is not None:
                return result
        return await asyncio.to_thread(self.turn.finish, frames)


def _melo_input(text):
    # The bilingual VITS voice tends to drop the initial consonant in
    # isolation. Supply silent left context, and keep single syllables slow.
    body = text.rstrip("。.!！?？").strip()
    if re.fullmatch(r"[0-9]{1,2}", body):
        digits = "零一二三四五六七八九"
        n = int(body)
        if len(body) == 1 or body.startswith("0"):
            body = "".join(digits[int(c)] for c in body)
        else:
            body = (digits[n//10] if n >= 20 else "") + "十" + (digits[n%10] if n%10 else "")
    if re.fullmatch(r"[一-鿿]{1,4}|[A-Za-z]{1,12}", body):
        return "……" + body + (text[-1] if text[-1] in "。！!？?" else "。"), .89
    return text, 1.06


class LocalSpeech:
    """CPU bilingual voice for low latency. Keep all engine calls serialized."""

    def __init__(self):
        import sherpa_onnx as so
        root = Path(os.getenv("JARVIS_MELO_DIR") or Path(__file__).resolve().parents[2] / "jarvis/runtime/vits-melo-tts-zh_en")
        # Sherpa accepts a missing dictionary and can silently skip Chinese words.
        lexicon = root / "lexicon.txt"
        if not lexicon.is_file() or not lexicon.stat().st_size:
            raise RuntimeError("Missing MeloTTS lexicon.txt. Run setup-streaming.ps1 to repair the model.")
        config = so.OfflineTtsConfig(
            model=so.OfflineTtsModelConfig(
                vits=so.OfflineTtsVitsModelConfig(
                    model=str(root / "model.onnx"), lexicon=str(root / "lexicon.txt"),
                    tokens=str(root / "tokens.txt"),
                ),
                num_threads=min(8, os.cpu_count() or 2),
            ),
            rule_fsts=",".join(str(root / name) for name in ("phone.fst", "date.fst", "number.fst", "new_heteronym.fst")),
        )
        if not config.validate():
            raise RuntimeError("Invalid MeloTTS model. Run setup-streaming.ps1.")
        self.engine = so.OfflineTts(config)
        self._short_audio = {}
        self.is_warmed = False

    def sample_rate(self, _options=None):
        return self.engine.sample_rate

    def list_lora_checkpoints(self):
        return [{"path": "melo", "label": "中英双语", "base_model": "MeloTTS", "default": True}]

    def warmup(self, _options=None, force=False):
        cached = self.is_warmed and not force
        if not cached:
            # Prime once. Cache exact phrases as users encounter them instead
            # of synthesizing dozens of guesses before opening the socket.
            list(self.stream_tts("你好。"))
            self.is_warmed = True
        return {"cached": cached}

    def stream_tts(self, text, options=None):
        content = _normalize_for_speech(text.strip())
        if not content:
            return
        if content in getattr(self, "_short_audio", {}):
            yield from (chunk.copy() for chunk in self._short_audio[content])
            return
        spoken, speed = _melo_input(content)
        audio = self.engine.generate(spoken, sid=0, speed=speed)
        samples = np.asarray(audio.samples, dtype=np.float32)
        if samples.size == 0 or not np.isfinite(samples).all():
            raise RuntimeError("MeloTTS returned no usable audio")
        # Very short replies have much lower energy than full sentences.
        # Use one gain per segment to preserve the attack and avoid pumping.
        peak = float(np.max(np.abs(samples)))
        rms = float(np.sqrt(np.mean(samples ** 2)))
        if peak < 1e-5:
            raise RuntimeError("MeloTTS returned silence")
        samples = samples * min(20.0, 0.88 / peak, 0.085 / max(rms, 1e-6))
        voiced = np.flatnonzero(np.abs(samples) > .008)
        if voiced.size:
            samples = samples[max(0, voiced[0] - self.sample_rate() // 60):]
        step = self.sample_rate() // 10
        pieces = [samples[i:i+step] for i in range(0, samples.size, step)]
        if len(content)<=7 and hasattr(self,"_short_audio") and len(self._short_audio)<48:
            self._short_audio[content]=[chunk.copy() for chunk in pieces]
        yield from pieces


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
