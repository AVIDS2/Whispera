from __future__ import annotations

import base64
import json
import re
import unicodedata
from dataclasses import dataclass
from time import perf_counter
from typing import Iterator

import numpy as np
import requests

from .tts_types import TTSRequestOptions


_STORAGE_UNIT_PATTERN = re.compile(
    r"(?<![A-Za-z0-9_.])(?P<number>\d+(?:\.\d+)?)\s*(?P<unit>TB|GB|MB|KB|B)\b",
    re.IGNORECASE,
)
_STORAGE_UNIT_NAMES = {
    "TB": "太字节",
    "GB": "吉字节",
    "MB": "兆字节",
    "KB": "千字节",
    "B": "字节",
}
_CHINESE_DIGITS = "零一二三四五六七八九"
_SMALL_UNITS = ("", "十", "百", "千")
_BIG_UNITS = ("", "万", "亿", "兆")
_FENCED_CODE_PATTERN = re.compile(r"```[\s\S]*?```", re.MULTILINE)
_MARKDOWN_LINK_PATTERN = re.compile(r"\[([^\]]+)\]\([^)]*\)")
_URL_PATTERN = re.compile(r"(?<![\w@])(?:https?://|www\.)\S+", re.IGNORECASE)
_INLINE_CODE_PATTERN = re.compile(r"`([^`]+)`")
_MARKDOWN_LINE_PREFIX_PATTERN = re.compile(r"(?m)^\s{0,3}(?:#{1,6}|>)\s*")
_MARKDOWN_EMPHASIS_PATTERN = re.compile(r"(\*\*|__|~~|(?<!\w)[*_])")
_EMOTICON_PATTERN = re.compile(r"(?<!\w)(?::|;|=|8)(?:[-^']?)[)(/\\DPp](?!\w)")
_PRESET_VOICES = (
    ("冰糖", "冰糖（中文女声，活泼）", "中文女声", False),
    ("茉莉", "茉莉（中文女声，知性）", "中文女声", True),
    ("苏打", "苏打（中文男声，阳光）", "中文男声", False),
    ("白桦", "白桦（中文男声，成熟）", "中文男声", False),
    ("Mia", "Mia（英文女声，活泼）", "English female", False),
    ("Chloe", "Chloe（英文女声，甜美）", "English female", False),
    ("Milo", "Milo（英文男声，阳光）", "English male", False),
    ("Dean", "Dean（英文男声，沉稳）", "English male", False),
)


