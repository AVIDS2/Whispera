"""RightNow's two-track controller in a private CPU process. No network or transcript."""
from pathlib import Path
import os
import sys
import numpy as np

ROOT = Path(__file__).resolve().parents[2] / "jarvis/runtime/voice-lab/duplex-v0"
FRAME = 1280


def load(quantize=False, threads=3, *, original=False):
    import torch
    torch.set_num_threads(threads)
    sys.path.insert(0, str(ROOT))
    from controller.runtime import DuplexController
    from duplex.spec import LABELS
    if LABELS != ["WAIT", "START", "STOP", "BACKCHANNEL"]:
        raise RuntimeError("unexpected controller labels")
    ck = ROOT/"checkpoints"
    if quantize and not original:
        if __package__:
            from .turn_pack import verified, load_compact
        else:
            from turn_pack import verified, load_compact
        if verified(ROOT):
            return load_compact(ROOT)
    if not (ck/"controller.safetensors").is_file():
        raise RuntimeError("Run setup-local-voice.ps1 -KeepFullTurn to restore original weights")
    model = DuplexController(ck/"encoder.safetensors", ck/"controller.safetensors", device="cpu")
    if quantize:
        # Leave the input projections in float. The encoder uses their
        # dtype for its spectrogram and the controller concatenates both tracks.
        for part in (model.encoder.tf, model.ctl.tf):
            torch.ao.quantization.quantize_dynamic(part, {torch.nn.Linear}, dtype=torch.qint8, inplace=True)
    return model


def main():
    output = sys.__stdout__.buffer
    sys.stdout = sys.stderr
    model = load(quantize=os.getenv("JARVIS_TURN_PRECISION", "int8") != "fp32")
    warm = model.new_session()
    for _ in range(3):
        model.step(warm, np.zeros(FRAME, "f"), np.zeros(FRAME, "f"))
    output.write(b"ready\n")
    output.flush()
    session = None
    while True:
        frame = sys.stdin.buffer.read(1+2*FRAME*4)
        if len(frame) != 1+2*FRAME*4:
            return
        if frame[0] or session is None:
            session = model.new_session()
        mic, assistant = np.frombuffer(frame[1:], dtype="<f4").reshape(2,FRAME)
        probs = model.step(session, mic, assistant)
        output.write(np.asarray(probs, dtype="<f4").tobytes())
        output.flush()


if __name__ == "__main__":
    if sys.argv[1:] == ["--check-pack"]:
        from turn_pack import verified
        if not verified(ROOT):
            raise RuntimeError("Missing or invalid compact controller")
        model = load(True)
        state = model.new_session()
        for _ in range(3):
            result = model.step(state, np.zeros(FRAME, "f"), np.zeros(FRAME, "f"))
            if result.shape != (4,) or not np.isfinite(result).all():
                raise RuntimeError("Invalid controller probabilities")
    elif sys.argv[1:] == ["--pack"]:
        from turn_pack import build, verified
        if not verified(ROOT):
            build(ROOT, load(True, original=True))
    else:
        main()
