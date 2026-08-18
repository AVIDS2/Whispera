from __future__ import annotations

import logging
import math
from collections import deque
from dataclasses import dataclass
from threading import Event, Lock, Thread
from time import perf_counter
from typing import Any

import numpy as np


logger = logging.getLogger("uvicorn.error.realtime")


@dataclass(frozen=True)
class EchoCancellationConfig:
    enabled: bool = False
    sample_rate: int = 16000
    frame_ms: int = 10
    stream_delay_ms: int = 50
    reference_buffer_ms: int = 3000
    startup_timeout_ms: int = 1000


@dataclass(frozen=True)
class ReferenceFrame:
    ended_at: float
    samples: np.ndarray


class WasapiLoopbackReference:
    """Capture the default Windows render endpoint as the AEC far-end signal."""

    def __init__(self, config: EchoCancellationConfig):
        self.config = config
        self.frame_samples = int(config.sample_rate * config.frame_ms / 1000)
        max_frames = max(2, math.ceil(config.reference_buffer_ms / config.frame_ms))
        self._frames: deque[ReferenceFrame] = deque(maxlen=max_frames)
        self._current: ReferenceFrame | None = None
        self._lock = Lock()
        self._stop = Event()
        self._ready = Event()
        self._thread: Thread | None = None
        self.error: str | None = None
        self.device_name: str | None = None
        self.device_rate: int | None = None
        self.device_channels: int | None = None
        self.captured_frames = 0

    def start(self) -> None:
        if self._thread is not None:
            return
        self._thread = Thread(target=self._capture_loop, name="wasapi-aec-reference", daemon=True)
        self._thread.start()
        self._ready.wait(max(0.05, self.config.startup_timeout_ms / 1000.0))
        if self.error:
            raise RuntimeError(self.error)
        if not self._ready.is_set():
            raise RuntimeError("WASAPI loopback capture did not become ready in time")

    def close(self) -> None:
        self._stop.set()
        if self._thread is not None:
            self._thread.join(timeout=1.0)

    def frame_for(self, target_time: float) -> np.ndarray | None:
        """Return the newest reference frame ending no later than target_time."""

        with self._lock:
            while self._frames and self._frames[0].ended_at <= target_time:
                self._current = self._frames.popleft()
            if self._current is None:
                return None
            # Never reuse a stale reference after capture has stopped or changed.
            if target_time - self._current.ended_at > 0.1:
                return None
            return self._current.samples.copy()

    def diagnostics(self) -> dict[str, Any]:
        with self._lock:
            queued_frames = len(self._frames)
        return {
            "source": "wasapi_default_loopback",
            "device_name": self.device_name,
            "device_rate": self.device_rate,
            "device_channels": self.device_channels,
            "captured_frames": self.captured_frames,
            "queued_frames": queued_frames,
            "error": self.error,
        }

    def _capture_loop(self) -> None:
        audio = None
        stream = None
        try:
            import pyaudiowpatch as pyaudio

            audio = pyaudio.PyAudio()
            device = audio.get_default_wasapi_loopback()
            rate = int(round(float(device["defaultSampleRate"])))
            channels = max(1, int(device["maxInputChannels"]))
            input_frames = max(1, int(round(rate * self.config.frame_ms / 1000)))
            self.device_name = str(device.get("name") or "")
            self.device_rate = rate
            self.device_channels = channels

            def on_audio(raw: bytes, _frame_count: int, _time_info: dict, _status: int):
                try:
                    interleaved = np.frombuffer(raw, dtype=np.int16)
                    frame = self._convert_frame(interleaved, rate, channels)
                    ended_at = perf_counter()
                    with self._lock:
                        self._frames.append(ReferenceFrame(ended_at=ended_at, samples=frame))
                    self.captured_frames += 1
                    return (None, pyaudio.paContinue)
                except Exception as exc:
                    self.error = str(exc)
                    logger.warning("WASAPI loopback callback failed: %s", exc)
                    return (None, pyaudio.paAbort)

            stream = audio.open(
                format=pyaudio.paInt16,
                channels=channels,
                rate=rate,
                input=True,
                input_device_index=int(device["index"]),
                frames_per_buffer=input_frames,
                stream_callback=on_audio,
            )
            self._ready.set()
            self._stop.wait()
        except Exception as exc:
            self.error = str(exc)
            logger.warning("WASAPI loopback capture is unavailable: %s", exc)
            self._ready.set()
        finally:
            if stream is not None:
                try:
                    stream.stop_stream()
                    stream.close()
                except Exception:
                    pass
            if audio is not None:
                try:
                    audio.terminate()
                except Exception:
                    pass

    def _convert_frame(self, interleaved: np.ndarray, rate: int, channels: int) -> np.ndarray:
        usable = interleaved[: (interleaved.size // channels) * channels]
        if usable.size == 0:
            return np.zeros(self.frame_samples, dtype=np.int16)
        mono = usable.reshape(-1, channels).astype(np.float32).mean(axis=1)
        if rate == self.config.sample_rate and mono.size == self.frame_samples:
            return np.clip(mono, -32768, 32767).astype(np.int16)
        if rate % self.config.sample_rate == 0:
            ratio = rate // self.config.sample_rate
            expected = self.frame_samples * ratio
            if mono.size >= expected:
                downsampled = mono[:expected].reshape(self.frame_samples, ratio).mean(axis=1)
                return np.clip(downsampled, -32768, 32767).astype(np.int16)
        source_x = np.linspace(0.0, 1.0, num=mono.size, endpoint=False)
        target_x = np.linspace(0.0, 1.0, num=self.frame_samples, endpoint=False)
        resampled = np.interp(target_x, source_x, mono)
        return np.clip(resampled, -32768, 32767).astype(np.int16)


class RealtimeEchoCanceller:
    """Apply WebRTC AEC to microphone PCM while preserving Whispera's stream contract."""

    def __init__(
        self,
        config: EchoCancellationConfig,
        reference: WasapiLoopbackReference | None = None,
    ):
        if not config.enabled:
            raise ValueError("echo cancellation is disabled")
        if config.sample_rate <= 0 or config.frame_ms <= 0:
            raise ValueError("sample_rate and frame_ms must be positive")
        self.config = config
        self.frame_samples = int(config.sample_rate * config.frame_ms / 1000)
        self.frame_bytes = self.frame_samples * np.dtype(np.int16).itemsize
        if self.frame_samples <= 0:
            raise ValueError("AEC frame size must be positive")

        from aec_audio_processing import AudioProcessor

        self.processor = AudioProcessor(
            enable_aec=True,
            enable_ns=False,
            enable_agc=False,
            enable_vad=False,
        )
        self.processor.set_stream_format(config.sample_rate, 1)
        self.processor.set_reverse_stream_format(config.sample_rate, 1)
        self.processor.set_stream_delay(config.stream_delay_ms)
        if int(self.processor.get_frame_size()) != self.frame_samples:
            raise RuntimeError(
                f"WebRTC AEC requires {self.processor.get_frame_size()} samples, configured {self.frame_samples}"
            )

        self.reference = reference or WasapiLoopbackReference(config)
        self.reference.start()
        self._pending = bytearray()
        self._pending_started_at: float | None = None
        self.active = True
        self.error: str | None = None
        self.processed_frames = 0
        self.missing_reference_frames = 0
        self.total_processing_ms = 0.0
        self.max_processing_ms = 0.0

    def process(self, audio_bytes: bytes, received_at: float | None = None) -> bytes:
        if not audio_bytes:
            return b""
        if not self.active:
            return bytes(audio_bytes)

        now = received_at if received_at is not None else perf_counter()
        incoming_samples = len(audio_bytes) // np.dtype(np.int16).itemsize
        observed_start = now - (incoming_samples / self.config.sample_rate)
        if self._pending_started_at is None:
            self._pending_started_at = observed_start
        else:
            expected_start = self._pending_started_at + (len(self._pending) / 2 / self.config.sample_rate)
            if abs(expected_start - observed_start) > 0.15:
                self._pending_started_at = observed_start - (len(self._pending) / 2 / self.config.sample_rate)
        self._pending.extend(audio_bytes[: incoming_samples * 2])

        output = bytearray()
        try:
            while len(self._pending) >= self.frame_bytes:
                mic_frame = bytes(self._pending[: self.frame_bytes])
                del self._pending[: self.frame_bytes]
                frame_end = (self._pending_started_at or now) + (self.config.frame_ms / 1000.0)
                reference = self.reference.frame_for(frame_end)
                if reference is None:
                    reference = np.zeros(self.frame_samples, dtype=np.int16)
                    self.missing_reference_frames += 1
                started_at = perf_counter()
                self.processor.process_reverse_stream(reference.astype(np.int16, copy=False).tobytes())
                output.extend(self.processor.process_stream(mic_frame))
                elapsed_ms = (perf_counter() - started_at) * 1000.0
                self.total_processing_ms += elapsed_ms
                self.max_processing_ms = max(self.max_processing_ms, elapsed_ms)
                self.processed_frames += 1
                self._pending_started_at = frame_end
            return bytes(output)
        except Exception as exc:
            self.active = False
            self.error = str(exc)
            logger.warning("Echo cancellation failed; reverting to raw microphone audio: %s", exc)
            passthrough = bytes(output) + bytes(self._pending)
            self._pending.clear()
            self._pending_started_at = None
            return passthrough

    def close(self) -> None:
        self.reference.close()

    def diagnostics(self) -> dict[str, Any]:
        return {
            "enabled": self.config.enabled,
            "active": self.active,
            "sample_rate": self.config.sample_rate,
            "frame_ms": self.config.frame_ms,
            "stream_delay_ms": self.config.stream_delay_ms,
            "processed_frames": self.processed_frames,
            "missing_reference_frames": self.missing_reference_frames,
            "average_processing_ms": round(
                self.total_processing_ms / self.processed_frames if self.processed_frames else 0.0,
                4,
            ),
            "max_processing_ms": round(self.max_processing_ms, 4),
            "pending_samples": len(self._pending) // 2,
            "error": self.error,
            "reference": self.reference.diagnostics(),
        }


def create_echo_canceller(
    config: EchoCancellationConfig,
) -> tuple[RealtimeEchoCanceller | None, str | None]:
    if not config.enabled:
        return None, None
    try:
        return RealtimeEchoCanceller(config), None
    except Exception as exc:
        logger.warning("Echo cancellation is unavailable; using raw microphone audio: %s", exc)
        return None, str(exc)
