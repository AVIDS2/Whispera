"""Private binary stdout, incremental JSON-lines input. Run only from cosy_client."""
import json
import os
from pathlib import Path
import sys
from queue import Queue
from threading import Thread


def read_input(messages):
    try:
        for line in os.fdopen(os.dup(sys.stdin.fileno()), "rb"):
            messages.put(json.loads(line))
    finally:
        # An interrupted turn or closed parent must also stop in-flight kernels.
        os._exit(0)


def pieces(messages, first, pending):
    # Bound the upstream cumulative mel cache for long replies. Keep feeding
    # incremental text even if the model hasn't finished the previous hop.
    length = 0
    value = first
    while value is not None:
        for i, char in enumerate(value):
            length += 1
            if length >= 48 or (length >= 24 and char in "。！？!?；\n"):
                remainder = value[i+1:]
                if remainder:
                    pending.append(remainder)
                yield value[:i+1]
                return
        if value:
            yield value
        value = messages.get()
    pending.append(None)


def main():
    output = sys.__stdout__.buffer
    sys.stdout = sys.stderr
    root = Path.cwd()
    src = root / "cosy-src"
    sys.path[:0] = [str(src), str(src / "third_party/Matcha-TTS")]
    os.environ.update(HF_HUB_OFFLINE="1", TRANSFORMERS_OFFLINE="1", TOKENIZERS_PARALLELISM="false")
    import torch
    from cosyvoice.cli.cosyvoice import AutoModel
    torch.set_num_threads(4)
    device = torch.cuda.is_available() and os.getenv("COSY_CPU") != "1"
    if not device:
        # The pinned upstream loader duplicates gigabytes of model weights.
        # This worker owns its process and does not change the upstream checkout.
        from cosyvoice.cli.model import CosyVoice3Model
        def load_cpu(self, llm_model, flow_model, hift_model):
            for module, file in ((self.llm, llm_model), (self.flow, flow_model), (self.hift, hift_model)):
                params = torch.load(file, weights_only=True, map_location="cpu", mmap=True)
                if module is self.hift:
                    params = {k.replace("generator.", ""): v for k, v in params.items()}
                module.load_state_dict(params, strict=True, assign=True)
                module.eval()
        CosyVoice3Model.load = load_cpu
    model = AutoModel(model_dir=str(root / "cosy-inference"), fp16=device)
    if model.sample_rate != 24000:
        raise ValueError("Unexpected CosyVoice sample rate")
    prompt = str(src / "asset/zero_shot_prompt.wav")
    initial_hop = model.model.token_hop_len
    # Extract the fixed speaker once. Subsequent style changes only tokenize
    # the instruction. Drop two large ONNX sessions before decoding the first turn.
    model.add_zero_shot_spk("You are a helpful assistant.<|endofprompt|>", prompt, "demo")
    model.frontend.speech_tokenizer_session = None
    model.frontend.campplus_session = None
    messages = Queue()
    Thread(target=read_input, args=(messages,), daemon=True).start()
    output.write(b"ready\n")
    output.flush()

    while True:
        instruction = "You are a helpful assistant. " + messages.get() + "<|endofprompt|>"
        # CosyVoice increases hop size during a long answer. Reset it for the
        # next turn and reuse only the fixed, bundled demo prompt features.
        speaker = model.frontend.spk2info["demo"]
        speaker["prompt_text"], speaker["prompt_text_len"] = model.frontend._extract_text_token(instruction)
        pending = []
        while (first := pending.pop() if pending else messages.get()) is not None:
            model.model.token_hop_len = initial_hop
            inputs = pieces(messages, first, pending)
            for result in model.inference_instruct2(inputs, instruction, prompt,
                                                   zero_shot_spk_id="demo", stream=True, text_frontend=False):
                data = result["tts_speech"].detach().cpu().float().numpy().astype("<f4").tobytes()
                if data:
                    output.write(len(data).to_bytes(4, "big") + data)
                    output.flush()
        output.write(bytes(4))
        output.flush()


if __name__ == "__main__":
    main()
