from __future__ import annotations

import argparse
import asyncio
import base64
import contextlib
from collections import deque
import json
from math import ceil
import os
import re
import uuid
from datetime import datetime, timezone
from dataclasses import dataclass, replace
from pathlib import Path
from statistics import median
from threading import Lock
from time import perf_counter
from typing import TYPE_CHECKING, Any

import numpy as np
from concurrent.futures import ThreadPoolExecutor
from fastapi import FastAPI, HTTPException, Request, WebSocket, WebSocketDisconnect

from .asr_service import ASRRuntimeConfig, FunAsrService
from .echo_canceller import EchoCancellationConfig, create_echo_canceller
from .llm_client import LLMRuntimeConfig, LocalLLMClient
from .local_modules import REPO_ROOT
from .memory_service import MemoryRuntimeConfig, RealtimeMemoryService
from .mimo_asr_service import DEFAULT_TRANSCRIPTION_INSTRUCTION, MimoAsrRuntimeConfig, MimoAsrService
from .mimo_tts_service import MimoTtsRuntimeConfig, MimoTtsService

import logging
logger = logging.getLogger("uvicorn.error.realtime")
from .session_manager import RealtimeSessionState
from .text_segmenter import StreamingTextSegmenter
from .turn_capture import TurnCaptureRecorder
from .tts_types import TTSRequestOptions, TTSRuntimeConfig
from .smart_turn import PauseDetector
from .custom_speech import ApiSpeech, configured as api_speech
from .streaming_voice import LocalSpeech, PendingTranscript, StreamingRecognizer, RouterSpeech
from .duplex_tts import LOCAL_ENGINES, preferences, speech
from .turn_judge import create_judge
from .local_voice import voice as local_voice, prefer_short_voice
from .overlap import OverlapGate
from .vad_session import RealtimeSession, VADConfig, VADTurnTiming
from .wakeword import WakeWordDetector

if TYPE_CHECKING:
    from .tts_service import VoxCpmTtsService


VISUAL_STATES = frozenset(
    {
        "sleeping", "waking", "idle", "listening", "thinking", "searching", "working",
        "excited", "surprised", "suspicious", "angry", "drowsy", "happy", "curious",
        "confused", "bored", "proud", "shy", "sad", "laughing", "scared", "playful",
        "celebrate", "orbit", "radar", "progress", "spawning", "humming", "loading",
        "dictating", "writing", "sending", "receiving", "uploading", "notifying",
        "alerting", "dragging", "bouncing", "powering-down",
    }
)


def _visual_state_payload(raw_event: Any) -> dict[str, Any] | None:
    if not isinstance(raw_event, dict) or raw_event.get("type") != "visual_state":
        return None
    state = str(raw_event.get("state") or "").strip().lower()
    if state not in VISUAL_STATES:
        return None
    effect = str(raw_event.get("effect") or "").strip().lower()
    payload = {
        "type": "visual.state",
        "state": state,
        "source": str(raw_event.get("source") or "agent")[:64],
        "phase": str(raw_event.get("phase") or "active")[:32],
        "duration_ms": max(0, min(10_000, int(raw_event.get("duration_ms") or 0))),
        "priority": max(0, min(100, int(raw_event.get("priority") or 50))),
    }
    if effect in {"spin", "bounce", "burst"}:
        payload["effect"] = effect
    return payload


def _next_stream_item(stream):
    try:
        return False, next(stream)
    except StopIteration:
        return True, None


def _encode_pcm_f32(audio: np.ndarray) -> tuple[str, int]:
    chunk = np.asarray(audio, dtype=np.float32).reshape(-1)
    return base64.b64encode(chunk.tobytes()).decode("ascii"), int(chunk.size)


def _elapsed_ms(started_at: float | None, ended_at: float | None) -> float | None:
    if started_at is None or ended_at is None:
        return None
    return (ended_at - started_at) * 1000.0


def _normalize_log_value(value: Any) -> Any:
    if isinstance(value, float):
        return round(value, 2)
    return value


def _log_turn_timing(
    session_id: str,
    turn_id: str | None,
    stage: str,
    *,
    event_at: float | None = None,
    speech_finished_at: float | None = None,
    **fields: Any,
) -> dict[str, Any]:
    payload: dict[str, Any] = {
        "session_id": session_id,
        "stage": stage,
    }
    if turn_id:
        payload["turn_id"] = turn_id
    if event_at is not None and speech_finished_at is not None:
        # since_user_done_ms: elapsed time since the user actually finished
        # speaking (estimated as VAD speech-end detection time minus the VAD
        # trailing-silence window).
        payload["since_user_done_ms"] = round((event_at - speech_finished_at) * 1000.0, 2)
    for key, value in fields.items():
        if value is None:
            continue
        payload[key] = _normalize_log_value(value)
    logger.info("[TURN_TIMING] %s", json.dumps(payload, ensure_ascii=False, sort_keys=True))
    return payload


class TurnTimingRecorder:
    """Persist first-audio timing summaries without retaining conversation text."""

    _METRICS = (
        "vad_tail_ms",
        "asr_ms",
        "memory_search_ms",
        "llm_request_to_first_text_ms",
        "llm_first_text_to_first_segment_ms",
        "tts_request_to_first_audio_ms",
        "total_to_first_audio_ms",
        "estimated_playback_ms",
        "interrupt_ack_ms",
    )

    def __init__(self, path: str | Path):
        self.path = Path(path)
        self._lock = Lock()
        self._recent: list[dict[str, Any]] = []

    def record(self, payload: dict[str, Any]) -> None:
        if payload.get("stage") not in {"turn.first_audio_summary", "interrupt.ack", "playback.scheduled"}:
            return
        item = {"recorded_at": datetime.now(timezone.utc).isoformat(), **payload}
        with self._lock:
            self._recent.append(item)
            if len(self._recent) > 200:
                del self._recent[:-200]
            try:
                self.path.parent.mkdir(parents=True, exist_ok=True)
                with self.path.open("a", encoding="utf-8") as handle:
                    handle.write(json.dumps(item, ensure_ascii=False, sort_keys=True) + "\n")
            except OSError as exc:
                logger.warning("Could not persist turn timing: %s", exc)

    @staticmethod
    def _p95(values: list[float]) -> float:
        ranked = sorted(values)
        return ranked[max(0, ceil(len(ranked) * 0.95) - 1)]

    def diagnostics(self, limit: int = 50) -> dict[str, Any]:
        with self._lock:
            samples = list(self._recent[-max(1, min(limit, 200)) :])
        aggregates: dict[str, dict[str, float | int]] = {}
        for metric in self._METRICS:
            values = [float(sample[metric]) for sample in samples if isinstance(sample.get(metric), (int, float))]
            if values:
                aggregates[metric] = {
                    "count": len(values),
                    "p50_ms": round(median(values), 2),
                    "p95_ms": round(self._p95(values), 2),
                }
        return {"path": str(self.path), "samples": samples, "aggregates": aggregates}


@dataclass
class RealtimeAppConfig:
    host: str = "127.0.0.1"
    port: int = 8011
    llm_base_url: str = "http://127.0.0.1:8080"
    llm_model: str | None = None
    llm_api_key: str | None = None
    llm_timeout_seconds: float = 75.0
    asr_mode: str = "local"
    asr_model_path: str = str(REPO_ROOT / "model" / "SenseVoiceSmall")
    asr_device: str = "cuda"
    mimo_api_base: str = "https://api.xiaomimimo.com/v1"
    vad_path: str = str(REPO_ROOT / "model" / "vad" / "silero_vad.onnx")
    vad_threshold: float = 0.5
    vad_min_speech_ms: int = 128
    vad_min_silence_ms: int = 800
    echo_cancellation_enabled: bool = False
    echo_cancellation_stream_delay_ms: int = 50
    timing_log_path: str = str(Path(__file__).resolve().parents[2] / "jarvis" / "runtime" / "diagnostics" / "turn-timings.jsonl")
    wake_word_enabled: bool = True
    wake_word_model_dir: str = str(
        Path(__file__).resolve().parents[2]
        / "jarvis"
        / "runtime"
        / "wakeword"
        / "sherpa-onnx-kws-zipformer-wenetspeech-3.3M-2024-01-01-mobile"
    )
    wake_word_keyword: str = "x iǎo ài t óng x ué :2.0 #0.5 @小爱同学"
    wake_word_phrase: str = "小爱同学"
    tts_enabled: bool = False
    tts_mode: str = "local"
    tts_model_path: str | None = None
    tts_lora_root: str | None = None
    debug_turns: bool = False
    debug_output_dir: str | None = None
    memory_enabled: bool = False


def _build_tts_service(config: RealtimeAppConfig) -> tuple["VoxCpmTtsService | None", str | None]:
    if not config.tts_enabled:
        return None, None

    if config.tts_mode == "cloud":
        try:
            if os.getenv("JARVIS_VOICE_PROFILE") == "streaming":
                speech_api = api_speech("tts")
                if speech_api:
                    return speech_api, None
                if os.getenv("JARVIS_STREAMING_TTS", "melo") != "qwen" or os.getenv("JARVIS_ALLOW_CLOUD_TTS") != "1":
                    return LocalSpeech(), None
                return RouterSpeech(), None
            return MimoTtsService(
                MimoTtsRuntimeConfig(
                    api_key=(os.getenv("XIAOMI_API_KEY") or os.getenv("MIMO_API_KEY") or "").strip(),
                    base_url=config.mimo_api_base,
                    voice=os.getenv("MIMO_TTS_VOICE", "茉莉"),
                    style_instruction=os.getenv(
                        "MIMO_TTS_STYLE",
                        "请自然、清晰地朗读下一条助手文本。中文使用普通话；英文单词和常见技术名词使用自然英语发音，"
                        "不要逐个拼读字母；中英文混合时保持语流自然。不要朗读 emoji、Markdown 标记、链接地址、代码块或控制符。"
                        "不要朗读这条指令。",
                    ),
                )
            ), None
        except Exception as exc:
            return None, f"failed to initialize MiMo cloud TTS: {exc}"

    try:
        from .tts_service import VoxCpmTtsService
    except Exception as exc:
        return None, f"optional TTS dependencies are unavailable: {exc}"

    try:
        service = VoxCpmTtsService(TTSRuntimeConfig(model_path=config.tts_model_path, lora_root=config.tts_lora_root))
    except Exception as exc:
        return None, f"failed to initialize optional TTS service: {exc}"

    return service, None


