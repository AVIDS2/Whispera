from __future__ import annotations

from pathlib import Path
from time import monotonic

import numpy as np


class WakeWordDetector:
    """Streaming Chinese KWS used only while the assistant is sleeping."""

    def __init__(
        self,
        model_dir: str | Path,
        keyword: str = "x iǎo ài t óng x ué :2.0 #0.5 @小爱同学",
        cooldown_seconds: float = 2.0,
        num_threads: int = 1,
    ):
        import sherpa_onnx

        directory = Path(model_dir)
        files = {
            "tokens": directory / "tokens.txt",
            "encoder": directory / "encoder-epoch-12-avg-2-chunk-16-left-64.int8.onnx",
            "decoder": directory / "decoder-epoch-12-avg-2-chunk-16-left-64.onnx",
            "joiner": directory / "joiner-epoch-12-avg-2-chunk-16-left-64.int8.onnx",
            "keywords_file": directory / "keywords.txt",
        }
        missing = [path.name for path in files.values() if not path.is_file()]
        if missing:
            raise FileNotFoundError(f"wake-word model files are missing: {', '.join(missing)}")

        self._spotter = sherpa_onnx.KeywordSpotter(
            **{name: str(path) for name, path in files.items()},
            num_threads=num_threads,
            sample_rate=16_000,
            provider="cpu",
        )
        self._keyword = keyword
        self._cooldown_seconds = float(cooldown_seconds)
        self._last_detection_at = float("-inf")
        self._stream = self._spotter.create_stream(self._keyword)

    def reset(self) -> None:
        self._stream = self._spotter.create_stream(self._keyword)

    def detect(self, pcm16: np.ndarray) -> str | None:
        samples = np.asarray(pcm16, dtype=np.int16).reshape(-1)
        if samples.size == 0:
            return None

        self._stream.accept_waveform(16_000, samples.astype(np.float32) / 32768.0)
        while self._spotter.is_ready(self._stream):
            self._spotter.decode_stream(self._stream)
            result = self._spotter.get_result(self._stream)
            if not result:
                continue
            self._spotter.reset_stream(self._stream)
            if monotonic() - self._last_detection_at < self._cooldown_seconds:
                return None
            self._last_detection_at = monotonic()
            return result
        return None
