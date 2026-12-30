"""CPU voice candidates. Loaded in voice-lab/env only, with no cloud credentials."""
from pathlib import Path
import os
import time
import re
import sys
import numpy as np

LAB = Path(__file__).resolve().parents[2] / "jarvis/runtime/voice-lab"


class _EndOfClause(Exception):
    """End a completed prefix before a generative model starts a second take."""


class _ClauseTail:
    def __init__(self, text):
        # Never cut at a pause inside a multi-clause utterance or a number.
        self.single = re.fullmatch(r"([一-鿿]{1,12})[，,。！!？?、；;：:]?", text)
        self.samples = self.last_sound = 0

    def feed(self, pcm):
        if not self.single:
            return
        active = np.flatnonzero(np.abs(pcm) > .004)
        if len(active):
            self.last_sound = self.samples + int(active[-1]) + 1
        self.samples += len(pcm)
        # Only after plausible articulation time and 720 ms of silence.
        # PCM is 24 kHz. Previously emitted packets remain untouched.
        if self.last_sound < len(self.single[1])*2400:
            return
        if self.samples - self.last_sound >= 17280:
            raise _EndOfClause


class _CachedPrompt:
    """Run the fixed reference once and reuse only its immutable prefix keys."""
    def __init__(self, model, prompt):
        self.decode = model.sessions["decode"]
        self.outputs = self.decode.get_outputs()
        # Everything up to the first text token remains identical between requests.
        empty = model.build_voice_clone_request_rows(prompt, [])
        n = len(empty["inputIds"]) - len(model.manifest["prompt_templates"]["assistant_prompt_prefix_token_ids"]) - 1
        self.prefix = np.asarray([empty["inputIds"][:n]],dtype=np.int32)
        past = {entry.name: np.empty((1,0,*entry.shape[2:]),dtype="f")
                for entry in self.decode.get_inputs() if entry.name.startswith(("past_key","past_value"))}
        outputs = self._step(None,self.prefix,0,past)
        self.cache = {o.name.replace("present_", "past_"):x for o,x in zip(self.outputs[1:],outputs[1:])}
        self.cache["past_valid_lengths"] = np.array([n],dtype=np.int32)
        self.n = n

    def get_outputs(self):
        return self.outputs

    def _step(self,names,ids,start,cache):
        end = start + ids.shape[1]
        positions = np.arange(start,end,dtype="f")[None]
        mask = np.arange(end)[None,None,None,:] > positions[:,:,None]
        return self.decode.run(names, dict(cache, input_ids=ids, past_valid_lengths=np.array([start],np.int32),
                                           positions=positions, blocked=mask))

    def run(self, names, feed):
        ids = feed["input_ids"]
        if "past_valid_lengths" in feed:
            return self._step(names,ids,int(feed["past_valid_lengths"][0]),feed)
        if not np.array_equal(ids[:,:self.n], self.prefix):
            raise ValueError("Voice prefix changed")
        return self._step(names,ids[:,self.n:],self.n,self.cache)


class Moss:
    """Stream native frame callbacks. The upstream convenience wrapper collects a whole WAV."""
    def __init__(self, threads=4, voice="Lingyu"):
        sys.path.insert(0, str(LAB/"MOSS-TTS-Nano"))
        import sentencepiece
        from ort_cpu_runtime import OrtCpuRuntime
        class VoiceRuntime(OrtCpuRuntime):
            def _create_sessions(self):
                # Avoid duplicate 400 MB transformer sessions. Voices use pre-
                # encoded prompts and only the fixed sampler and streaming codec.
                graph_root = self.tts_meta_path.parent
                if os.getenv("JARVIS_MOSS_INT8","1")!="0" and (LAB/"cpu-int8/jarvis_text_step.onnx").is_file():
                    graph_root = LAB/"cpu-int8"
                graphs = {
                    "decode": graph_root/"jarvis_text_step.onnx",
                    "local_fixed_sampled_frame": graph_root/self.tts_meta["files"]["local_fixed_sampled_frame"],
                    "codec_decode_step": self.codec_meta_path.parent/self.codec_meta["files"]["decode_step"],
                }
                return {key: self._session(path) for key, path in graphs.items()}
        self.model = VoiceRuntime(LAB, thread_count=threads)
        self.tokenizer = sentencepiece.SentencePieceProcessor(
            model_file=str(LAB/"MOSS-TTS-Nano-100M-ONNX/tokenizer.model"))
        self.prompt = next(x["prompt_audio_codes"] for x in self.model.list_builtin_voices()
                           if x["voice"] == voice)
        graph = _CachedPrompt(self.model,self.prompt)
        self.model.sessions["prefill"] = self.model.sessions["decode"] = graph
        assert self.model.codec_meta["codec_config"]["sample_rate"] == 48000

    def synthesize(self, text, emit):
        model = self.model
        tail = _ClauseTail(text)
        if tail.single and text.endswith(("，", ",")):
            text = text[:-1] + "。"
        ids = self.tokenizer.encode(text, out_type=int)
        model.manifest["generation_defaults"]["max_new_frames"] = min(375, 30 + len(text)*9)
        rows = model.build_voice_clone_request_rows(self.prompt, ids)
        frames = []
        codec = model.codec_streaming_session
        sent = 0
        began = None

        def decode():
            nonlocal sent, began
            samples = codec.run_frames(frames)
            frames.clear()
            if samples is not None and samples[1] > 0:
                stereo, n = samples
                pcm = stereo[0, :, :n].mean(axis=0)
                mono = (pcm[0::2] + pcm[1::2]) * .5
                tail.feed(mono)
                emit(mono)
                if began is None:
                    began = time.monotonic()
                sent += n

        def on_frame(_, index, frame):
            frames.append(frame)
            # Decode one frame while playback is catching up. Batching the
            # second packet by four causes a gap after the very first 80 ms.
            lead = sent/48000 - (time.monotonic()-began) if began else 0
            if len(frames) >= (4 if lead>.4 else 2 if lead>.18 else 1):
                decode()

        codec.reset()
        try:
            model.generate_audio_frames(rows, on_frame=on_frame)
            if frames:
                decode()
        except _EndOfClause:
            pass
        finally:
            codec.reset()


