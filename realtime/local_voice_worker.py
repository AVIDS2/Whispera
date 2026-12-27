"""One model per process. A reader can cancel even while ONNX is decoding."""
import json
import os
import sys
import struct
from queue import Queue
from threading import Thread

import numpy as np
from local_engines import ENGINES


class Interrupted(Exception):
    pass


def main():
    output = sys.__stdout__.buffer
    sys.stdout = sys.stderr
    model = ENGINES[sys.argv[1]]()
    jobs = Queue()
    cancelled = set()

    def reader():
        try:
            for line in sys.stdin.buffer:
                turn, action, data = json.loads(line)
                if action == "cancel":
                    cancelled.add(turn)
                jobs.put((turn, action, data))
        finally:
            os._exit(0)

    Thread(target=reader, daemon=True).start()
    output.write(b"ready\n")
    output.flush()
    while True:
        turn, action, data = jobs.get()
        if action == "cancel":
            cancelled.discard(turn)
            continue
        if turn in cancelled:
            continue

        def emit(pcm):
            if turn in cancelled:
                raise Interrupted
            block = np.asarray(pcm, dtype="<f4").reshape(-1)
            if len(block):
                output.write(struct.pack(">II", turn, block.nbytes))
                output.write(block.tobytes())
                output.flush()

        if action == "end":
            output.write(struct.pack(">II", turn, 0))
            output.flush()
        elif action == "text":
            try:
                model.synthesize(data, emit)
            except Interrupted:
                continue


if __name__ == "__main__":
    main()
