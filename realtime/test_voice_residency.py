"""Exercise voice residency without loading real models or calling external APIs."""
import asyncio
import json
from types import SimpleNamespace
import unittest
from unittest.mock import AsyncMock, Mock, patch

from . import backend_main as backend
from .streaming_voice import RecognitionTurn


class Engine:
    builds = 0
    def __init__(self):
        type(self).builds += 1
        self.engine = object()
        self.final_engine = object()
        self._short_audio = {}
        self.is_warmed = True


class VoiceResidency(unittest.IsolatedAsyncioTestCase):
    def runtime(self):
        self.enterContext(patch.object(backend, "StreamingRecognizer", Engine))
        self.enterContext(patch.object(backend, "LocalSpeech", Engine))
        runtime = backend.RealtimeRuntime(backend.RealtimeAppConfig())
        runtime.asr, runtime.tts = Engine(), Engine()
        runtime.tts._short_audio["你好。"] = [1]
        self.addCleanup(runtime.tts_executor.shutdown)
        return runtime

    async def test_continuous_and_request_leases_then_idle_and_single_reload(self):
        r = self.runtime()
        r.voice_idle_seconds = .03
        r.use_voice("mic", True)
        r.use_voice("task", True)
        r.use_voice("mic", False)
        await asyncio.sleep(.08)
        self.assertIsNotNone(r.asr.engine)
        r.use_voice("task", False)
        await asyncio.sleep(.08)
        self.assertIsNone(r.asr.engine)
        self.assertIsNone(r.asr.final_engine)
        self.assertIsNone(r.tts.engine)
        builds = Engine.builds
        r.use_voice("mic2", True)
        await asyncio.gather(*(r.resume_voice() for _ in range(5)))
        self.assertEqual(Engine.builds, builds + 2)
        self.assertIsNotNone(r.asr.final_engine)
        self.assertEqual(r.tts._short_audio["你好。"], [1])
        r.release_idle()
        self.assertIsNotNone(r.tts.engine)

    async def test_desktop_warms_optional_voice_without_blocking_capture(self):
        r = self.runtime()
        r.asr.warmup = Mock(return_value={})
        r.tts.warmup = Mock(return_value={})
        with patch.object(backend, "RealtimeRuntime", return_value=r):
            app = backend.create_app()
        warm = next(route.endpoint for route in app.routes if route.path == "/warmup")
        with patch.object(backend, "preferences", return_value=("moss", "natural", "auto")), \
             patch.object(backend.local_voice, "prime") as prime, \
             patch.object(backend.local_voice, "warm", new_callable=AsyncMock) as wait:
            result = await warm({"background_voice": True})
            self.assertEqual(result["local_voice_requested"], "moss")
            prime.assert_called_once_with("moss")
            wait.assert_not_awaited()
            await warm({"background_voice": True, "force": True})
            wait.assert_awaited_once_with("moss")

    async def test_remote_uses_no_native_engines(self):
        r = self.runtime()
        remote = r.asr = r.tts = object()
        builds = Engine.builds
        r.release_idle()
        await r.prepare_continuous()
        self.assertIs(r.asr, remote)
        self.assertIs(r.tts, remote)
        self.assertEqual(Engine.builds, builds)

    async def test_tts_only_does_not_wake_asr(self):
        r = self.runtime()
        r.release_idle()
        # Match the real playback lease even when executor scheduling is slow.
        r.use_voice("playback", True)
        try:
            await r.resume_voice("tts")
            self.assertIsNotNone(r.tts.engine)
            self.assertIsNone(r.asr.final_engine)
        finally:
            r.use_voice("playback", False)
        r.release_idle()
        self.assertIsNone(r.tts.engine)

    async def test_hold_playback_then_continuous_then_mute_on_one_socket(self):
        r = self.runtime()
        r.llm.warm_session = Mock()
        with patch.object(backend, "RealtimeRuntime", return_value=r):
            app = backend.create_app()
        route = next(route.endpoint for route in app.routes if route.path == "/ws/realtime")
        incoming, outgoing = asyncio.Queue(), asyncio.Queue()
        async def emit(msg):
            await outgoing.put(msg["type"])
        async def send(kind, **args):
            await incoming.put({"text":json.dumps(dict(type=kind, **args))})
        async def barrier():
            await send("ping")
            while await asyncio.wait_for(outgoing.get(), 3) != "pong":
                pass
        socket = SimpleNamespace(query_params={"capture":"hold"}, accept=AsyncMock(),
                                 receive=incoming.get, send_json=emit)
        judge = SimpleNamespace(close=AsyncMock(), reset=Mock())
        detector = SimpleNamespace(close=AsyncMock())
        with patch.object(backend, "create_judge", return_value=judge) as create, \
                patch.object(backend.PauseDetector, "create", return_value=detector) as pause, \
                patch.object(backend, "preferences", return_value=("melo","natural","auto")), \
                patch.dict("os.environ", MINIMIND_SMART_TURN="1"):
            task = asyncio.create_task(route(socket))
            try:
                await send("session.start", playback_feedback=True)
                await send("playback.state", active=True)
                await barrier()
                create.assert_not_called()
                pause.assert_not_called()
                await send("playback.state", active=False)
                await send("capture.mode", mode="continuous")
                await barrier()
                create.assert_called_once()
                pause.assert_awaited_once()
                self.assertTrue(r.voice_users)
                await send("capture.mode", mode="hold")
                await barrier()
                judge.close.assert_awaited_once()
                detector.close.assert_awaited_once()
                self.assertFalse(r.voice_users)
            finally:
                await incoming.put({"type":"websocket.disconnect"})
                await asyncio.wait_for(task, 3)

    def test_manual_short_audio_avoids_online_decoder_until_fallback(self):
        stream = SimpleNamespace(accept_waveform=lambda *_:None, input_finished=lambda:None,
                                 result=SimpleNamespace(text="你好"))
        engine = SimpleNamespace(create_stream=lambda:stream, decode_stream=lambda _:None,
                                 is_ready=lambda _:False, get_result=lambda _:"字幕")
        load = Mock(return_value=engine)
        self.assertEqual(RecognitionTurn(None, engine, load).finish([[0]]), "你好")
        load.assert_not_called()
        stream.result.text = ""
        self.assertEqual(RecognitionTurn(None, engine, load).finish([[0]]), "字幕")
        load.assert_called_once()
