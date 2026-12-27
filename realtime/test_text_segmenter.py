import unittest

from .text_segmenter import StreamingTextSegmenter


class IncrementalSpeechTest(unittest.TestCase):
    def setUp(self):
        self.seg = StreamingTextSegmenter(early_clause=True)

    def test_stalled_chinese_without_sentence_ending(self):
        self.assertEqual(self.seg.feed("今天天气真不错"), [])
        self.assertEqual(self.seg.flush_pending(), "今天天气真不错")
        self.assertEqual(self.seg.flush_pending(), "")
        self.assertEqual(self.seg.feed("我们去散步吧。"), ["我们去散步吧。"])

    def test_long_continuous_text_and_repeated_phrases(self):
        text = "清晨走进小巷能闻到刚出炉的面包香气" * 6
        chunks = [chunk for char in text for chunk in self.seg.feed(char)]
        self.assertLessEqual(len(chunks[0]), 14)
        self.assertGreaterEqual(len(chunks), 3)
        self.assertEqual("".join(chunks) + self.seg.flush(), text)
        self.assertEqual(self.seg.feed("你好。你好。"), ["你好。", "你好。"])

    def test_decimal_english_and_units_survive_split_deltas(self):
        chunks = []
        for delta in ["当前速度大约是", "3.", "14", "MB", "每秒。", "今天使用Deep", "Seek。"]:
            chunks.extend(self.seg.feed(delta))
            chunks.append(self.seg.flush_pending())
        chunks.append(self.seg.flush())
        self.assertIn("3.14MB", "|".join(chunks))
        self.assertIn("DeepSeek", "|".join(chunks))
        self.assertEqual("".join(chunks), "当前速度大约是3.14MB每秒。今天使用DeepSeek。")

    def test_idle_flush_preserves_pending_word(self):
        self.assertEqual(self.seg.feed("Please continue speak"), [])
        self.assertEqual(self.seg.flush_pending(), "Please continue")
        self.assertEqual(self.seg.buffer.strip(), "speak")
        self.assertEqual(self.seg.flush_pending(), "")
        self.assertEqual(self.seg.feed("ing now!"), ["speaking now!"])

    def test_normal_mode_remains_sentence_based(self):
        seg = StreamingTextSegmenter()
        text = "在流式输入已经抵达而且还没有任何标点的情况下"
        self.assertEqual(seg.feed(text), [])
        self.assertEqual(seg.flush_pending(), "")
        self.assertEqual(seg.flush(), text)
