from __future__ import annotations

from pathlib import Path
from time import monotonic

import numpy as np


class WakeWordDetector:
    """Small local detector used only while Jarvis is sleeping."""

    def __init__(
        self,
        model_dir: str | Path,
        model_file: str = "hey_jarvis_v0.1.onnx",
        model_key: str = "hey_jarvis_v0.1",
        threshold: float = 0.65,
        cooldown_seconds: float = 2.0,
    ):
        from openwakeword.model import Model

        directory = Path(model_dir)
        wakeword_model = directory / model_file
        melspec_model = directory / "melspectrogram.onnx"
        embedding_model = directory / "embedding_model.onnx"
        missing = [path.name for path in (wakeword_model, melspec_model, embedding_model) if not path.is_file()]
        if missing:
            raise FileNotFoundError(f"wake-word model files are missing: {', '.join(missing)}")

        self._model = Model(
            wakeword_models=[str(wakeword_model)],
            inference_framework="onnx",
            melspec_model_path=str(melspec_model),
            embedding_model_path=str(embedding_model),
        )
        self._model_key = model_key
        self._threshold = float(threshold)
        self._cooldown_seconds = float(cooldown_seconds)
        self._buffer = np.empty(0, dtype=np.int16)
        self._last_detection_at = float("-inf")

    def reset(self) -> None:
        self._buffer = np.empty(0, dtype=np.int16)
        self._model.reset()

    def detect(self, pcm16: np.ndarray) -> float | None:
        samples = np.asarray(pcm16, dtype=np.int16).reshape(-1)
        if samples.size == 0:
            return None
        self._buffer = np.concatenate((self._buffer, samples))
        detected_score: float | None = None
        while self._buffer.size >= 1280:  # 80 ms at 16 kHz, openWakeWord's efficient frame size.
            frame = self._buffer[:1280]
            self._buffer = self._buffer[1280:]
            score = float(self._model.predict(frame).get(self._model_key, 0.0))
            if score < self._threshold or monotonic() - self._last_detection_at < self._cooldown_seconds:
                continue
            self._last_detection_at = monotonic()
            detected_score = score
            self.reset()
            break
        return detected_score