class RealtimeRuntime:
    def __init__(self, config: RealtimeAppConfig):
        self.config = config
        self.llm = LocalLLMClient(
            LLMRuntimeConfig(
                base_url=config.llm_base_url,
                model=config.llm_model,
                api_key=config.llm_api_key,
                timeout=config.llm_timeout_seconds,
            )
        )
        if config.asr_mode == "cloud" and os.getenv("JARVIS_VOICE_PROFILE") == "streaming":
            if os.getenv("QILO_VOICE_MODE") == "local" and config.tts_enabled and config.tts_mode == "cloud":
                # Independent CPU model loaders. Keep the same recognition and
                # synthesis graphs, but overlap file reads and initialization.
                with ThreadPoolExecutor(max_workers=1) as pool:
                    loading = pool.submit(_build_tts_service, config)
                    self.asr = StreamingRecognizer()
                    self.tts, self.tts_error = loading.result()
            else:
                self.asr = api_speech("asr") or StreamingRecognizer()
        elif config.asr_mode == "cloud":
            self.asr = MimoAsrService(
                MimoAsrRuntimeConfig(
                    api_key=(os.getenv("XIAOMI_API_KEY") or os.getenv("MIMO_API_KEY") or "").strip(),
                    base_url=config.mimo_api_base,
                    transcription_instruction=os.getenv(
                        "MIMO_ASR_INSTRUCTION",
                        DEFAULT_TRANSCRIPTION_INSTRUCTION,
                    ),
                )
            )
        else:
            self.asr = FunAsrService(
                ASRRuntimeConfig(
                    model_path=config.asr_model_path,
                    device=config.asr_device,
                )
            )
        self.tts_requested = bool(config.tts_enabled)
        if not hasattr(self, "tts"):
            self.tts, self.tts_error = _build_tts_service(config)
        self.timings = TurnTimingRecorder(config.timing_log_path)
        self.echo_cancellation_status: dict[str, Any] = {
            "enabled": config.echo_cancellation_enabled,
            "active": False,
            "stream_delay_ms": config.echo_cancellation_stream_delay_ms,
            "error": None,
        }
        # torch.compile(mode="reduce-overhead") stores its CUDA-graph manager in
        # thread-local storage, so every call that touches the compiled TTS model
        # (warmup, sample_rate, each streaming next()) must run on the SAME thread.
        # asyncio.to_thread uses the default multi-threaded pool, which routes calls
        # to arbitrary threads and trips `assert _is_key_in_tls(...)` in
        # cudagraph_trees. Pinning all TTS work to one dedicated thread fixes it.
        self.tts_executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix="tts")
        self.sleeping = False
        self.tts_voice_override: str | None = None
        # The HTTP control plane only enqueues into these loop-local websocket
        # queues. It never writes to a socket or touches the audio pipeline.
        self.realtime_connections: dict[str, asyncio.Queue[Any]] = {}
        self.judge_owner = None
        self.voice_users = set()
        self.voice_timer = None
        self.voice_loading = {}
        self.voice_idle_seconds = 180
        self.wake_word: WakeWordDetector | None = None
        self.wake_word_error: str | None = None
        if config.wake_word_enabled:
            try:
                self.wake_word = WakeWordDetector(
                    config.wake_word_model_dir,
                    keyword=config.wake_word_keyword,
                )
            except Exception as exc:
                self.wake_word_error = str(exc)
                logger.warning("Wake-word detection is unavailable: %s", exc)
        # NOTE(llm-api-mode): when the chat LLM runs against an external
        # OpenAI-compatible API (config.llm_api_key set), the mem0 inference LLM
        # is still pointed at llm_base_url WITHOUT the api_key. Memory is disabled
        # by default so this is deferred, but if memory is later enabled in API
        # mode, thread config.llm_api_key through MemoryRuntimeConfig here too.
        self.memory = RealtimeMemoryService(
            MemoryRuntimeConfig.from_env(
                llm_base_url=config.llm_base_url,
                llm_model=config.llm_model,
                enabled=config.memory_enabled,
            )
        )
        logger.info("[MEMORY-BOOT] enabled=%s available=%s last_error=%s",
                    self.memory.config.enabled, self.memory.available,
                    self.memory._last_error)

    def use_voice(self, owner, active):
        """Track microphone streams and in-flight work, not idle WebSockets."""
        if self.voice_timer:
            self.voice_timer.cancel()
            self.voice_timer = None
        if active:
            self.voice_users.add(owner)
        else:
            self.voice_users.discard(owner)
        if not self.voice_users:
            self.voice_timer = asyncio.get_running_loop().call_later(
                self.voice_idle_seconds, self.release_idle)

    def release_idle(self):
        if self.voice_users or self.voice_loading:
            return
        # Only release native ONNX sessions. Keep the short-reply PCM cache,
        # websocket, session history, wake word and remote adapters intact.
        if isinstance(self.asr, StreamingRecognizer):
            self.asr.engine = self.asr.final_engine = None
            self.asr.is_warmed = False
        if isinstance(self.tts, LocalSpeech):
            self.tts.engine = None
            self.tts.is_warmed = False

    def prepare_voice(self, recognition=True):
        # Coalesce concurrent wakeups. Synthesis may warm during recording
        # and inference but must never delay the final transcript.
        def done(key, task):
            self.voice_loading.pop(key, None)
            self.use_voice(None, False)
            if not task.cancelled() and task.exception():
                logger.warning("Could not restore %s (%s)", key, type(task.exception()).__name__)

        async def restore(key):
            if key == "asr":
                self.asr = await asyncio.to_thread(StreamingRecognizer)
            else:
                fresh = await asyncio.get_running_loop().run_in_executor(self.tts_executor, LocalSpeech)
                fresh._short_audio = self.tts._short_audio
                self.tts = fresh

        need_asr = (recognition and isinstance(self.asr, StreamingRecognizer)
                    and self.asr.engine is None and self.asr.final_engine is None)
        need_tts = isinstance(self.tts, LocalSpeech) and self.tts.engine is None
        for key, needed in (("asr", need_asr), ("tts", need_tts)):
            if needed and key not in self.voice_loading:
                task = self.voice_loading[key] = asyncio.create_task(restore(key))
                task.add_done_callback(lambda task, key=key: done(key, task))

    async def resume_voice(self, kind=None):
        self.prepare_voice(kind != "tts")
        wait = [asyncio.shield(t) for k,t in self.voice_loading.items() if kind is None or k == kind]
        if wait:
            await asyncio.gather(*wait)

    async def prepare_continuous(self):
        await self.resume_voice("asr")
        if isinstance(self.asr, StreamingRecognizer) and self.asr.engine is None:
            await asyncio.to_thread(self.asr.online)

    def prefetch_online(self):
        if "online" in self.voice_loading or not isinstance(self.asr, StreamingRecognizer):
            return
        async def preload():
            try:
                await self.prepare_continuous()
            except Exception as exc:
                logger.warning("Online ASR prefetch failed (%s)", type(exc).__name__)
            finally:
                self.voice_loading.pop("online", None)
                self.use_voice(None, False)
        self.voice_loading["online"] = asyncio.create_task(preload())

    @property
    def tts_enabled(self) -> bool:
        return self.tts is not None

    def enter_sleep(self) -> bool:
        if self.wake_word is None:
            return False
        self.sleeping = True
        self.wake_word.reset()
        return True

    def wake(self) -> None:
        self.sleeping = False
        if self.wake_word is not None:
            self.wake_word.reset()

    def set_tts_voice(self, voice: str) -> dict[str, str]:
        if self.tts is None:
            raise RuntimeError(self.tts_error or "TTS is disabled")
        requested = str(voice or "").strip()
        available = {
            str(item.get("path") or "").strip(): str(item.get("label") or "").strip()
            for item in self.tts.list_lora_checkpoints()
        }
        if requested not in available:
            raise ValueError(f"unknown TTS voice: {requested}")
        self.tts_voice_override = requested
        return {"voice": requested, "label": available[requested]}

    def tts_options_for_request(self, options: TTSRequestOptions) -> TTSRequestOptions:
        if not self.tts_voice_override:
            return options
        return replace(options, lora_selection=self.tts_voice_override)


def _decode_pcm16(audio_bytes: bytes) -> np.ndarray:
    return np.frombuffer(audio_bytes, dtype=np.int16).astype(np.float32) / 32768.0


def _clean_text(value: Any) -> str | None:
    text = str(value or "").strip()
    return text or None


def _assistant_error_payload(error: BaseException, *, code: str | None = None) -> dict[str, Any]:
    """Map provider failures to a stable realtime error contract."""

    raw = str(error or "").strip()
    lowered = raw.lower()
    normalized_code = code
    if normalized_code is None:
        if "content_filter" in lowered or "finish_reason: content_filter" in lowered:
            normalized_code = "content_filter"
        elif isinstance(error, TimeoutError) or "timed out" in lowered or "timeout" in lowered or "超时" in raw:
            normalized_code = "timeout"
        elif "connection" in lowered or "network" in lowered or "socket" in lowered:
            normalized_code = "transport"
        elif "upstream" in lowered or any(status in lowered for status in ("500", "502", "503", "504")):
            normalized_code = "upstream"
        elif "no speakable" in lowered:
            normalized_code = "empty_response"
        else:
            normalized_code = "unknown"

    messages = {
        "content_filter": "模型拒绝了这次请求，可能触发了内容安全策略。请换一种说法，或切换到新会话。",
        "timeout": "模型响应超时，本次请求已结束。请重试，或先切换到新会话。",
        "transport": "模型连接中断，本次请求已结束。请检查网络后重试。",
        "upstream": "模型服务暂时不可用，本次请求已结束。请稍后重试。",
        "empty_response": "模型没有返回可播报文本，本次请求已结束。",
        "asr": "语音识别失败，本次请求已结束。",
        "tts": "语音播报失败，文本回应仍可能已经生成。",
    }
    retryable = normalized_code not in {"content_filter"}
    payload: dict[str, Any] = {
        "code": normalized_code,
        "retryable": retryable,
        "message": messages.get(normalized_code, raw or "实时服务返回了一个未分类错误。"),
    }
    if normalized_code not in messages and raw:
        payload["detail"] = raw[:500]
    return payload


def _enqueue_assistant_speak(
    connections: dict[str, asyncio.Queue[Any]],
    text: str,
    source: str,
    task_id: str,
    session_id: str | None = None,
) -> int:
    """Enqueue a proactive assistant utterance without creating a user turn."""

    targets = (
        {session_id: connections.get(session_id)}
        if session_id
        else dict(connections)
    )
    recipients = 0
    for target_id, connection_queue in targets.items():
        if connection_queue is None:
            continue
        connection_queue.put_nowait(
            {
                "type": "assistant.speak",
                "text": text,
                "source": source,
                "task_id": task_id,
                "session_id": target_id,
            }
        )
        recipients += 1
    return recipients


