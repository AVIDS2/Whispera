import asyncio
import contextlib
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import numpy as np
import websockets

from . import duplex_tts as tts
from .overlap import OverlapGate
from .test_vad_session import make_session


class AcousticTests(unittest.TestCase):
    def setUp(self):
        self.frame = np.random.default_rng(45).normal(0, .05, 1024).astype("f")
        self.s = make_session([.96]*24)
        self.g = self.s.overlap = OverlapGate()
        self.g.add_reference(-self.frame[::-1], 16000)
        self.g.playback(True)

    def test_ambiguous_sound_ducks_then_resumes(self):
        self.s.vad = lambda x, sr: .96 if x.any() else 0
        for _ in range(2):
            self.s.push_chunk(self.frame)
        self.assertTrue(self.g.duck)
        for _ in range(2):
            self.s.push_chunk(np.zeros_like(self.frame))
        self.assertFalse(self.g.duck or self.s.interrupt or self.s.speaking)
        self.assertEqual(self.s.buffer, [])

    def test_sustained_barge_preserves_onset(self):
        self.assertEqual(self.s.push_chunk(np.tile(self.frame, 3)), "listening")
        self.assertEqual(self.s.push_chunk(self.frame), "interrupt")
        self.assertTrue(self.s.speaking)
        self.assertFalse(self.g.duck)
        self.assertEqual(len(self.s.buffer), 4)

    def test_fading_acknowledgement_with_lingering_vad(self):
        for gain in [1, .9, .8, .4, .08, .05, 0, 0]:
            self.s.push_chunk(self.frame*gain)
        self.assertFalse(self.g.duck or self.s.interrupt or self.s.speaking)

    def test_renewed_speech_preserves_quiet_onset(self):
        for gain in [1, .9, .8, .4, .08, 1]:
            self.s.push_chunk(self.frame*gain)
        self.assertTrue(self.s.interrupt)
        self.assertEqual(len(self.s.buffer), 6)

    def test_noisy_room_requires_more_evidence(self):
        self.g.noise = .008
        self.s.push_chunk(np.tile(self.frame, 5))
        self.assertFalse(self.s.interrupt)
        self.s.push_chunk(np.tile(self.frame, 2))
        self.assertTrue(self.s.interrupt)

    def test_scaled_echo_and_low_level_do_not_barge(self):
        self.s.push_chunk(np.tile(-self.frame[::-1]*.35, 8))
        self.s.push_chunk(np.tile(self.frame*.01, 8))
        self.assertFalse(self.s.interrupt or self.g.duck)

    def test_playback_after_agent_finished_still_protected(self):
        self.s.generating = False
        self.s.push_chunk(np.tile(self.frame, 2))
        self.assertFalse(self.s.speaking)
        self.s.push_chunk(np.tile(self.frame, 3))
        self.assertTrue(self.s.speaking)

    def test_full_and_half_controls(self):
        self.g.mode = "half"
        self.s.push_chunk(np.tile(self.frame, 12))
        self.assertFalse(self.s.speaking)
        self.g.mode = "full"
        self.s.push_chunk(np.tile(self.frame, 2))
        self.assertTrue(self.s.interrupt)

    def test_idle_remains_sensitive(self):
        self.g.playing = self.s.generating = False
        self.s.push_chunk(np.tile(self.frame, 2))
        self.assertTrue(self.s.speaking)


class LocalStreamTests(unittest.TestCase):
    def test_long_deltas_and_reuse(self):
        from queue import Queue
        from .cosy_worker import pieces
        messages = Queue()
        pending = []
        long = "测试" * 51 + "。"
        for item in ["你好", long, None, "下一轮", None]:
            messages.put(item)
        for expected in ["你好" + long, "下一轮"]:
            parts = []
            while (first := pending.pop() if pending else messages.get_nowait()) is not None:
                part = "".join(pieces(messages, first, pending))
                self.assertLessEqual(len(part), 48)
                parts.append(part)
            self.assertEqual("".join(parts), expected)


class TransportTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        env = patch.dict(os.environ, {"DOUBAO_TTS_API_KEY":"test", "DASHSCOPE_API_KEY":"test",
                                     "DASHSCOPE_WORKSPACE_ID":""})
        env.start()
        self.addCleanup(env.stop)

    async def loopback(self, provider, cancel):
        seen = []
        codec = provider("warm")
        pcm = np.array([1234, -9876], dtype="<i2").tobytes()
        async def server(ws):
            if provider == tts.Qwen:
                def event(name):
                    return json.dumps({"header":{"event":name, "task_id":codec.sid}})
                start = json.loads(await ws.recv())
                self.assertEqual(start["header"]["action"], "run-task")
                self.assertEqual(start["payload"]["parameters"]["instruction"], tts.STYLES["warm"])
                await ws.send(event("task-started"))
                while True:
                    packet = json.loads(await ws.recv())
                    if packet["header"]["action"] == "finish-task":
                        seen.append(packet["payload"]["input"].get("directive", "end"))
                        if not cancel:
                            await ws.send(event("task-finished"))
                        return
                    seen.append(packet["payload"]["input"]["text"])
                    await ws.send(pcm[:1])
                    await ws.send(pcm[1:])
            else:
                def packet(code, payload=b"{}"):
                    sid = b"connection" if code == 50 else codec.sid.encode()
                    header = b"\x11\xb4\x00\x00" if code == 352 else b"\x11\x94\x10\x00"
                    return header+tts._u(code)+tts._u(len(sid))+sid+tts._u(len(payload))+payload
                self.assertEqual((await ws.recv())[:8], b"\x11\x14\x10\x00\x00\x00\x00\x01")
                await ws.send(packet(50))
                self.assertEqual(tts._unpack(await ws.recv(), codec.sid)[0], 100)
                await ws.send(packet(150))
                while True:
                    code, raw = tts._unpack(await ws.recv(), codec.sid)
                    if code in (101, 102):
                        seen.append("cancel" if code == 101 else "end")
                        if not cancel:
                            await ws.send(packet(152))
                        await ws.recv()
                        return
                    seen.append(json.loads(raw)["req_params"]["text"])
                    await ws.send(packet(352, pcm))

        async with websockets.serve(server, "127.0.0.1", 0) as svc:
            port = svc.sockets[0].getsockname()[1]
            async with websockets.connect(f"ws://127.0.0.1:{port}", proxy=None) as ws:
                q = asyncio.Queue()
                async with contextlib.aclosing(tts.exchange(ws, codec, q)) as stream:
                    q.put_nowait("早上好")
                    # No end marker or second phrase until PCM crosses the wire.
                    first = await asyncio.wait_for(anext(stream), 3)
                    np.testing.assert_allclose(first*32768, [1234, -9876])
                    if not cancel:
                        q.put_nowait("请继续")
                        q.put_nowait(None)
                        self.assertEqual(len([x async for x in stream]), 1)
        self.assertEqual(seen, ["早上好","cancel"] if cancel else ["早上好","请继续","end"])

    async def test_qwen(self):
        await self.loopback(tts.Qwen, False)
        await self.loopback(tts.Qwen, True)

    async def test_doubao(self):
        await self.loopback(tts.Doubao, False)
        await self.loopback(tts.Doubao, True)

    def test_invalid_workspace_and_bad_session(self):
        with patch.dict(os.environ, {"DASHSCOPE_WORKSPACE_ID":"other.example/path"}):
            with self.assertRaises(ValueError):
                tts.Qwen("bright")
        with self.assertRaises(ValueError):
            tts._unpack(tts._packet(352, "old"), "new")

    def test_persisted_choice_is_validated(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(tts,"ROOT",Path(tmp)):
            f = Path(tmp)/"speech.json"
            for engine in tts.PROFILES:
                f.write_text(json.dumps(dict(engine=engine, mode="half", style="bright")))
                self.assertEqual(tts.preferences(), (engine,"bright","half"))
            f.write_text('{"engine": ["other"], "mode": "bad"}')
            self.assertEqual(tts.preferences(), ("melo","natural","auto"))
