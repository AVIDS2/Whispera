from __future__ import annotations

import base64
import io
import json
import urllib.error
import urllib.request
import wave
from dataclasses import dataclass
from time import perf_counter
from typing import Any

import numpy as np


DEFAULT_TRANSCRIPTION_INSTRUCTION = (
    "请忠实转写音频中实际听到的人声，优先保证短句、口语、省略、重复和语气词的准确性。"
    "支持中文、英文、日文及其混合，按实际发音输出原词。"
    "不要根据此前对话推测用户意图，不要改写、补全、总结、翻译或输出语言标签。"
    "对听不清的部分宁可省略，不要把背景声、扬声器回放或音乐猜成人声。"
)

@dataclass
class MimoAsrRuntimeConfig:
    api_key: str
    base_url: str = "https://api.xiaomimimo.com/v1"
    model: str = "mimo-v2.5-asr"
    transcription_instruction: str = DEFAULT_TRANSCRIPTION_INSTRUCTION
    sample_rate: int = 16000
    timeout: float = 60.0


class MimoAsrService:
    """Cloud ASR adapter. VAD and turn boundaries remain local in Whispera."""

    def __init__(self, config: MimoAsrRuntimeConfig):
        if not config.api_key:
            raise ValueError("XIAOMI_API_KEY is required when --asr-mode cloud")
        self.config = config
        self._warmup_result: dict[str, float | bool] | None = None

    @property
    def is_warmed(self) -> bool:
        return self._warmup_result is not None

    @staticmethod
    def _to_wav(samples: np.ndarray, sample_rate: int) -> bytes:
        normalized = np.clip(np.asarray(samples, dtype=np.float32).reshape(-1), -1.0, 1.0)
        pcm16 = (normalized * 32767.0).astype(np.int16).tobytes()
        buffer = io.BytesIO()
        with wave.open(buffer, "wb") as wav:
            wav.setnchannels(1)
            wav.setsampwidth(2)
            wav.setframerate(sample_rate)
            wav.writeframes(pcm16)
        return buffer.getvalue()

    @staticmethod
    def _content(payload: dict[str, Any]) -> str:
        choices = payload.get("choices") or []
        if not choices:
            return ""
        message = choices[0].get("message") or {}
        content = message.get("content") or ""
        if isinstance(content, list):
            return "".join(str(item.get("text") or "") for item in content if isinstance(item, dict)).strip()
        return str(content).strip()

    def transcribe(self, samples: np.ndarray) -> str:
        wav = self._to_wav(samples, self.config.sample_rate)
        payload = {
            "model": self.config.model,
            "messages": [
                {"role": "system", "content": self.config.transcription_instruction},
                {
                    "role": "user",
                    "content": [
                        {
                            "type": "input_audio",
                            "input_audio": {
                                "data": f"data:audio/wav;base64,{base64.b64encode(wav).decode('ascii')}",
                            },
                        }
                    ],
                }
            ],
            "asr_options": {"language": "auto"},
        }
        request = urllib.request.Request(
            f"{self.config.base_url.rstrip('/')}/chat/completions",
            data=json.dumps(payload).encode("utf-8"),
            headers={
                "Authorization": f"Bearer {self.config.api_key}",
                "Content-Type": "application/json",
            },
            method="POST",
        )
        try:
            with urllib.request.urlopen(request, timeout=self.config.timeout) as response:
                result = json.loads(response.read().decode("utf-8"))
        except urllib.error.HTTPError as exc:
            detail = exc.read().decode("utf-8", errors="replace")
            raise RuntimeError(f"MiMo ASR request failed: {exc.code} {detail}") from exc
        except urllib.error.URLError as exc:
            raise RuntimeError(f"MiMo ASR connection failed: {exc.reason}") from exc
        return self._content(result)

    def warmup(self, force: bool = False) -> dict[str, float | bool]:
        if self._warmup_result is not None and not force:
            return {**self._warmup_result, "cached": True}
        started_at = perf_counter()
        self._warmup_result = {
            "cached": False,
            "asr_model_load_ms": 0.0,
            "asr_inference_ms": 0.0,
            "total_ms": round((perf_counter() - started_at) * 1000.0, 2),
        }
        return self._warmup_result