class M5:
    def __init__(self, threads=4):
        sys.path.insert(0, str(LAB/"M5-TTS"))
        import infer_onnx
        import text_normalization
        # Native Windows lacks the Linux pynini wheels. The adapter receives
        # normalized Chinese from the Windows frontend, not the training TN.
        text_normalization.normalize_text = lambda text, **kw: text
        self.model = infer_onnx.M5Onnx(str(LAB/"M5-TTS-50M-ONNX"), threads=threads, local_files_only=True)
        self.prompt = str(LAB/"M5-TTS/assets/aslp_default_voice.wav")
        reference = infer_onnx.read_reference(self.prompt)
        codes = self.model.encode_reference(reference)
        self.model.encode_reference = lambda audio: codes
        del self.model.sessions["codec_encoder"]

    def synthesize(self, text, emit):
        for part in self.model.generate(text, self.prompt, "猪携带该疾病，然后通过蚊子传染给人类。",
                                        stream=True, first_frames=2, chunk_frames=4,
                                        max_frames=min(450, 30+9*len(text))):
            emit(part)


class Pocket:
    """Chinese 6-layer distilled model with public Mimi decoder, no reference recording."""
    def __init__(self, threads=4):
        import torch
        from pypinyin import lazy_pinyin, Style
        self.pinyin = lambda s: lazy_pinyin(s, style=Style.TONE3, neutral_tone_with_five=True)
        torch.set_num_threads(threads)
        root = LAB/"pocket-tts-zh-train"
        sys.path.insert(0, str(root))
        import yaml
        from training.args import _from_dict, TrainArgs
        from training.modules.builders import build_models
        from pocket_tts.modules.stateful_module import init_states
        self.init_states = init_states
        base = LAB/"pocket-tts-zh"
        cfg = yaml.safe_load((base/"configs/infer_v2_6l.yaml").read_text(encoding="utf-8"))
        cfg["distill_cfg_coef"] = 0.0  # inference consumes student weights only
        args = _from_dict(TrainArgs, cfg)
        args.model_config = str(root/args.model_config)
        args.model_overrides.update({
            "weights_path": str(LAB/"pocket-tts-without-voice-cloning/languages/english/model.safetensors"),
            "flow_lm.lookup_table.tokenizer_path": str(base/"tokenizer/tokenizer.model"),
        })
        self.model, self.mimi, _ = build_models(args)
        ckpt = torch.load(base/"weights/v2_6l_80k.pt", map_location="cpu", weights_only=True)
        self.model.load_state_dict(ckpt["model"], strict=True)
        self.model.eval()
        # Seed a consistent speaker from synthetic, unconditioned latents.
        # No voice encoder or external speaker recording is needed.
        with torch.inference_mode():
            torch.manual_seed(42)
            tokens = torch.tensor(self.model.flow_lm.conditioner.tokenizer.encode(
                "jin1 tian1 de5 tian1 qi4 zhen1 hao3"), dtype=torch.long)
            empty = torch.empty(0, self.model.flow_lm.speaker_proj_weight.shape[-1])
            self.voice = self.model.generate([tokens],[empty],temp=.3,eos_threshold=-2.,
                                             eos_countdown=3,max_frames=32)[0]

    def synthesize(self, text, emit):
        import torch
        text = " ".join(re.findall(r"[a-z]+[0-5]?", " ".join(self.pinyin(text)).lower()))
        if not text:
            return
        with torch.inference_mode():
            tokens = torch.tensor(self.model.flow_lm.conditioner.tokenizer.encode(text), dtype=torch.long)
            latent = self.model.generate([tokens], [self.voice], temp=.3, cfg_coef=1.,
                                         eos_threshold=-2., eos_countdown=3,
                                         max_frames=min(240, 12+len(text.split())*5))[0]
            ratio = round(self.mimi.encoder_frame_rate / self.mimi.frame_rate)
            states = self.init_states(self.mimi, 1, (len(latent)+8)*ratio)
            for block in latent.split(4):
                emit(self.mimi.decode_from_latent(block[None], states)[0, 0].float().numpy())


ENGINES = {"moss": Moss, "m5": M5, "pocket": Pocket}