def _speak_integer(value: str) -> str:
    number = int(value)
    if number == 0:
        return "零"

    groups: list[int] = []
    while number:
        groups.append(number % 10_000)
        number //= 10_000

    def speak_group(group: int) -> str:
        result = ""
        pending_zero = False
        for position in range(3, -1, -1):
            digit = (group // (10**position)) % 10
            if digit:
                if pending_zero and result:
                    result += "零"
                result += _CHINESE_DIGITS[digit] + _SMALL_UNITS[position]
                pending_zero = False
            elif result:
                pending_zero = True
        return result

    result = ""
    pending_zero = False
    for index in range(len(groups) - 1, -1, -1):
        group = groups[index]
        if group == 0:
            if result:
                pending_zero = True
            continue
        if result and (pending_zero or group < 1000):
            result += "零"
        result += speak_group(group) + _BIG_UNITS[index]
        pending_zero = False
    return result.removeprefix("一十")


def _speak_number(value: str) -> str:
    whole, dot, fraction = value.partition(".")
    spoken = _speak_integer(whole)
    if dot:
        spoken += "点" + "".join(_CHINESE_DIGITS[int(digit)] for digit in fraction)
    return spoken


def _normalize_for_speech(text: str) -> str:
    """Create a speech-only copy without mutating the displayed assistant text."""

    normalized = _FENCED_CODE_PATTERN.sub(" ", str(text or ""))
    normalized = _MARKDOWN_LINK_PATTERN.sub(r"\1", normalized)
    normalized = _URL_PATTERN.sub(" ", normalized)
    normalized = _INLINE_CODE_PATTERN.sub(r"\1", normalized)
    normalized = _MARKDOWN_LINE_PREFIX_PATTERN.sub("", normalized)
    normalized = _MARKDOWN_EMPHASIS_PATTERN.sub("", normalized)
    normalized = _EMOTICON_PATTERN.sub(" ", normalized)

    # Unicode has no single portable emoji property in the Python stdlib. These
    # ranges cover pictographs, flags, dingbats, selectors, joiners, and skin tones.
    speech_chars: list[str] = []
    for char in normalized:
        codepoint = ord(char)
        category = unicodedata.category(char)
        is_emoji = (
            0x1F000 <= codepoint <= 0x1FAFF
            or 0x2600 <= codepoint <= 0x27BF
            or 0x2300 <= codepoint <= 0x23FF
            or 0x2B00 <= codepoint <= 0x2BFF
            or 0xFE0E <= codepoint <= 0xFE0F
            or 0x1F3FB <= codepoint <= 0x1F3FF
            or codepoint == 0x200D
        )
        if is_emoji or category in {"So", "Sk"}:
            speech_chars.append(" ")
        elif category.startswith("C") and char not in {"\n", "\r", "\t"}:
            speech_chars.append(" ")
        else:
            speech_chars.append(char)

    normalized = "".join(speech_chars)

    def replace_storage(match: re.Match[str]) -> str:
        return _speak_number(match.group("number")) + _STORAGE_UNIT_NAMES[match.group("unit").upper()]

    normalized = _STORAGE_UNIT_PATTERN.sub(replace_storage, normalized)
    normalized = re.sub(r"\s+", " ", normalized).strip()
    return re.sub(r"\s+([,，。！？!?；;：:])", r"\1", normalized)


@dataclass
class MimoTtsRuntimeConfig:
    api_key: str
    base_url: str = "https://api.xiaomimimo.com/v1"
    model: str = "mimo-v2.5-tts"
    voice: str = "茉莉"
    style_instruction: str = (
        "请自然、清晰地朗读下一条助手文本。中文使用普通话；英文单词和常见技术名词使用自然英语发音，"
        "不要逐个拼读字母；中英文混合时保持语流自然。不要朗读 emoji、Markdown 标记、链接地址、代码块或控制符。"
        "不要朗读这条指令。"
    )
    sample_rate_hz: int = 24000
    timeout: float = 60.0


class MimoTtsService:
    """Streams MiMo's PCM TTS chunks into Whispera's existing audio scheduler."""

    def __init__(self, config: MimoTtsRuntimeConfig):
        if not config.api_key:
            raise ValueError("XIAOMI_API_KEY is required when --tts-mode cloud")
        self.config = config
        self._warmup_result: dict[str, float | bool] | None = None
        # All synthesis runs on one dedicated TTS executor thread, so a session
        # safely retains its HTTPS connection across spoken clauses.
        self._http = requests.Session()

    @property
    def is_warmed(self) -> bool:
        return self._warmup_result is not None

    def sample_rate(self, _options: TTSRequestOptions | None = None) -> int:
        return self.config.sample_rate_hz

    def list_lora_checkpoints(self) -> list[dict[str, str]]:
        return [
            {
                "path": voice_id,
                "label": label,
                "base_model": category,
                "default": is_default,
            }
            for voice_id, label, category, is_default in _PRESET_VOICES
        ]

    def warmup(self, _options: TTSRequestOptions | None = None, force: bool = False) -> dict[str, float | bool]:
        if self._warmup_result is not None and not force:
            return {**self._warmup_result, "cached": True}
        started_at = perf_counter()
        self._warmup_result = {
            "cached": False,
            "tts_model_load_ms": 0.0,
            "tts_inference_ms": 0.0,
            "total_ms": round((perf_counter() - started_at) * 1000.0, 2),
        }
        return self._warmup_result

    def stream_tts(self, text: str, options: TTSRequestOptions | None = None) -> Iterator[np.ndarray]:
        content = str(text or "").strip()
        if not content:
            return
        spoken_content = _normalize_for_speech(content)
        if not spoken_content:
            return
        voice = self.config.voice
        if options and options.lora_selection:
            voice = options.lora_selection
        payload = {
            "model": self.config.model,
            "stream": True,
            "audio": {"format": "pcm", "voice": voice},
            # MiMo TTS accepts a user instruction followed by the assistant text.
            # Preserve ordinary English while making storage values unambiguous to the TTS model.
            "messages": [
                {"role": "user", "content": self.config.style_instruction},
                {"role": "assistant", "content": spoken_content},
            ],
        }
        try:
            response = self._http.post(
                f"{self.config.base_url.rstrip('/')}/chat/completions",
                json=payload,
                headers={
                    "Authorization": f"Bearer {self.config.api_key}",
                    "Accept": "text/event-stream",
                },
                stream=True,
                timeout=(5.0, self.config.timeout),
            )
            response.raise_for_status()
        except requests.RequestException as exc:
            detail = exc.response.text if getattr(exc, "response", None) is not None else str(exc)
            raise RuntimeError(f"MiMo TTS request failed: {detail}") from exc

        with response:
            for raw_line in response.iter_lines(decode_unicode=True):
                line = str(raw_line or "").strip()
                if not line.startswith("data:"):
                    continue
                raw_data = line[5:].strip()
                if not raw_data or raw_data == "[DONE]":
                    continue
                event = json.loads(raw_data)
                choices = event.get("choices") or []
                if not choices:
                    continue
                audio = (choices[0].get("delta") or {}).get("audio") or {}
                encoded = audio.get("data")
                if not encoded:
                    continue
                pcm = np.frombuffer(base64.b64decode(encoded), dtype=np.int16).astype(np.float32) / 32768.0
                if pcm.size:
                    yield pcm