def _is_usable_transcript(value: str) -> bool:
    """Reject obvious ASR artifacts before they become a conversational turn."""

    text = str(value or "").strip()
    if not text:
        return False

    # A response made entirely of angle-bracket placeholders has no linguistic
    # content. This is a format check, never a vocabulary or intent rule.
    if re.fullmatch(r"\s*(?:<[^>\r\n]{1,64}>\s*)+", text):
        return False

    # This is deliberately structural rather than intent-based: repeated markup
    # such as "<chinese>" is an ASR failure, not a request the agent should infer.
    tokens = re.findall(r"<[^>]{1,64}>|[\u4e00-\u9fffA-Za-z0-9]+", text)
    if len(tokens) < 8:
        return True
    distinct = len(set(tokens))
    markup = sum(token.startswith("<") and token.endswith(">") for token in tokens)
    most_common = max(tokens.count(token) for token in set(tokens))
    if markup / len(tokens) >= 0.5:
        return False
    if most_common / len(tokens) >= 0.8 and len(text) >= 48:
        return False
    return distinct / len(tokens) >= 0.12


def _number_or_none(value: Any, kind: type[int] | type[float]):
    if value is None or value == "":
        return None
    return kind(value)


def _build_tts_options(payload: dict[str, Any], base: TTSRequestOptions | None = None) -> TTSRequestOptions:
    nested = payload.get("tts_options")
    source = nested if isinstance(nested, dict) else payload
    current = base or TTSRequestOptions()
    return TTSRequestOptions(
        model_version=_clean_text(source.get("model_version", current.model_version)) or current.model_version,
        lora_selection=_clean_text(source.get("lora_selection", current.lora_selection)),
        prompt_audio_path=_clean_text(source.get("prompt_audio_path", current.prompt_audio_path)),
        prompt_text=_clean_text(source.get("prompt_text", current.prompt_text)),
        reference_wav_path=_clean_text(source.get("reference_wav_path", current.reference_wav_path)),
        cfg_value=_number_or_none(source.get("cfg_value", current.cfg_value), float),
        inference_timesteps=_number_or_none(source.get("inference_timesteps", current.inference_timesteps), int),
        seed=_number_or_none(source.get("seed", current.seed), int),
    )


def _bool_flag(value: Any, default: bool = False) -> bool:
    if value is None:
        return bool(default)
    if isinstance(value, bool):
        return value
    text = str(value).strip().lower()
    if text in {"1", "true", "yes", "on"}:
        return True
    if text in {"0", "false", "no", "off"}:
        return False
    return bool(default)


