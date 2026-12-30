"""Persist the exact dynamic INT8 weights used by the CPU worker, without pickle."""
import hashlib
import json
from pathlib import Path

REVISION = "578bf707da5541e36c93994861966920c0b52aae"
SOURCE = {"controller": "b3db116d71d645410abaa5357dbc0fea319b63458d54fbee2994228c87b7722c",
          "encoder": "8be66a92e105b0903dd6fc10f03f09df8aa0dc46e511aed986baa5aaf2394bc9"}
NAME = "turn-int8-v1.safetensors"


def digest(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def verified(root):
    path = root / NAME
    try:
        manifest = json.loads(path.with_suffix(".json").read_text())
        return (manifest["revision"] == REVISION and manifest["source"] == SOURCE and
                path.is_file() and digest(path) == manifest["sha256"])
    except (OSError, ValueError, KeyError, TypeError):
        return False


def build(root, model):
    import torch
    from safetensors.torch import save_file
    for name, expected in SOURCE.items():
        if digest(root / "checkpoints" / (name + ".safetensors")) != expected:
            raise ValueError("Unexpected upstream checkpoint")
    tensors = {}
    for prefix, module in (("encoder", model.encoder), ("ctl", model.ctl)):
        for name, value in module.state_dict().items():
            if "._packed_params." not in name and isinstance(value, torch.Tensor):
                tensors[prefix+"."+name] = value.contiguous()
        for name, layer in module.named_modules():
            if not isinstance(layer, torch.ao.nn.quantized.dynamic.Linear):
                continue
            key = prefix+"."+name
            weight = layer.weight()
            tensors[key+".int8"] = weight.int_repr()
            tensors[key+".scale64"] = torch.tensor([weight.q_scale(), weight.q_zero_point()], dtype=torch.float64)
            tensors[key+".bias"] = layer.bias().detach()
    path = root / NAME
    tmp = path.with_suffix(".building")
    save_file(tensors, str(tmp))
    info = dict(revision=REVISION, source=SOURCE, sha256=digest(tmp))
    tmp.replace(path)
    tmp.write_text(json.dumps(info), encoding="ascii")
    tmp.replace(path.with_suffix(".json"))


def load_compact(root):
    import torch
    from safetensors.torch import load_file
    from controller.runtime import DuplexController
    from controller.encoder.student import StudentEncoder
    from controller.model.model import Controller
    tensors = load_file(str(root / NAME))
    model = DuplexController.__new__(DuplexController)
    model.device = torch.device("cpu")
    for prefix, cls, cfg in (("encoder", StudentEncoder, "encoder"), ("ctl", Controller, "controller")):
        config = json.loads((root / "checkpoints" / (cfg+".json")).read_text())["cfg"]
        with torch.device("meta"):
            module = cls(**config)
        state = {}
        for name in module.state_dict():
            key = prefix+"."+name
            if key in tensors:
                state[name] = tensors[key]
        missing = set(module.load_state_dict(state, strict=False, assign=True).missing_keys)
        for name, layer in list(module.tf.named_modules()):
            if not isinstance(layer, torch.nn.Linear):
                continue
            key = prefix+".tf."+name
            raw = tensors[key+".int8"]
            scale, zero = tensors[key+".scale64"].tolist()
            # Integer codes and the original scale are preserved exactly.
            w = torch.quantize_per_tensor((raw.float()-zero)*scale, scale, int(zero), torch.qint8)
            if not torch.equal(raw, w.int_repr()):
                raise ValueError("INT8 weights changed on reload")
            packed = torch.ao.nn.quantized.dynamic.Linear(layer.in_features, layer.out_features)
            packed.set_weight_bias(w, tensors[key+".bias"])
            parent, attr = name.rsplit(".", 1)
            setattr(module.tf.get_submodule(parent), attr, packed)
            missing.remove("tf."+name+".weight")
        if missing:
            raise ValueError("Incomplete controller")
        setattr(model, prefix, module.eval())
    return model
