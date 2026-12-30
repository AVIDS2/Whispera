import asyncio
import unittest
from types import SimpleNamespace
import numpy as np
from .streaming_voice import LocalSpeech, PendingTranscript, RecognitionTurn, _melo_input
from .text_segmenter import StreamingTextSegmenter


class FakeTurn:
    cursor = 0

    def consume(self, frames):
        self.cursor = len(frames)
        return "".join(frames)

    def finish(self, frames):
        return "".join(frames).strip()


class StreamingTest(unittest.IsolatedAsyncioTestCase):
    def test_missing_melo_dictionary_cannot_pass_warmup(self):
        import tempfile
        from unittest.mock import patch
        with tempfile.TemporaryDirectory() as tmp, patch.dict("os.environ", JARVIS_MELO_DIR=tmp), \
                patch.dict("sys.modules", sherpa_onnx=SimpleNamespace()):
            with self.assertRaisesRegex(RuntimeError, "lexicon.txt"):
                LocalSpeech()

    def test_short_voice_context_does_not_change_units_or_codes(self):
        for text, spoken in (("0", "零"), ("08", "零八"), ("10", "十"), ("12。", "十二"),
                             ("32", "三十二"), ("Apple", "Apple"), ("蓝色", "蓝色")):
            self.assertEqual(_melo_input(text), ("……" + spoken + "。", .89))
        for text in ("3.14", "12:30", "100%", "今天我想去海边。", "USB 3.0"):
            self.assertEqual(_melo_input(text), (text, 1.06))

    async def test_resuming_never_commits_a_prefix(self):
        candidate = PendingTranscript(SimpleNamespace(turn=FakeTurn))
        self.assertIsNone(candidate.advance(["你好", " "], 1))
        await candidate.job
        candidate.advance(["你好", " ", "还有"], None)
        self.assertEqual(await candidate.finish(["你好", " ", "还有", "问题"], 2), "你好 还有问题")

    async def test_finish_uses_same_pause_only(self):
        candidate = PendingTranscript(SimpleNamespace(turn=FakeTurn))
        candidate.advance(["完整"], 1)
        await asyncio.sleep(0)
        self.assertEqual(await candidate.finish(["完整"], 1), "完整")
        candidate = PendingTranscript(SimpleNamespace(turn=FakeTurn))
        candidate.advance(["前半"], 2)
        self.assertEqual(await candidate.finish(["前半", "后半"], 3), "前半后半")

    def test_local_voice_only_splits_first_clause(self):
        text = "好，明白了，接下来，请稍候。"
        self.assertEqual(StreamingTextSegmenter().feed(text), [text])
        local = StreamingTextSegmenter(early_clause=True)
        self.assertEqual(local.feed(text), ["好，明白了，", "接下来，请稍候。"])
        local.reset()
        self.assertEqual(local.feed("已经确认，"), ["已经确认，"])

    def test_single_syllable_gain_does_not_clip(self):
        tts = LocalSpeech.__new__(LocalSpeech)
        for level in (.008, .99):
            samples = np.r_[np.zeros(12000), level * np.sin(np.arange(8000))]
            tts.engine = SimpleNamespace(sample_rate=44100, generate=lambda *a, **kw: SimpleNamespace(samples=samples))
            audio = np.concatenate(list(tts.stream_tts("三。")))
            self.assertLess(len(audio), 9000)
            self.assertGreater(np.max(np.abs(audio)), .06)
            self.assertLessEqual(np.max(np.abs(audio)), .89)


    def test_final_pass_wins_and_long_audio_stays_streaming(self):
        stream = SimpleNamespace(accept_waveform=lambda *_: None, input_finished=lambda: None,
                                 result=SimpleNamespace(text="完整语句。"))
        engine = SimpleNamespace(create_stream=lambda: stream, is_ready=lambda _: False,
                                 get_result=lambda _: "字幕", decode_stream=lambda _: None)
        short = [np.zeros(1024,dtype=np.float32)]
        self.assertEqual(RecognitionTurn(engine, engine).finish(short), "完整语句。")
        self.assertEqual(RecognitionTurn(engine, engine).finish(short * 186), "字幕")
        stream.result.text = ""
        self.assertEqual(RecognitionTurn(engine, engine).finish(short), "字幕")

    def test_cached_audio_is_copied_and_only_for_exact_text(self):
        from unittest.mock import Mock
        voice=LocalSpeech.__new__(LocalSpeech)
        voice._short_audio={}
        make=Mock(return_value=SimpleNamespace(samples=np.sin(np.arange(4800))))
        voice.engine=SimpleNamespace(sample_rate=16000,generate=make)
        a=list(voice.stream_tts("我查查。"))
        a[0][:]=0
        b=list(voice.stream_tts("我查查。"))
        self.assertTrue(np.any(b[0]))
        list(voice.stream_tts("我看看。"))
        self.assertEqual(make.call_count,2)

    async def test_pending_caption_cannot_block_separate_final_decoder(self):
        recognizer=SimpleNamespace(turn=FakeTurn)
        candidate=PendingTranscript(recognizer)
        original=candidate.turn
        original.final_engine=True
        candidate.job=asyncio.create_task(asyncio.sleep(3))
        candidate.advance(["完整"],7)
        self.assertIsNot(original,candidate.turn)
        self.assertEqual(await asyncio.wait_for(candidate.finish(["完整"],7),.5),"完整")