def create_app(config: RealtimeAppConfig | None = None):
    config = config or RealtimeAppConfig()
    runtime = RealtimeRuntime(config)
    app = FastAPI(title="MiniMind Realtime Backend", version="0.1.0")
    app.state.realtime_runtime = runtime

    @app.get("/health")
    async def health():
        models = []
        upstream_ok = True
        error_message = None
        try:
            models = [config.llm_model] if os.getenv("QILO_VOICE_MODE") and config.llm_model else runtime.llm.list_models()
        except Exception as exc:
            # Remote OpenAI-compatible endpoints often don't expose /v1/models,
            # or require scopes that chat completions don't. When the user has
            # already configured an explicit model name (API mode), don't treat
            # a failed models listing as "backend not ready" — that would block
            # Electron's startup wait forever.
            if config.llm_model:
                upstream_ok = True
                models = [config.llm_model]
                error_message = f"models list unavailable (using configured model): {exc}"
            else:
                upstream_ok = False
                error_message = str(exc)
        notes = [
            "text.input is available in the scaffold",
            "binary audio streaming is now supported",
        ]
        if runtime.tts_enabled:
            notes.append("Speech synthesis enabled")
        elif runtime.tts_requested:
            notes.append("tts was requested but the optional VoxCPM stack is unavailable, so the backend is running text-only")
        else:
            notes.append("tts is disabled by default in the slim runtime path")
        return {
            "status": "ok",
            "service": "minimind-realtime",
            "ws_path": "/ws/realtime",
            "upstream_ok": upstream_ok,
            "upstream_models": models,
            "llm_base_url": config.llm_base_url,
            "llm_model": config.llm_model,
            "llm_timeout_seconds": config.llm_timeout_seconds,
            "error_message": error_message,
            "asr_model_path": config.asr_model_path,
            "asr_device": config.asr_device,
            "asr_warmed": runtime.asr.is_warmed,
            "voice_active": bool(runtime.voice_users),
            "connections": len(runtime.realtime_connections),
            "profile": os.getenv("QILO_VOICE_MODE","custom"),
            "turn_ready": bool(runtime.judge_owner and runtime.judge_owner.judge.ready.is_set()),
            "local_asr_loaded": isinstance(runtime.asr, StreamingRecognizer) and (
                runtime.asr.engine is not None or runtime.asr.final_engine is not None),
            "local_tts_loaded": isinstance(runtime.tts, LocalSpeech) and runtime.tts.engine is not None,
            "streaming_asr": isinstance(runtime.asr, StreamingRecognizer),
            "final_asr": "SenseVoice" if getattr(runtime.asr, "final_engine", None) is not None else None,
            "vad_path": config.vad_path,
            "wake_word_enabled": runtime.wake_word is not None,
            "wake_word_phrase": config.wake_word_phrase if runtime.wake_word is not None else None,
            "wake_word_error": runtime.wake_word_error,
            "sleeping": runtime.sleeping,
            "tts_requested": runtime.tts_requested,
            "speech_preferences": preferences() if isinstance(runtime.tts, LocalSpeech) else None,
            "tts_enabled": runtime.tts_enabled,
            "tts_warmed": runtime.tts.is_warmed if runtime.tts is not None else False,
            "tts_error": runtime.tts_error,
            "tts_model_path": config.tts_model_path,
            "tts_lora_root": config.tts_lora_root,
            "tts_voice_override": runtime.tts_voice_override,
            "vad_threshold": config.vad_threshold,
            "vad_min_speech_ms": config.vad_min_speech_ms,
            "vad_min_silence_ms": config.vad_min_silence_ms,
            "echo_cancellation": runtime.echo_cancellation_status,
            "timing_log_path": str(runtime.timings.path),
            "memory": runtime.memory.status_dict(),
            "notes": notes,
        }

    @app.post("/control/sleep")
    async def control_sleep():
        if not runtime.enter_sleep():
            raise HTTPException(status_code=503, detail=runtime.wake_word_error or "wake-word detection is unavailable")
        return {"ok": True, "sleeping": True, "wake_word_phrase": config.wake_word_phrase}

    @app.post("/control/wake")
    async def control_wake():
        runtime.wake()
        return {"ok": True, "sleeping": False, "wake_word_phrase": config.wake_word_phrase}

    @app.post("/control/assistant/speak")
    async def control_assistant_speak(request: Request, payload: dict[str, Any] | None = None):
        # This is intentionally a loopback-only control plane. The bridge lives
        # on the same machine and must not expose an arbitrary speech endpoint
        # to the LAN.
        client_host = request.client.host if request.client is not None else None
        if client_host not in {"127.0.0.1", "::1", "localhost"}:
            raise HTTPException(status_code=403, detail="assistant speak control is loopback-only")
        body = payload or {}
        text = _clean_text(body.get("text"))
        if not text:
            raise HTTPException(status_code=400, detail="text must be a non-empty string")
        source = (_clean_text(body.get("source")) or "external")[:64]
        task_id = (_clean_text(body.get("task_id")) or f"speak-{uuid.uuid4().hex[:8]}")[:128]
        session_id = _clean_text(body.get("session_id"))
        recipient_count = _enqueue_assistant_speak(
            runtime.realtime_connections,
            text,
            source,
            task_id,
            session_id=session_id,
        )
        return {
            "ok": True,
            "queued": recipient_count > 0,
            "recipient_count": recipient_count,
            "task_id": task_id,
            "source": source,
            "session_id": session_id,
        }

    @app.post("/control/tts/voice")
    async def control_tts_voice(payload: dict[str, Any]):
        try:
            selected = runtime.set_tts_voice(str(payload.get("voice") or ""))
        except RuntimeError as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        return {"ok": True, **selected}

    @app.get("/diagnostics/timing")
    async def timing_diagnostics(limit: int = 50):
        return {
            "vad_threshold": config.vad_threshold,
            "vad_min_speech_ms": config.vad_min_speech_ms,
            "vad_min_silence_ms": config.vad_min_silence_ms,
            **runtime.timings.diagnostics(limit),
        }

    @app.get("/diagnostics/echo-cancellation")
    async def echo_cancellation_diagnostics():
        return runtime.echo_cancellation_status

    @app.post("/warmup")
    async def warmup(payload: dict[str, Any] | None = None):
        lease = object()
        runtime.use_voice(lease, True)
        try:
            await runtime.resume_voice()
            return await warm_models(payload)
        finally:
            runtime.use_voice(lease, False)

    async def warm_models(payload):
        request = payload or {}
        force = bool(request.get("force", False))
        started_at = perf_counter()
        tts_options = _build_tts_options(request)
        # The microphone and recognizer needn't wait for the optional voice
        # process. Its existing synthesis lease still waits for the selected voice.
        engine = preferences()[0]
        optional = isinstance(runtime.tts, LocalSpeech) and engine in LOCAL_ENGINES
        background = optional and not force and request.get("background_voice") is True
        if background:
            local_voice.prime(engine)
        asr_result = await asyncio.to_thread(runtime.asr.warmup, force)
        tts_result: dict[str, Any] = {}
        if runtime.tts is not None:
            loop = asyncio.get_running_loop()
            tts_result = await loop.run_in_executor(
                runtime.tts_executor, runtime.tts.warmup, tts_options, force
            )
            if background:
                tts_result["local_voice_requested"] = engine
            elif optional:
                try:
                    await local_voice.warm(engine)
                    tts_result["local_voice"] = engine
                except Exception as error:
                    logger.warning("Voice warmup failed (%s)", type(error).__name__)
                    tts_result["local_voice"] = "melo"
        elif runtime.tts_requested and runtime.tts_error:
            tts_result = {
                "tts_skipped": True,
                "tts_error": runtime.tts_error,
            }
        cached = bool(asr_result.get("cached", False))
        if tts_result:
            cached = cached and bool(tts_result.get("cached", False))
        return {
            "ok": True,
            "cached": cached,
            **asr_result,
            **tts_result,
            "total_ms": round((perf_counter() - started_at) * 1000.0, 2),
        }

    @app.get("/tts/lora/catalog")
    async def tts_lora_catalog():
        if runtime.tts is None:
            if runtime.tts_error:
                raise HTTPException(status_code=503, detail=runtime.tts_error)
            raise HTTPException(status_code=404, detail="TTS is disabled")
        return {"models": runtime.tts.list_lora_checkpoints()}

    @app.websocket("/ws/realtime")
    async def websocket_realtime(websocket: WebSocket) -> None:
        await websocket.accept()
        send_lock = asyncio.Lock()
        queue: asyncio.Queue[Any] = asyncio.Queue()
        session_id = f"session-{uuid.uuid4().hex[:8]}"
        runtime.realtime_connections[session_id] = queue
        state = RealtimeSessionState(session_id=session_id)
        vad_session = RealtimeSession(
            config.vad_path,
            VADConfig(
                threshold=config.vad_threshold,
                min_speech_ms=config.vad_min_speech_ms,
                min_silence_ms=config.vad_min_silence_ms,
            ),
        )
        overlap = vad_session.overlap = OverlapGate(preferences()[2])
        continuous = websocket.query_params.get("capture") != "hold"
        def ensure_judge():
            # A text-only connection cannot supply a time-aligned playback
            # reference. Reserve the CPU controller for a playback client.
            if (continuous and isinstance(runtime.tts, (LocalSpeech, ApiSpeech)) and runtime.judge_owner is None
                    and overlap.mode == "auto" and overlap.judge is None):
                overlap.judge = create_judge()
                if overlap.judge is not None:
                    runtime.judge_owner = overlap

        warm_task = None
        memory_touch = float("-inf")

        async def touch_memory():
            with contextlib.suppress(Exception):
                await asyncio.to_thread(runtime.llm.warm_memory)

        async def warm_session(sid):
            try:
                await asyncio.to_thread(runtime.llm.warm_session, sid)
            except Exception as exc:
                logger.warning("Session prewarm failed (%s)", type(exc).__name__)

        recognition = None
        partial = ""
        smart = _bool_flag(os.getenv("MINIMIND_SMART_TURN"), config.asr_mode == "cloud")
        detector = await PauseDetector.create() if continuous and smart else None
        echo_canceller, echo_cancellation_error = create_echo_canceller(
            EchoCancellationConfig(
                enabled=config.echo_cancellation_enabled,
                sample_rate=vad_session.config.sample_rate,
                stream_delay_ms=config.echo_cancellation_stream_delay_ms,
            )
        )
        runtime.echo_cancellation_status = (
            echo_canceller.diagnostics()
            if echo_canceller is not None
            else {
                "enabled": config.echo_cancellation_enabled,
                "active": False,
                "stream_delay_ms": config.echo_cancellation_stream_delay_ms,
                "error": echo_cancellation_error,
            }
        )
        active_task: asyncio.Task | None = None
        pending_proactive: deque[dict[str, Any]] = deque()
        interrupt_event = asyncio.Event()
        session_tts_options = TTSRequestOptions()
        turn_capture = TurnCaptureRecorder(
            config.debug_output_dir,
            sample_rate=vad_session.config.sample_rate,
            enabled=config.debug_turns,
            session_id=session_id,
        )

        async def send_json(payload: dict) -> None:
            async with send_lock:
                await websocket.send_json(payload)

        async def receiver() -> None:
            try:
                while True:
                    message = await websocket.receive()
                    if message.get("type") == "websocket.disconnect":
                        queue.put_nowait({"type": "socket.closed"})
                        break
                    if message.get("text") is not None:
                        queue.put_nowait(json.loads(message["text"]))
                    elif message.get("bytes") is not None:
                        queue.put_nowait(message["bytes"])
            except WebSocketDisconnect:
                queue.put_nowait({"type": "socket.closed"})

        async def notify_vad() -> None:
            await send_json({"type": "vad", "speaking": vad_session.speaking, "auto_interrupt": True})

        async def abort_active_agent_turn(request_id: str | None) -> None:
            if not request_id or state.active_request_id != request_id:
                return
            try:
                await asyncio.to_thread(runtime.llm.abort_session, session_id)
            except Exception as exc:
                logger.warning(
                    "Could not abort active Pi turn | session_id=%s | request_id=%s | error=%s",
                    session_id,
                    request_id,
                    exc,
                )

        def track_active_task(task: asyncio.Task) -> asyncio.Task:
            """Wake the websocket loop so queued proactive speech can drain."""
            runtime.use_voice(task, True)

            def on_done(_completed: asyncio.Task) -> None:
                runtime.use_voice(_completed, False)
                if not websocket.client_state.name == "DISCONNECTED":
                    queue.put_nowait({"type": "assistant.proactive.drain"})

            task.add_done_callback(on_done)
            return task

        def start_next_proactive_if_idle() -> bool:
            nonlocal active_task
            if active_task is not None and not active_task.done():
                return False
            # A user speech turn has priority over queued proactive narration.
            if vad_session.speaking or not pending_proactive:
                return False
            message = pending_proactive.popleft()
            proactive_task_id = str(message.get("task_id") or f"speak-{uuid.uuid4().hex[:8]}")
            active_task = track_active_task(
                asyncio.create_task(
                    run_text_request(
                        "",
                        turn_id=proactive_task_id,
                        tts_options=session_tts_options,
                        proactive_text=str(message["text"]),
                        proactive_source=str(message.get("source") or "external")[:64],
                        proactive_task_id=proactive_task_id,
                    )
                )
            )
            return True

        async def run_text_request(
            user_text: str,
            turn_id: str | None = None,
            request_id: str | None = None,
            tts_options: TTSRequestOptions | None = None,
            turn_timing: dict[str, float | None] | None = None,
            proactive_text: str | None = None,
            proactive_source: str | None = None,
            proactive_task_id: str | None = None,
        ) -> None:
            stream = None
            full_text = ""
            request_id = str(request_id or f"req-{uuid.uuid4().hex[:8]}").strip()[:128]
            if not request_id:
                request_id = f"req-{uuid.uuid4().hex[:8]}"
            segmenter = StreamingTextSegmenter(early_clause=isinstance(runtime.tts, (LocalSpeech, RouterSpeech, ApiSpeech)))
            tts_queue: asyncio.Queue[str | None] = asyncio.Queue()
            engine, style, overlap.mode = preferences()
            if not isinstance(runtime.tts, LocalSpeech):
                engine = "default"
            if engine in LOCAL_ENGINES:
                local_voice.prime(engine)
            live_text = asyncio.Queue() if engine not in ("default", "melo") else None
            live_stream = speech(engine, style, live_text) if live_text is not None else None
            first_packet = None
            first_delta = asyncio.Event()
            short_local = False
            if live_stream is not None and engine not in LOCAL_ENGINES:
                first_packet = asyncio.create_task(anext(live_stream))

            def append_delta(value):
                nonlocal short_local, first_packet
                if live_text is None:
                    return
                live_text.put_nowait(value)
                if not first_delta.is_set():
                    if engine in LOCAL_ENGINES:
                        # A tiny isolated number or name can cause an autoregressive
                        # model to repeat or improvise. Route the entire short turn
                        # to deterministic local synthesis, never switch mid-speech.
                        if engine == "moss" and prefer_short_voice(full_text):
                            if value is not None:
                                return
                            short_local = True
                        else:
                            first_packet = asyncio.create_task(anext(live_stream))
                    first_delta.set()

            def finish_input():
                append_delta(None)
                tts_queue.put_nowait(None)
            phrase_timer = None
            text_finished = proactive_text is not None
            request_tts_options = runtime.tts_options_for_request(tts_options or session_tts_options)
            timing = dict(turn_timing or {})
            speech_finished_at = timing.get("speech_finished_at")
            vad_session.generating = True
            state.active_request_id = request_id
            interrupt_event.clear()
            loop = asyncio.get_running_loop()

            def log_timing(stage: str, event_at: float | None = None, **fields: Any) -> None:
                timing_payload = _log_turn_timing(
                    session_id,
                    turn_id,
                    stage,
                    event_at=event_at,
                    speech_finished_at=speech_finished_at,
                    assistant_request_id=request_id,
                    **fields,
                )
                runtime.timings.record(timing_payload)

            def queue_phrase(chunk: str, reason: str) -> None:
                nonlocal phrase_timer
                if phrase_timer is not None:
                    phrase_timer.cancel()
                    phrase_timer = None
                if not chunk or interrupt_event.is_set():
                    return
                if timing.get("tts_first_segment_ready_at") is None:
                    now = timing["tts_first_segment_ready_at"] = perf_counter()
                    log_timing(
                        "tts.first_segment_ready", now, chunk_chars=len(chunk),
                        llm_request_to_first_segment_ms=_elapsed_ms(timing.get("llm_request_started_at"), now),
                        llm_first_text_to_first_segment_ms=_elapsed_ms(timing.get("llm_first_text_at"), now),
                        flushed_at_stream_end=reason == "end", reason=reason,
                    )
                tts_queue.put_nowait(chunk)

            def on_phrase_timeout() -> None:
                nonlocal phrase_timer
                phrase_timer = None
                if not interrupt_event.is_set() and not text_finished:
                    queue_phrase(segmenter.flush_pending(), "timer")

            async def run_tts_worker() -> None:
                if runtime.tts is None:
                    return
                await runtime.resume_voice("tts")
                loop = asyncio.get_running_loop()
                live = live_stream is not None
                if live:
                    await first_delta.wait()
                    live = not short_local
                while True:
                    text = full_text if live else await tts_queue.get()
                    try:
                        if not text or interrupt_event.is_set():
                            return
                        tts_request_id = f"tts-{uuid.uuid4().hex[:8]}"
                        tts_request_started_at = perf_counter()
                        if timing.get("tts_request_started_at") is None:
                            timing["tts_request_started_at"] = tts_request_started_at
                            log_timing(
                                "tts.request_started",
                                tts_request_started_at,
                                tts_request_id=tts_request_id,
                                chunk_chars=len(text),
                                llm_first_text_to_tts_request_ms=_elapsed_ms(
                                    timing.get("llm_first_text_at"),
                                    tts_request_started_at,
                                ),
                                first_segment_to_tts_request_ms=None if live else _elapsed_ms(
                                    timing.get("tts_first_segment_ready_at"),
                                    tts_request_started_at,
                                ),
                            )
                        sample_rate = 24000 if live else await loop.run_in_executor(
                            runtime.tts_executor, runtime.tts.sample_rate, request_tts_options
                        )
                        await send_json(
                            {
                                "type": "assistant.audio.start",
                                "request_id": tts_request_id,
                                "assistant_request_id": request_id,
                                "turn_id": turn_id,
                                "sample_rate": sample_rate,
                                "audio_format": "pcm_f32le",
                                "text": text,
                            }
                        )
                        audio_start_sent_at = perf_counter()
                        if timing.get("tts_audio_start_sent_at") is None:
                            timing["tts_audio_start_sent_at"] = audio_start_sent_at
                            log_timing(
                                "tts.audio_start_sent",
                                audio_start_sent_at,
                                tts_request_id=tts_request_id,
                                tts_request_to_audio_start_ms=_elapsed_ms(
                                    timing.get("tts_request_started_at"),
                                    audio_start_sent_at,
                                ),
                            )
                        if not live:
                            audio_stream = runtime.tts.stream_tts(text, options=request_tts_options)
                        chunk_index = 0
                        total_samples = 0
                        captured_chunks: list[np.ndarray] | None = [] if turn_capture.enabled else None
                        while not interrupt_event.is_set():
                            if live:
                                item = first_packet if not chunk_index else asyncio.create_task(anext(live_stream, None))
                            else:
                                item = loop.run_in_executor(runtime.tts_executor, _next_stream_item, audio_stream)
                            stopped = asyncio.create_task(interrupt_event.wait())
                            try:
                                timeout = (90 if engine == "cosy" else 25 if engine in LOCAL_ENGINES else 5) if live and not chunk_index else (90 if engine == "cosy" else 25)
                                await asyncio.wait((item, stopped), timeout=timeout, return_when=asyncio.FIRST_COMPLETED)
                                if interrupt_event.is_set():
                                    break
                                if not item.done():
                                    raise TimeoutError("Speech chunk timeout")
                                if live:
                                    audio = item.result()
                                    done = audio is None
                                else:
                                    done, audio = item.result()
                            finally:
                                stopped.cancel()
                                item.cancel()
                                await asyncio.gather(item, stopped, return_exceptions=True)
                            if done or interrupt_event.is_set():
                                break
                            encoded, num_samples = _encode_pcm_f32(audio)
                            overlap.add_reference(audio, sample_rate)
                            total_samples += num_samples
                            if captured_chunks is not None:
                                captured_chunks.append(np.asarray(audio, dtype=np.float32).reshape(-1))
                            await send_json(
                                {
                                    "type": "assistant.audio.chunk",
                                    "request_id": tts_request_id,
                                    "assistant_request_id": request_id,
                                    "turn_id": turn_id,
                                    "index": chunk_index,
                                    "sample_rate": sample_rate,
                                    "audio_format": "pcm_f32le",
                                    "num_samples": num_samples,
                                    "data": encoded,
                                }
                            )
                            chunk_sent_at = perf_counter()
                            if timing.get("tts_first_audio_chunk_at") is None:
                                timing["tts_first_audio_chunk_at"] = chunk_sent_at
                                log_timing(
                                    "tts.first_audio_chunk_sent",
                                    chunk_sent_at,
                                    tts_request_id=tts_request_id,
                                    num_samples=num_samples,
                                    tts_request_to_first_audio_ms=_elapsed_ms(
                                        timing.get("tts_request_started_at"),
                                        chunk_sent_at,
                                    ),
                                )
                                log_timing(
                                    "turn.first_audio_summary",
                                    chunk_sent_at,
                                    text_complete_at_first_audio=text_finished,
                                    speech_provider=engine if live else type(runtime.tts).__name__,
                                    text_chars_at_first_audio=len(full_text),
                                    first_audio_segment_chars=len(text),
                                    # vad_tail_ms: user-finished-speech -> VAD speech_end.
                                    vad_tail_ms=timing.get("vad_tail_ms"),
                                    # speech_end_to_turn_start_ms: VAD speech_end -> backend
                                    # turn task actually starts.
                                    speech_end_to_turn_start_ms=_elapsed_ms(
                                        timing.get("speech_end_detected_at"),
                                        timing.get("turn_started_at"),
                                    ),
                                    # asr_ms: ASR transcription duration.
                                    asr_ms=_elapsed_ms(
                                        timing.get("asr_started_at"),
                                        timing.get("asr_completed_at"),
                                    ),
                                    asr_done_to_llm_request_ms=_elapsed_ms(
                                        timing.get("asr_completed_at"),
                                        timing.get("llm_request_started_at"),
                                    ),
                                    memory_search_ms=_elapsed_ms(
                                        timing.get("memory_search_started_at"),
                                        timing.get("memory_search_completed_at"),
                                    ),
                                    # llm_request_to_first_text_ms: LLM request start ->
                                    # first speakable text delta from the model.
                                    llm_request_to_first_text_ms=_elapsed_ms(
                                        timing.get("llm_request_started_at"),
                                        timing.get("llm_first_text_at"),
                                    ),
                                    # llm_first_text_to_first_segment_ms: first text delta ->
                                    # first segment that the segmenter is willing to hand to TTS.
                                    llm_first_text_to_first_segment_ms=_elapsed_ms(
                                        timing.get("llm_first_text_at"),
                                        timing.get("tts_first_segment_ready_at"),
                                    ),
                                    first_segment_to_tts_request_ms=None if live else _elapsed_ms(
                                        timing.get("tts_first_segment_ready_at"),
                                        timing.get("tts_request_started_at"),
                                    ),
                                    tts_request_to_audio_start_ms=_elapsed_ms(
                                        timing.get("tts_request_started_at"),
                                        timing.get("tts_audio_start_sent_at"),
                                    ),
                                    # tts_request_to_first_audio_ms: TTS request start ->
                                    # first emitted audio chunk.
                                    tts_request_to_first_audio_ms=_elapsed_ms(
                                        timing.get("tts_request_started_at"),
                                        chunk_sent_at,
                                    ),
                                    speech_end_to_first_audio_ms=_elapsed_ms(
                                        timing.get("speech_end_detected_at"),
                                        chunk_sent_at,
                                    ),
                                    # total_to_first_audio_ms: user-finished-speech estimate ->
                                    # first emitted audio chunk.
                                    total_to_first_audio_ms=_elapsed_ms(
                                        speech_finished_at,
                                        chunk_sent_at,
                                    ),
                                )
                            chunk_index += 1
                        if captured_chunks:
                            full_audio = np.concatenate(captured_chunks)
                            await asyncio.to_thread(
                                turn_capture.capture_tts_turn,
                                turn_id or request_id,
                                full_audio,
                                full_text if live else text,
                                request_id=tts_request_id,
                                sample_rate=sample_rate,
                                interrupted=interrupt_event.is_set(),
                                extra={"chunk_count": chunk_index, "assistant_request_id": request_id},
                            )
                        await send_json(
                            {
                                "type": "assistant.audio.completed",
                                "request_id": tts_request_id,
                                "assistant_request_id": request_id,
                                "turn_id": turn_id,
                                "chunk_count": chunk_index,
                                "total_samples": total_samples,
                                "interrupted": interrupt_event.is_set(),
                            }
                        )
                        if live:
                            return
                    except Exception as exc:
                        logger.warning("Speech failed: %s (%s)", engine, type(exc).__name__)
                        if live and not timing.get("tts_first_audio_chunk_at") and not interrupt_event.is_set():
                            # Replay the parallel, segmented queue only if nothing was audible.
                            await send_json({"type": "assistant.audio.completed", "request_id": tts_request_id,
                                             "assistant_request_id": request_id, "turn_id": turn_id,
                                             "chunk_count": 0, "total_samples": 0, "interrupted": False})
                            await send_json({"type": "speech.fallback", "provider": engine,
                                             "reason": type(exc).__name__})
                            live = False
                            continue
                        await send_json(
                            {
                                "type": "assistant.audio.error",
                                "assistant_request_id": request_id,
                                "turn_id": turn_id,
                                **_assistant_error_payload(exc, code="tts"),
                            }
                        )
                        return

            tts_task = asyncio.create_task(run_tts_worker())
            assistant_metadata = {
                "source": proactive_source,
                "task_id": proactive_task_id,
            } if proactive_text is not None else {}
            await send_json({"type": "assistant.started", "request_id": request_id, "turn_id": turn_id, **assistant_metadata})
            try:
                if proactive_text is not None:
                    full_text = proactive_text
                    append_delta(proactive_text)
                    await send_json(
                        {
                            "type": "assistant.delta",
                            "request_id": request_id,
                            "turn_id": turn_id,
                            "text": proactive_text,
                            **assistant_metadata,
                        }
                    )
                    for chunk in segmenter.feed(proactive_text):
                        await tts_queue.put(chunk)
                    final_tts_chunk = segmenter.flush()
                    if final_tts_chunk:
                        await tts_queue.put(final_tts_chunk)
                    finish_input()
                    await send_json({"type": "assistant.text.completed", "request_id": request_id, "turn_id": turn_id})
                    await tts_task
                    await send_json(
                        {
                            "type": "assistant.completed",
                            "request_id": request_id,
                            "turn_id": turn_id,
                            "interrupted": interrupt_event.is_set(),
                            "text": full_text,
                            **assistant_metadata,
                        }
                    )
                    return
                memory_context = ""
                if runtime.memory.available:
                    timing["memory_search_started_at"] = perf_counter()
                    memory_context = await asyncio.to_thread(runtime.memory.search_context, user_text)
                    timing["memory_search_completed_at"] = perf_counter()
                    log_timing(
                        "memory.search_completed",
                        timing["memory_search_completed_at"],
                        memory_search_ms=_elapsed_ms(
                            timing.get("memory_search_started_at"),
                            timing.get("memory_search_completed_at"),
                        ),
                        memory_context_found=bool(memory_context),
                    )
                    if memory_context:
                        await send_json(
                            {
                                "type": "memory.context",
                                "request_id": request_id,
                                "turn_id": turn_id,
                                "available": True,
                            }
                        )
                messages = [{"role": "user", "content": user_text}]
                timing["llm_request_started_at"] = perf_counter()
                log_timing("llm.request_started", timing["llm_request_started_at"])
                stream = runtime.llm.start_stream(messages, memory_context=memory_context, session_id=session_id)

                async def next_llm_item() -> tuple[bool, Any]:
                    elapsed = perf_counter() - float(timing["llm_request_started_at"])
                    remaining = float(runtime.config.llm_timeout_seconds) - elapsed
                    if remaining <= 0:
                        raise TimeoutError("LLM request deadline exceeded")
                    try:
                        item = asyncio.create_task(asyncio.to_thread(_next_stream_item, stream))
                        stopped = asyncio.create_task(interrupt_event.wait())
                        try:
                            ready, _ = await asyncio.wait((item, stopped), timeout=remaining,
                                                          return_when=asyncio.FIRST_COMPLETED)
                            if stopped in ready:
                                return True, None
                            if item not in ready:
                                raise asyncio.TimeoutError()
                            return item.result()
                        finally:
                            item.cancel()
                            stopped.cancel()
                            await asyncio.gather(item, stopped, return_exceptions=True)
                    except asyncio.TimeoutError as exc:
                        raise TimeoutError("LLM request deadline exceeded") from exc

                reasoning_text = ""
                while True:
                    done, delta = await next_llm_item()
                    if done:
                        break
                    if interrupt_event.is_set():
                        break
                    visual_payload = _visual_state_payload(getattr(delta, "raw_event", None))
                    if visual_payload is not None:
                        await send_json({**visual_payload, "assistant_request_id": request_id})
                        continue
                    text_delta = str(getattr(delta, "text", "") or "")
                    reasoning_delta = str(getattr(delta, "reasoning_text", "") or "")
                    if reasoning_delta:
                        reasoning_text += reasoning_delta
                    if not text_delta:
                        continue
                    if timing.get("llm_first_text_at") is None:
                        timing["llm_first_text_at"] = perf_counter()
                        log_timing(
                            "llm.first_text_delta",
                            timing["llm_first_text_at"],
                            llm_request_to_first_text_ms=_elapsed_ms(
                                timing.get("llm_request_started_at"),
                                timing.get("llm_first_text_at"),
                            ),
                            text_chars=len(text_delta),
                        )
                    full_text += text_delta
                    append_delta(text_delta)
                    await send_json({"type": "assistant.delta", "request_id": request_id, "turn_id": turn_id, "text": text_delta})
                    for chunk in segmenter.feed(text_delta):
                        queue_phrase(chunk, "boundary")
                    # Keep the read in flight. Cancelling next(stream) on timeout
                    # can lose a delta or start concurrent reads of the same generator.
                    if segmenter.early_clause and phrase_timer is None and segmenter.buffer.strip():
                        phrase_timer = loop.call_later(.18 if segmenter.first else .55, on_phrase_timeout)
                text_finished = True
                if phrase_timer is not None:
                    phrase_timer.cancel()
                    phrase_timer = None
                if not full_text.strip() and reasoning_text.strip() and not interrupt_event.is_set():
                    error_payload = _assistant_error_payload(
                        RuntimeError("LLM produced reasoning tokens but no speakable text."),
                        code="empty_response",
                    )
                    await send_json(
                        {
                            "type": "assistant.error",
                            "request_id": request_id,
                            "turn_id": turn_id,
                            **error_payload,
                        }
                    )
                    finish_input()
                    await tts_task
                    return
                if not full_text.strip() and not interrupt_event.is_set():
                    error_payload = _assistant_error_payload(
                        RuntimeError("The agent turn ended without a speakable response."),
                        code="empty_response",
                    )
                    await send_json(
                        {
                            "type": "assistant.error",
                            "request_id": request_id,
                            "turn_id": turn_id,
                            **error_payload,
                        }
                    )
                    finish_input()
                    await tts_task
                    return
                queue_phrase(segmenter.flush(), "end")
                finish_input()
                # Text rendering can finish independently of synthesis and playout.
                if not interrupt_event.is_set():
                    await send_json({"type": "assistant.text.completed", "request_id": request_id, "turn_id": turn_id})
                await tts_task
                if interrupt_event.is_set():
                    await send_json(
                        {
                            "type": "assistant.completed",
                            "request_id": request_id,
                            "turn_id": turn_id,
                            "interrupted": True,
                            "text": full_text,
                        }
                    )
                    return
                await send_json(
                    {
                        "type": "assistant.completed",
                        "request_id": request_id,
                        "turn_id": turn_id,
                        "interrupted": False,
                        "text": full_text,
                    }
                )
                if runtime.memory.available:
                    async def save_memory_turn() -> None:
                        result = await asyncio.to_thread(
                            runtime.memory.save_turn,
                            user_text,
                            full_text,
                            state.session_id,
                        )
                        with contextlib.suppress(Exception):
                            await send_json(
                                {
                                    "type": "memory.saved",
                                    "request_id": request_id,
                                    "turn_id": turn_id,
                                    "saved": bool(result),
                                }
                            )

                    asyncio.create_task(save_memory_turn())
            except asyncio.CancelledError:
                if interrupt_event.is_set():
                    with contextlib.suppress(BaseException):
                        await send_json(
                            {
                                "type": "assistant.completed",
                                "request_id": request_id,
                                "turn_id": turn_id,
                                "interrupted": True,
                                "text": full_text,
                            }
                        )
                raise
            except Exception as exc:
                if interrupt_event.is_set():
                    logger.info(
                        "Assistant request interrupted during provider shutdown | request_id=%s | turn_id=%s",
                        request_id,
                        turn_id,
                    )
                    with contextlib.suppress(WebSocketDisconnect, RuntimeError):
                        await send_json(
                            {
                                "type": "assistant.completed",
                                "request_id": request_id,
                                "turn_id": turn_id,
                                "interrupted": True,
                                "text": full_text,
                            }
                        )
                    return
                error_payload = _assistant_error_payload(
                    exc,
                    code="timeout" if isinstance(exc, TimeoutError) else None,
                )
                interrupt_event.set()
                if error_payload["code"] == "timeout":
                    # Closing a cancelled worker cannot always close the HTTP
                    # response that is still blocked in its executor thread.
                    # Abort the owning Pi turn as well, otherwise the next
                    # user message can receive a misleading "still running".
                    with contextlib.suppress(Exception):
                        await asyncio.to_thread(runtime.llm.abort_session, session_id)
                logger.warning(
                    "Assistant request failed | request_id=%s | turn_id=%s | code=%s | error=%s",
                    request_id,
                    turn_id,
                    error_payload["code"],
                    str(exc),
                )
                await send_json({"type": "assistant.error", "request_id": request_id, "turn_id": turn_id, **error_payload})
            finally:
                if phrase_timer is not None:
                    phrase_timer.cancel()
                if not tts_task.done():
                    finish_input()
                    tts_task.cancel()
                    with contextlib.suppress(asyncio.CancelledError, Exception):
                        await tts_task
                if first_packet is not None:
                    first_packet.cancel()
                    await asyncio.gather(first_packet, return_exceptions=True)
                    with contextlib.suppress(Exception):
                        await live_stream.aclose()
                if stream is not None:
                    with contextlib.suppress(Exception):
                        runtime.llm.close_stream(stream)
                vad_session.generating = False
                vad_session.interrupt = False
                state.active_request_id = None

        async def run_audio_turn(
            samples: np.ndarray,
            recognition_turn=None,
            pause_id=None,
            vad_timing: VADTurnTiming | None = None,
            tts_options: TTSRequestOptions | None = None,
        ) -> None:
            handed_off_to_llm = False
            turn_id = f"turn-{uuid.uuid4().hex[:8]}"
            user_text = ""
            capture_error: str | None = None
            timing: dict[str, float | None] = {}
            speech_finished_at = None
            if vad_timing is not None:
                speech_finished_at = vad_timing.speech_finished_at_est
                timing["speech_finished_at"] = speech_finished_at
                timing["speech_end_detected_at"] = vad_timing.speech_end_at
                timing["vad_tail_ms"] = vad_timing.vad_tail_ms

            def log_timing(stage: str, event_at: float | None = None, **fields: Any) -> None:
                timing_payload = _log_turn_timing(
                    session_id,
                    turn_id,
                    stage,
                    event_at=event_at,
                    speech_finished_at=speech_finished_at,
                    **fields,
                )
                runtime.timings.record(timing_payload)

            try:
                vad_session.generating = True
                timing["turn_started_at"] = perf_counter()
                log_timing(
                    "turn.started",
                    timing["turn_started_at"],
                    vad_tail_ms=timing.get("vad_tail_ms"),
                    speech_duration_ms=vad_timing.speech_duration_ms if vad_timing is not None else None,
                    buffered_audio_ms=vad_timing.buffered_audio_ms if vad_timing is not None else None,
                    speech_end_to_turn_start_ms=_elapsed_ms(
                        timing.get("speech_end_detected_at"),
                        timing.get("turn_started_at"),
                    ),
                )
                timing["asr_started_at"] = perf_counter()
                log_timing(
                    "asr.started",
                    timing["asr_started_at"],
                    speech_end_to_asr_start_ms=_elapsed_ms(
                        timing.get("speech_end_detected_at"),
                        timing.get("asr_started_at"),
                    ),
                )
                await send_json({"type": "asr.started", "turn_id": turn_id,
                                 "since_user_done_ms": _elapsed_ms(speech_finished_at, perf_counter())})
                if recognition_turn is not None:
                    frames = [samples[i:i + 1024] for i in range(0, samples.size, 1024)]
                    user_text = await recognition_turn.finish(frames, pause_id)
                else:
                    user_text = await asyncio.to_thread(runtime.asr.transcribe, samples)
                timing["asr_completed_at"] = perf_counter()
                log_timing(
                    "asr.completed",
                    timing["asr_completed_at"],
                    asr_ms=_elapsed_ms(
                        timing.get("asr_started_at"),
                        timing.get("asr_completed_at"),
                    ),
                    user_text_chars=len(user_text),
                )
                if interrupt_event.is_set():
                    return
                if not _is_usable_transcript(user_text):
                    if user_text:
                        logger.info("Ignoring low-quality ASR transcript | turn_id=%s chars=%d", turn_id, len(user_text))
                        await send_json({"type": "asr.ignored", "turn_id": turn_id, "reason": "low_quality"})
                    await send_json({"type": "asr.completed", "turn_id": turn_id, "text": ""})
                    await send_json({"type": "user_text", "turn_id": turn_id, "text": ""})
                    return
                await send_json({"type": "asr.completed", "turn_id": turn_id, "text": user_text})
                await send_json({"type": "user_text", "turn_id": turn_id, "text": user_text})
            except Exception as exc:
                capture_error = str(exc)
                vad_session.generating = False
                await send_json({"type": "asr.error", "turn_id": turn_id, **_assistant_error_payload(exc, code="asr")})
            else:
                handed_off_to_llm = True
                await run_text_request(
                    user_text,
                    turn_id=turn_id,
                    tts_options=tts_options,
                    turn_timing=timing,
                )
            finally:
                if turn_capture.enabled:
                    await asyncio.to_thread(
                        turn_capture.capture_user_turn,
                        turn_id,
                        samples,
                        user_text,
                        interrupted=interrupt_event.is_set(),
                        error_message=capture_error,
                    )
                if not handed_off_to_llm:
                    vad_session.generating = False

        def push_audio(audio_bytes: bytes) -> str:
            if echo_canceller is not None:
                audio_bytes = echo_canceller.process(audio_bytes)
                runtime.echo_cancellation_status = echo_canceller.diagnostics()
                if not audio_bytes:
                    return "listening"
            pcm16 = np.frombuffer(audio_bytes, dtype=np.int16)
            if runtime.sleeping:
                if runtime.wake_word is not None:
                    score = runtime.wake_word.detect(pcm16)
                    if score is not None:
                        runtime.wake()
                        vad_session.reset()
                        return "wake_word"
                return "sleeping"
            return vad_session.push_chunk(pcm16.astype(np.float32) / 32768.0)

        await send_json(
            {
                "type": "server.ready",
                "protocol_version": "0.1.0",
                "llm_model": config.llm_model,
                "turn_detector": "pipecat-v3.2" if detector else "silero",
                "session_id": session_id,
                "echo_cancellation": runtime.echo_cancellation_status,
                "supported_client_messages": [
                    "session.start",
                    "capture.mode",
                    "capture.prepare",
                    "text.input",
                    "tts.configure",
                    "logging.configure",
                    "playback.scheduled",
                    "playback.state",
                    "audio.chunk",
                    "interrupt",
                    "context.clear",
                    "ping",
                    "session.stop",
                ],
            }
        )

        receiver_task = asyncio.create_task(receiver())
        try:
            runtime.use_voice(queue, continuous)
            if continuous:
                await runtime.prepare_continuous()
            while True:
                message = await queue.get()

                if isinstance(message, (bytes, bytearray)):
                    if not continuous:
                        continue
                    if active_task is not None and active_task.done():
                        active_task = None
                    was_speaking = vad_session.speaking
                    was_ducked = overlap.duck
                    status = push_audio(bytes(message))
                    # A live microphone is an active client, even during pauses.
                    # Renew in the background before Mem0's five-minute idle timeout.
                    if (status != "sleeping" and isinstance(runtime.asr, StreamingRecognizer)
                            and not session_id.startswith("jarvis-sync-")
                            and perf_counter()-memory_touch > 180
                            and (warm_task is None or warm_task.done())):
                        memory_touch = perf_counter()
                        warm_task = asyncio.create_task(touch_memory())
                    if was_ducked != overlap.duck:
                        await send_json({"type": "playback.duck", "active": overlap.duck})
                    if status in ("sleeping", "wake_word") and recognition:
                        recognition.discard()
                        recognition = None
                    if detector:
                        status = detector.poll(vad_session, status)
                    if status == "wake_word":
                        interrupt_event.set()
                        await send_json({"type": "assistant.awake", "session_id": session_id})
                        continue
                    if status == "sleeping":
                        continue
                    if was_speaking != vad_session.speaking:
                        await notify_vad()
                    if status == "interrupt":
                        if not interrupt_event.is_set():
                            interrupt_detected_at = perf_counter()
                            interrupted_request_id = state.active_request_id
                            interrupt_event.set()
                            asyncio.create_task(abort_active_agent_turn(interrupted_request_id))
                            interrupt_ack_at = perf_counter()
                            runtime.timings.record(_log_turn_timing(
                                session_id,
                                interrupted_request_id,
                                "interrupt.ack",
                                event_at=interrupt_ack_at,
                                interrupt_ack_ms=_elapsed_ms(interrupt_detected_at, interrupt_ack_at),
                                interrupt_source="vad",
                            ))
                            await send_json(
                                {
                                    "type": "interrupt.ack",
                                    "session_id": session_id,
                                    "request_id": f"interrupt-{uuid.uuid4().hex[:8]}",
                                    "interrupted_request_id": state.active_request_id,
                                    "accepted": bool(active_task and not active_task.done()),
                                    "reason": "vad_speech_interrupt",
                                }
                            )
                    if isinstance(runtime.asr, StreamingRecognizer) and vad_session.speaking:
                        if recognition is None:
                            recognition = PendingTranscript(runtime.asr)
                            partial = ""
                        try:
                            pause = vad_session.pause_id if vad_session.silence_samples else None
                            result = recognition.advance(vad_session.buffer, pause)
                        except Exception as exc:
                            recognition = None
                            vad_session.reset()
                            await send_json({"type": "asr.error", **_assistant_error_payload(exc, code="asr")})
                            continue
                        if result and result != partial:
                            partial = result
                            await send_json({"type": "asr.partial", "text": partial})
                    if status != "speech_end":
                        continue
                    completed_recognition, recognition = recognition, None
                    if isinstance(runtime.asr, StreamingRecognizer) and completed_recognition is None:
                        completed_recognition = PendingTranscript(runtime.asr)
                    if active_task is not None and not active_task.done():
                        if interrupt_event.is_set():
                            try:
                                await asyncio.wait_for(active_task, timeout=5.0)
                            except asyncio.TimeoutError:
                                active_task.cancel()
                                with contextlib.suppress(asyncio.CancelledError, Exception):
                                    await active_task
                            finally:
                                active_task = None
                        else:
                            vad_session.get_audio()
                            vad_session.consume_completed_timing()
                            await send_json({"type": "error", "message": "assistant request is still running"})
                            continue
                    samples = vad_session.get_audio()
                    vad_timing = vad_session.consume_completed_timing()
                    if samples.size == 0:
                        continue
                    interrupt_event.clear()
                    vad_session.interrupt = False
                    active_task = asyncio.create_task(
                        run_audio_turn(samples, recognition_turn=completed_recognition, pause_id=vad_session.pause_id, vad_timing=vad_timing, tts_options=session_tts_options)
                    )
                    active_task = track_active_task(active_task)
                    continue

                if not isinstance(message, dict):
                    await send_json({"type": "error", "message": "received unsupported queue payload"})
                    continue

                message_type = str(message.get("type") or "").strip()

                if message_type == "capture.mode":
                    mode = message.get("mode")
                    if mode not in ("continuous", "hold") or continuous == (mode == "continuous"):
                        continue
                    continuous = mode == "continuous"
                    runtime.use_voice(queue, continuous)
                    if continuous:
                        ensure_judge()
                        await runtime.prepare_continuous()
                        if smart:
                            detector = await PauseDetector.create()
                    else:
                        if recognition:
                            recognition.discard()
                            recognition = None
                        partial = ""
                        generating = vad_session.generating
                        vad_session.reset()
                        vad_session.generating = generating
                        if overlap.judge:
                            if runtime.judge_owner is overlap:
                                runtime.judge_owner = None
                            await overlap.judge.close()
                            overlap.judge = None
                        if detector:
                            await detector.close()
                            detector = None
                    continue

                if message_type == "capture.prepare":
                    if not continuous:
                        runtime.use_voice(None, False)
                        runtime.prepare_voice()
                        engine = preferences()[0]
                        if isinstance(runtime.tts, LocalSpeech) and engine in LOCAL_ENGINES:
                            local_voice.prime(engine)
                        if message.get("long") is True:
                            runtime.prefetch_online()
                    continue

                if message_type == "audio.hold":
                    try:
                        encoded = message.get("pcm", "")
                        if not isinstance(encoded, str) or len(encoded) > 860000:
                            raise ValueError()
                        raw = base64.b64decode(encoded, validate=True)
                        if len(raw) % 2 or not 6400 <= len(raw) <= 640000:
                            raise ValueError()
                    except (ValueError, TypeError):
                        await send_json({"type":"error","message":"按住说话需在 0.2 到 20 秒内"})
                        continue
                    if active_task and not active_task.done():
                        await send_json({"type":"error","message":"请等待上一轮停止"})
                        continue
                    samples = _decode_pcm16(raw)
                    if not np.any(np.abs(samples) > 0.004):
                        await send_json({"type":"asr.ignored"})
                        continue
                    interrupt_event.clear()
                    vad_session.interrupt = False
                    await runtime.resume_voice("asr")
                    pending = PendingTranscript(runtime.asr) if isinstance(runtime.asr, StreamingRecognizer) else None
                    active_task = track_active_task(asyncio.create_task(
                        run_audio_turn(samples, recognition_turn=pending, tts_options=session_tts_options)))
                    continue

                if message_type == "socket.closed":
                    break

                if message_type == "playback.state":
                    if message.get("active") is True:
                        ensure_judge()
                    overlap.playback(message.get("active") is True)
                    continue

                if message_type == "playback.scheduled":
                    delay = message.get("estimated_playback_ms")
                    if isinstance(delay, (float, int)) and 0 <= delay < 300_000:
                        runtime.timings.record({"stage": message_type, "session_id": session_id,
                                                "estimated_playback_ms": round(delay, 1)})
                    continue

                if message_type == "assistant.speak":
                    speak_text = _clean_text(message.get("text"))
                    if not speak_text:
                        await send_json({"type": "assistant.speak.error", "message": "text must be a non-empty string"})
                        continue
                    if active_task is not None and not active_task.done():
                        pending_proactive.append(
                            {
                                "text": speak_text,
                                "source": str(message.get("source") or "external")[:64],
                                "task_id": str(message.get("task_id") or f"speak-{uuid.uuid4().hex[:8]}"),
                            }
                        )
                        await send_json(
                            {
                                "type": "assistant.speak.queued",
                                "task_id": pending_proactive[-1]["task_id"],
                                "source": pending_proactive[-1]["source"],
                                "queue_depth": len(pending_proactive),
                                "reason": "active_turn",
                            }
                        )
                        continue
                    pending_proactive.append(
                        {
                            "text": speak_text,
                            "source": str(message.get("source") or "external")[:64],
                            "task_id": str(message.get("task_id") or f"speak-{uuid.uuid4().hex[:8]}"),
                        }
                    )
                    start_next_proactive_if_idle()
                    continue

                if message_type == "assistant.proactive.drain":
                    start_next_proactive_if_idle()
                    continue

                if message_type == "ping":
                    await send_json({"type": "pong", "session_id": session_id})
                    continue

                if message_type == "session.start":
                    if message.get("playback_feedback") is True:
                        ensure_judge()
                    requested = str(message.get("session_id") or "").strip()
                    if requested:
                        runtime.realtime_connections.pop(session_id, None)
                        session_id = requested
                        state.session_id = requested
                        turn_capture.set_session_id(requested)
                        runtime.realtime_connections[session_id] = queue
                    if isinstance(runtime.asr, StreamingRecognizer) and (warm_task is None or warm_task.done()):
                        memory_touch = perf_counter()
                        warm_task = asyncio.create_task(warm_session(session_id))
                    session_tts_options = _build_tts_options(message, session_tts_options)
                    turn_capture.set_enabled(_bool_flag(message.get("logging_enabled"), config.debug_turns))
                    await send_json({"type": "session.ready", "session_id": session_id, "state": "ready"})
                    await send_json(
                        {
                            "type": "assistant.sleep_state",
                            "session_id": session_id,
                            "sleeping": runtime.sleeping,
                            "wake_word_phrase": config.wake_word_phrase if runtime.wake_word is not None else None,
                        }
                    )
                    await send_json(
                        {
                            "type": "logging.configured",
                            "session_id": session_id,
                            "enabled": turn_capture.enabled,
                            "capture_dir": config.debug_output_dir,
                        }
                    )
                    continue

                if message_type == "tts.configure":
                    session_tts_options = _build_tts_options(message, session_tts_options)
                    await send_json(
                        {
                            "type": "tts.configured",
                            "session_id": session_id,
                            "model_version": session_tts_options.model_version,
                            "lora_selection": session_tts_options.lora_selection,
                            "reference_enabled": bool(session_tts_options.prompt_audio_path and session_tts_options.prompt_text),
                            "reference_wav_enabled": bool(session_tts_options.reference_wav_path),
                            "reference_ignored": bool(session_tts_options.prompt_audio_path and not session_tts_options.prompt_text),
                            "cfg_value": session_tts_options.cfg_value,
                            "inference_timesteps": session_tts_options.inference_timesteps,
                            "seed": session_tts_options.seed,
                        }
                    )
                    continue

                if message_type == "logging.configure":
                    turn_capture.set_enabled(_bool_flag(message.get("enabled"), False))
                    await send_json(
                        {
                            "type": "logging.configured",
                            "session_id": session_id,
                            "enabled": turn_capture.enabled,
                            "capture_dir": config.debug_output_dir,
                        }
                    )
                    continue

                if message_type == "session.stop":
                    interrupted_request_id = state.active_request_id
                    interrupt_event.set()
                    await abort_active_agent_turn(interrupted_request_id)
                    if active_task is not None:
                        with contextlib.suppress(asyncio.CancelledError, Exception):
                            await active_task
                    with contextlib.suppress(WebSocketDisconnect, RuntimeError):
                        await send_json({"type": "session.closed", "session_id": session_id})
                    break

                if message_type == "interrupt":
                    overlap.discard()
                    interrupt_detected_at = perf_counter()
                    interrupted_request_id = state.active_request_id
                    interrupt_event.set()
                    vad_session.interrupt = True
                    asyncio.create_task(abort_active_agent_turn(interrupted_request_id))
                    interrupt_ack_at = perf_counter()
                    runtime.timings.record(_log_turn_timing(
                        session_id,
                        interrupted_request_id,
                        "interrupt.ack",
                        event_at=interrupt_ack_at,
                        interrupt_ack_ms=_elapsed_ms(interrupt_detected_at, interrupt_ack_at),
                        interrupt_source="client",
                    ))
                    await send_json(
                        {
                            "type": "interrupt.ack",
                            "session_id": session_id,
                            "request_id": message.get("request_id"),
                            "interrupted_request_id": state.active_request_id,
                            "accepted": bool(state.active_request_id),
                        }
                    )
                    continue

                if message_type == "context.clear":
                    # Interrupt any in-flight turn (LLM/TTS), wait for it to wind
                    # down, then wipe the short-term conversation context so the
                    # next turn starts fresh. Long-term memory is left untouched.
                    interrupted_request_id = state.active_request_id
                    interrupt_event.set()
                    vad_session.interrupt = True
                    await abort_active_agent_turn(interrupted_request_id)
                    if active_task is not None:
                        with contextlib.suppress(asyncio.CancelledError, Exception):
                            await active_task
                        active_task = None
                    await asyncio.to_thread(runtime.llm.clear_session, state.session_id)
                    state.active_request_id = None
                    vad_session.reset()
                    if recognition:
                        recognition.discard()
                        recognition = None
                    interrupt_event.clear()
                    await send_json(
                        {
                            "type": "context.cleared",
                            "session_id": session_id,
                            "request_id": message.get("request_id"),
                        }
                    )
                    continue

                if message_type == "audio.chunk":
                    await send_json({"type": "error", "message": "send raw websocket binary frames for audio, not JSON audio.chunk"})
                    continue

                if message_type == "text.input":
                    text = str(message.get("text") or "").strip()
                    if not text:
                        await send_json({"type": "error", "message": "text.input requires a non-empty text field"})
                        continue
                    if active_task is not None and not active_task.done() and interrupt_event.is_set():
                        await asyncio.wait((active_task,), timeout=1.0)
                    if active_task is not None and not active_task.done():
                        await send_json({"type": "error", "request_id": message.get("request_id"),
                                         "message": "assistant request is still running"})
                        continue
                    request_options = _build_tts_options(message, session_tts_options)
                    requested_request_id = str(message.get("request_id") or "").strip()[:128] or None
                    active_task = track_active_task(
                        asyncio.create_task(
                            run_text_request(
                                text,
                                request_id=requested_request_id,
                                tts_options=request_options,
                            )
                        )
                    )
                    continue

                await send_json({"type": "error", "message": f"unsupported message type: {message_type}"})
                continue
        finally:
            runtime.use_voice(queue, False)
            if runtime.realtime_connections.get(session_id) is queue:
                runtime.realtime_connections.pop(session_id, None)
            interrupt_event.set()
            if active_task is not None:
                active_task.cancel()
                with contextlib.suppress(asyncio.CancelledError, Exception):
                    await active_task
            if warm_task:
                warm_task.cancel()
                await asyncio.gather(warm_task, return_exceptions=True)
            if recognition:
                recognition.discard()
            if overlap.judge:
                if runtime.judge_owner is overlap:
                    runtime.judge_owner = None
                await overlap.judge.close()
            if detector:
                await detector.close()
            receiver_task.cancel()
            with contextlib.suppress(asyncio.CancelledError, Exception):
                await receiver_task
            if echo_canceller is not None:
                echo_canceller.close()
                runtime.echo_cancellation_status = echo_canceller.diagnostics()

    return app


