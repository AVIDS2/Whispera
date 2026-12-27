from __future__ import annotations
import re


class StreamingTextSegmenter:
    """Cut incremental LLM text into TTS-friendly chunks.

    Each chunk is synthesized as an independent ``stream_tts`` call, so cutting
    inside a sentence breaks the prosodic continuity of that sentence (the two
    halves are generated without shared acoustic context). To keep a sentence
    coherent we normally wait for sentence-final punctuation. In interactive
    mode the first phrase is short and subsequent phrases get more context.

    A single sentence longer than ``hard_limit`` characters with no
    sentence-final punctuation is force-flushed as a safeguard against never
    emitting audio; the cut backs off to the last whitespace so a word is never
    split (see ``_flush_word_safe``).
    """

    def __init__(self, hard_limit: int = 160, *, early_clause: bool = False):
        self.early_clause = early_clause
        self.hard_limit = hard_limit
        self.reset()
        self.sentence_punct = set(".!?。！？")

    def feed(self, text_delta: str) -> list[str]:
        chunks: list[str] = []
        if not text_delta:
            return chunks
        if self.early_clause and self.buffer:
            self.delta_boundary = len(self.buffer.lstrip())
        for char in text_delta:
            if self.early_clause and self.buffer.endswith(".") and (not char.isascii() or char.isspace()):
                chunks.append(self._flush())
            self.buffer += char
            if (self.early_clause and char == "." and len(self.buffer) > 1
                    and self.buffer[-2].isascii() and self.buffer[-2].isalnum()):
                # A decimal or domain may span several model deltas.
                continue
            clause = self.early_clause and char in "，；：,;\n" and (
                len(self.buffer.strip()) >= (5 if self.first else 14)
                and not (char == "," and self.buffer[-2].isdigit())
            )
            if char in self.sentence_punct or clause:
                chunk = self._flush()
                if chunk:
                    chunks.append(chunk)
            elif self.early_clause and len(self.buffer.strip()) >= (
                (28 if self.first else 60) if self.buffer.isascii() else (8 if self.first else 22)
            ):
                chunk = self.flush_pending()
                if chunk:
                    chunks.append(chunk)
                elif len(self.buffer) >= self.hard_limit:
                    chunks.append(self._flush_word_safe())
            elif len(self.buffer.strip()) >= self.hard_limit:
                chunk = self._flush_word_safe()
                if chunk:
                    chunks.append(chunk)
        return chunks

    def flush_pending(self) -> str:
        """Release a pronounceable prefix on a stall, never a partial number or Latin word."""
        text = self.buffer.strip()
        if not self.early_clause or len(text) < (6 if self.first else 12):
            return ""
        if text.count("`") % 2 or "://" in text or "[" in text:
            return ""
        if text.endswith(("，", "；", "：", "。", "！", "？")) or (text.endswith(".") and not text[-2].isdigit()):
            return self._flush()
        # Prefer an existing break. For continuous Chinese, keep some lookahead
        # for a natural rhythmic boundary. Leave the rest for the next segment.
        cuts = [m.end() for m in re.finditer(r"\s+|[，、；：]|(?<=[\u3400-\u9fff])(?=[A-Za-z0-9])", text)
                if m.end() >= 5]
        if cuts:
            cut = cuts[-1]
        else:
            cuts = [m.end() for m in re.finditer(r"[\u3400-\u9fff](?=[\u3400-\u9fff])", text)
                    if m.end() >= 5]
            if not cuts:
                return ""
            pauses = [i for i in cuts if text[i-1] in "了呢吧啊嘛后时" and len(text)-i >= 2]
            cut = pauses[-1] if pauses else cuts[-1]
            if not pauses and re.fullmatch(r"[\u3400-\u9fff]+", text):
                if self.delta_boundary in cuts:
                    cut = self.delta_boundary
                else:
                    cut = len(text) if len(text) < 8 else len(text) - 2
        self.buffer = text[cut:].lstrip()
        self.delta_boundary = 0
        self.first = False
        return text[:cut].rstrip()

    def flush(self) -> str:
        return self._flush()

    def reset(self) -> None:
        self.first = True
        self.buffer = ""
        self.delta_boundary = 0

    def _flush(self) -> str:
        value = self.buffer.strip()
        if value:
            self.first = False
        self.buffer = ""
        self.delta_boundary = 0
        return value

    def _flush_word_safe(self) -> str:
        """Force-flush at ``hard_limit`` without splitting a word.

        Back off to the last whitespace so only whole words are emitted and keep
        the trailing partial word in the buffer for the next chunk. If there is
        no whitespace (e.g. CJK text, or a single very long token) fall back to a
        plain flush.
        """
        stripped = self.buffer.strip()
        cut = stripped.rfind(" ")
        if cut <= 0:
            return self._flush()
        head = stripped[:cut].strip()
        self.buffer = stripped[cut + 1:]
        self.delta_boundary = 0
        self.first = False
        return head
