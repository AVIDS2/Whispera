"""Local acoustic barge-in policy. No transcript or microphone data leaves this layer."""
from collections import deque
from time import perf_counter

import numpy as np


class OverlapGate:
    """Confirm a sustained near-end voice before invalidating an assistant turn."""

    def __init__(self, mode="auto"):
        self.mode = mode
        self.judge = None
        self.last_scores = None
        self.backs = 0
        self.stops = 0
        self.hold = False
        self.peak = 0.
        self.playing = False
        self.duck = False
        self.noise = .001
        self.pending = []
        self.gap = 0
        self.reference = deque()
        self.play_until = 0.
        self.tail = 0.

    def playback(self, active):
        now = perf_counter()
        if active != self.playing and self.judge:
            self.judge.reset()
            self.last_scores = None
        if active and not self.playing:
            # Map the queued PCM to the renderer's actual first scheduled sound.
            if self.reference:
                correction = now - self.reference[0][0]
                self.reference = deque((t+correction, x) for t,x in self.reference)
                self.play_until += correction
        if not active:
            self.tail = now + .2
            self.play_until = now
            self.reference.clear()
        self.playing = active

    def add_reference(self, samples, rate):
        if not len(samples):
            return
        # Keep the 16 kHz playback track in RAM while output is queued.
        x = np.interp(np.arange(0, len(samples), rate/16000), np.arange(len(samples)), samples).astype("f")
        now = perf_counter()
        start = max(now, self.play_until)
        self.reference.append((start, x))
        self.play_until = start + len(samples)/rate
        while self.reference and self.reference[0][0] < now - 2:
            self.reference.popleft()

    def own_frame(self, length, now):
        own = np.zeros(length, dtype="f")
        for start, samples in self.reference:
            dest = length + round((start-now)*16000)
            if dest >= length:
                break
            left, right = max(0,dest), min(length,dest+len(samples))
            if right > left:
                own[left:right] = samples[left-dest:right-dest]
        return own

    def echo(self, frame, now):
        while self.reference and self.reference[0][0] < now - 1.2:
            self.reference.popleft()
        parts = []
        for t, x in self.reference:
            # Compare only audio that could be returning from the speaker.
            # Searching far into queued audio matches unrelated phonemes.
            # Allow 90 ms scheduling skew and up to 550 ms of room delay.
            if t > now + .09:
                break
            left = max(0, round((now - .55 - t)*16000) - len(frame))
            right = min(len(x), round((now + .09 - t)*16000))
            if right > left:
                parts.append(x[left//4*4:right:4])
        if not parts:
            return False
        x = np.concatenate(parts)
        y = frame[::4].copy()
        # Whiten both signals: unrelated vowels with similar pitch otherwise
        # have a high raw correlation even when the words differ.
        y[1:] -= .93*y[:-1]
        y[0] = 0
        x[1:] -= .93*x[:-1]
        if len(x) < len(y):
            return False
        # Sliding normalized correlation is independent of speaker volume.
        energy = np.cumsum(np.r_[0., x*x], dtype=np.float64)
        norm = np.maximum(energy[len(y):] - energy[:-len(y)], 1e-8)
        score = np.correlate(x, y, mode="valid") / np.sqrt(norm * max(float(y@y), 1e-8))
        return np.max(np.abs(score)) >= .76

    def discard(self):
        self.gap = 0
        self.hold = False
        self.peak = 0.
        self.duck = False
        self.pending.clear()

    def filter(self, frame, probability, busy, threshold, now):
        """None passes through, [] withholds, a list commits preserved onset frames."""
        if self.playing and now > self.play_until + 1:
            self.playback(False)
        if self.judge and self.playing and self.mode == "auto":
            self.judge.observe(frame, self.own_frame(len(frame), now), now)
            self.last_scores = self.judge.decision(now)
        else:
            self.last_scores = None
        level = float(np.sqrt(np.mean(frame*frame)))
        if not busy and not self.playing and not self.pending and now >= self.tail:
            if probability < .2:
                self.noise = .96*self.noise + .04*min(.025, level)
            return None
        if self.mode == "full":
            self.discard()
            return None
        if self.mode == "half" or (now < self.tail and not self.pending):
            self.discard()
            return []
        noisy = self.noise > .005
        voiced = probability >= max(threshold, .75 if noisy else .62)
        if not voiced or level < max(.002, self.noise*2.2) or self.echo(frame, now):
            if self.pending and not self.gap:
                self.gap = 1
                self.pending.append(frame)
            else:
                self.discard()
            return []
        self.pending.append(frame)
        self.peak = max(self.peak, level)
        frames = len(self.pending) - self.gap
        self.duck = frames >= 2
        assisted = self.judge is not None and self.playing
        required = 7 if noisy else (6 if assisted else 4)
        # Without the neural judge, a fading syllable can still carry a
        # near-1.0 Silero score. Keep its onset, but wait for renewed energy
        # before taking the floor. Strong sustained speech keeps the fast path.
        if not assisted and not noisy and (probability < .95 or level < .55*self.peak):
            required = 6
        # Only allow the neural model to adjust timing AFTER acoustic,
        # echo and level checks. A model trained on English must never
        # suppress a sustained Chinese interruption indefinitely.
        stop, back = self.last_scores or (0., 0.)
        if back >= .8 and frames >= 2:
            self.hold = True
        if self.hold and stop < .85:
            required = 10
            self.duck = False
            if frames == 4:
                self.backs += 1
            # A sustained second burst can be a real interruption even
            # if the controller labelled its onset as an acknowledgement.
            if frames >= 6 and probability >= .95 and level >= .28*self.peak and not noisy:
                required = 6
        elif stop >= .85:
            required = 6 if noisy else 5
        if frames < required:
            return []
        # Short, falling syllables can retain a high VAD score for several
        # frames after the speaker stops. Do not take the floor on that tail.
        if frames < 10 and level < .20*self.peak:
            self.duck = False
            return []
        if stop >= .85 and frames == required:
            self.stops += 1
        accepted = self.pending[:]
        self.discard()
        return accepted