def parse_args() -> RealtimeAppConfig:
    parser = argparse.ArgumentParser(description="MiniMind realtime backend scaffold")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", default=8011, type=int)
    parser.add_argument("--llm-base-url", default="http://127.0.0.1:8080")
    parser.add_argument("--llm-model", default=None)
    parser.add_argument(
        "--llm-timeout-seconds",
        default=float(os.getenv("MINIMIND_LLM_TIMEOUT_SECONDS", "75")),
        type=float,
    )
    # API key is read from MINIMIND_LLM_API_KEY (env) rather than a CLI flag so
    # the secret does not leak into process listings or service launch logs.
    parser.add_argument("--asr-mode", choices=("local", "cloud"), default=os.getenv("MINIMIND_ASR_MODE", "local"))
    parser.add_argument("--asr-model-path", default=str(REPO_ROOT / "model" / "SenseVoiceSmall"))
    parser.add_argument("--asr-device", default="cuda")
    parser.add_argument("--mimo-api-base", default=os.getenv("MIMO_API_BASE", "https://api.xiaomimimo.com/v1"))
    parser.add_argument("--vad-path", default=str(REPO_ROOT / "model" / "vad" / "silero_vad.onnx"))
    parser.add_argument(
        "--vad-threshold",
        default=float(os.getenv("MINIMIND_VAD_THRESHOLD", "0.5")),
        type=float,
    )
    parser.add_argument(
        "--vad-min-speech-ms",
        default=int(os.getenv("MINIMIND_VAD_MIN_SPEECH_MS", "128")),
        type=int,
    )
    parser.add_argument(
        "--vad-min-silence-ms",
        default=int(os.getenv("MINIMIND_VAD_MIN_SILENCE_MS", "800")),
        type=int,
    )
    echo_cancellation_group = parser.add_mutually_exclusive_group()
    echo_cancellation_group.add_argument("--enable-echo-cancellation", action="store_true")
    echo_cancellation_group.add_argument("--disable-echo-cancellation", action="store_true")
    parser.add_argument(
        "--echo-cancellation-stream-delay-ms",
        default=int(os.getenv("MINIMIND_ECHO_CANCELLATION_STREAM_DELAY_MS", "50")),
        type=int,
    )
    parser.add_argument(
        "--timing-log-path",
        default=os.getenv(
            "MINIMIND_TIMING_LOG_PATH",
            str(Path(__file__).resolve().parents[2] / "jarvis" / "runtime" / "diagnostics" / "turn-timings.jsonl"),
        ),
    )
    wake_word_group = parser.add_mutually_exclusive_group()
    wake_word_group.add_argument("--enable-wake-word", action="store_true")
    wake_word_group.add_argument("--disable-wake-word", action="store_true")
    parser.add_argument(
        "--wake-word-model-dir",
        default=os.getenv(
            "MINIMIND_WAKE_WORD_MODEL_DIR",
            str(
                Path(__file__).resolve().parents[2]
                / "jarvis"
                / "runtime"
                / "wakeword"
                / "sherpa-onnx-kws-zipformer-wenetspeech-3.3M-2024-01-01-mobile"
            ),
        ),
    )
    parser.add_argument(
        "--wake-word-keyword",
        default=os.getenv("MINIMIND_WAKE_WORD_KEYWORD", "x iǎo ài t óng x ué :2.0 #0.5 @小爱同学"),
    )
    parser.add_argument(
        "--wake-word-phrase",
        default=os.getenv("MINIMIND_WAKE_WORD_PHRASE", "小爱同学"),
    )
    tts_group = parser.add_mutually_exclusive_group()
    tts_group.add_argument("--enable-tts", action="store_true")
    tts_group.add_argument("--disable-tts", action="store_true")
    parser.add_argument("--tts-mode", choices=("local", "cloud"), default=os.getenv("MINIMIND_TTS_MODE", "local"))
    parser.add_argument("--tts-model-path", default=None)
    parser.add_argument("--tts-lora-root", default=None)
    parser.add_argument("--debug-turns", action="store_true")
    parser.add_argument("--debug-output-dir", default=None)
    memory_group = parser.add_mutually_exclusive_group()
    memory_group.add_argument("--enable-memory", action="store_true")
    memory_group.add_argument("--disable-memory", action="store_true")
    args = parser.parse_args()
    memory_enabled = _bool_flag(os.getenv("MINIMIND_MEMORY_ENABLED"), False)
    if args.enable_memory:
        memory_enabled = True
    if args.disable_memory:
        memory_enabled = False
    wake_word_enabled = _bool_flag(os.getenv("MINIMIND_WAKE_WORD_ENABLED"), True)
    if args.enable_wake_word:
        wake_word_enabled = True
    if args.disable_wake_word:
        wake_word_enabled = False
    echo_cancellation_enabled = _bool_flag(os.getenv("MINIMIND_ECHO_CANCELLATION_ENABLED"), False)
    if args.enable_echo_cancellation:
        echo_cancellation_enabled = True
    if args.disable_echo_cancellation:
        echo_cancellation_enabled = False
    return RealtimeAppConfig(
        host=args.host,
        port=args.port,
        llm_base_url=args.llm_base_url,
        llm_model=args.llm_model,
        llm_api_key=(os.getenv("MINIMIND_LLM_API_KEY") or "").strip() or None,
        llm_timeout_seconds=max(10.0, args.llm_timeout_seconds),
        asr_mode=args.asr_mode,
        asr_model_path=args.asr_model_path,
        asr_device=args.asr_device,
        mimo_api_base=args.mimo_api_base,
        vad_path=args.vad_path,
        vad_threshold=args.vad_threshold,
        vad_min_speech_ms=args.vad_min_speech_ms,
        vad_min_silence_ms=args.vad_min_silence_ms,
        echo_cancellation_enabled=echo_cancellation_enabled,
        echo_cancellation_stream_delay_ms=args.echo_cancellation_stream_delay_ms,
        timing_log_path=args.timing_log_path,
        wake_word_enabled=wake_word_enabled,
        wake_word_model_dir=args.wake_word_model_dir,
        wake_word_keyword=args.wake_word_keyword,
        wake_word_phrase=args.wake_word_phrase,
        tts_enabled=bool(args.enable_tts and not args.disable_tts),
        tts_mode=args.tts_mode,
        tts_model_path=args.tts_model_path,
        tts_lora_root=args.tts_lora_root,
        debug_turns=bool(args.debug_turns),
        debug_output_dir=args.debug_output_dir,
        memory_enabled=memory_enabled,
    )


def main() -> None:
    try:
        import uvicorn
    except ImportError as exc:
        raise RuntimeError("uvicorn is required to run realtime/app.py") from exc

    config = parse_args()
    app = create_app(config)
    uvicorn.run(app, host=config.host, port=config.port)
