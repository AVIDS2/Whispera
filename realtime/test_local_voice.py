import asyncio
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import numpy as np

from .duplex_tts import preferences
from .local_voice import VoiceProcess, prefixes, prefer_short_voice
from .local_engines import _ClauseTail, _EndOfClause
from .overlap import OverlapGate


class VoiceIdleTests(unittest.IsolatedAsyncioTestCase):
    async def test_idle_restart_and_active_lease(self):
        from unittest.mock import AsyncMock
        voice = VoiceProcess(idle_seconds=.02)
        def worker():
            proc = AsyncMock()
            proc.returncode = None
            proc.stdout.readline.return_value = b"ready\n"
            return proc
        with patch("realtime.local_voice.launch_worker", side_effect=[worker(), worker()]) as launch, \
             patch("realtime.local_voice.shutdown", new_callable=AsyncMock):
            await voice.warm("moss")
            first = voice.proc
            async with voice._lease("moss"):
                await asyncio.sleep(.06)
                self.assertIs(voice.proc, first)
            await asyncio.sleep(.06)
            self.assertIsNone(voice.proc)
            voice.prime("moss")
            await voice.priming
            self.assertIsNot(voice.proc, first)
            self.assertEqual(launch.call_count, 2)
            await voice.stop()


class LocalSelection(unittest.TestCase):
    def test_isolated_clause_does_not_restart_after_long_silence(self):
        voice = np.full(24000,.1,"f")
        silence = np.zeros(1920,"f")
        for text in ("忙了这么久，", "你今天还好吗？"):
            guard = _ClauseTail(text)
            guard.feed(voice)
            for _ in range(8):
                guard.feed(silence)
            with self.assertRaises(_EndOfClause):
                guard.feed(silence)
        for text in ("先别急，我在听。", "下一趟是12:30。", "Use USB."):
            guard = _ClauseTail(text)
            guard.feed(voice)
            guard.feed(np.zeros(30000,"f"))
            guard.feed(voice)

    def test_no_implicit_cloud(self):
        with tempfile.TemporaryDirectory() as root:
            settings = Path(root)/"speech.json"
            with patch.dict(os.environ, {"JARVIS_SPEECH_SETTINGS":str(settings),
                                         "JARVIS_ALLOW_CLOUD_TTS":"0","DASHSCOPE_API_KEY":"test"}):
                for engine in ("qwen-live","doubao","m5","moss","pocket"):
                    settings.write_text(json.dumps({"engine":engine,"mode":"auto"}))
                    self.assertEqual(preferences()[0], "melo" if engine in ("qwen-live","doubao") else engine)

    def test_short_answers_are_not_fed_to_generative_voice(self):
        for s in ("3", "7天", "Apple", "好的。", "是的！"):
            self.assertTrue(prefer_short_voice(s))
        for s in ("今天的天气真好", "打开 WiFi 检查 USB", "What time is it now?"):
            self.assertFalse(prefer_short_voice(s))


class LiveInput(unittest.IsolatedAsyncioTestCase):
    async def test_release_while_input_open(self):
        q=asyncio.Queue()
        seq=prefixes(q)
        q.put_nowait("今天")
        q.put_nowait("的天气真好")
        self.assertEqual(await asyncio.wait_for(anext(seq),1),"今天的天气真好")
        q.put_nowait("然后呢？")
        q.put_nowait(None)
        self.assertEqual([s async for s in seq],["然后呢？"])


class ControllerIntegration(unittest.TestCase):
    def setUp(self):
        self.g=OverlapGate()
        self.g.playing=True
        self.g.play_until=200
        self.frame=np.random.default_rng(40).normal(0,.06,1024).astype("f")
        class Judge:
            result=None
            def observe(self,*args): pass
            def decision(self,now): return self.result
        self.j=self.g.judge=Judge()

    def feed(self):
        return self.g.filter(self.frame,.96,True,.5,100.)

    def test_stop_requires_sustained_acoustic_evidence(self):
        self.j.result=(.95,.02)
        for _ in range(4):
            self.assertFalse(self.feed())
        self.assertEqual(len(self.feed()),5)

    def test_fading_backchannel_with_false_stop(self):
        self.j.result=(.99,0)
        for _ in range(4):
            self.assertFalse(self.feed())
        for _ in range(2):
            self.assertFalse(self.g.filter(self.frame*.12,.96,True,.5,100.))
        self.assertFalse(self.g.duck)

    def test_backchannel_cannot_block_forever(self):
        self.j.result=(.01,.99)
        for _ in range(9):
            self.assertFalse(self.g.filter(self.frame,.80,True,.5,100.))
        self.assertFalse(self.g.duck)
        self.assertEqual(len(self.feed()),10)

    def test_echo_overrides_stop(self):
        self.g.reference.append((99.936,self.frame))
        self.j.result=(.99,0)
        for _ in range(10):
            self.assertFalse(self.feed())
        self.assertFalse(self.g.duck)

    def test_reference_tracks_scheduled_playback(self):
        self.g.reference.append((99.936,self.frame[:512]))
        self.g.reference.append((99.968,self.frame[512:]))
        np.testing.assert_array_equal(self.g.own_frame(1024,100),self.frame)

    def test_future_or_old_voice_does_not_mask_new_speaker(self):
        self.g.reference.append((99.0, self.frame))
        self.g.reference.append((100.15, self.frame))
        self.assertFalse(self.g.echo(self.frame,100))
