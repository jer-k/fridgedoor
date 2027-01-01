"""Add the 500M schedule adapter to the pinned q4 decoder for a private Vite build."""

import argparse
import hashlib
import json
import os
import re
import shutil
import subprocess
from pathlib import Path
from urllib.request import urlretrieve

import numpy as np
import onnx
from onnx import helper, numpy_helper
from safetensors.numpy import load_file

ROOT = Path(__file__).resolve().parents[2]
BUILD = ROOT / "build"
CACHE = BUILD / "phone-500m"
REVISION = "753c1752602b5e739af7a7fa6947a635051897a3"
DIGESTS = {
    "decoder_model_merged_q4.onnx": "6d64c0fdce1c3515c40a08ff8e398bfbc0b2e961ae46d1b84b91e6a7b269b9d1",
    "embed_tokens_int8.onnx": "f5f14887bf9b756d9fff2e412d474f0b5403e91f33b23460c9411f0ca54d945b",
    "vision_encoder_q4.onnx": "179812d5b1315edbe3e7164ea3d847c52723692e83ac9c770a5234962663fcad",
}


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def weights(name):
    path = CACHE / name
    if not path.exists():
        url = f"https://huggingface.co/HuggingFaceTB/SmolVLM-500M-Instruct/resolve/{REVISION}/onnx/{name}"
        temp = path.with_suffix(".part")
        urlretrieve(url, temp)
        if digest(temp) != DIGESTS[name]:
            raise ValueError(f"Unexpected download for {name}")
        temp.replace(path)
    if digest(path) != DIGESTS[name]:
        raise ValueError(f"Unexpected model file {name}")
    return path


def export_decoder(adapter, destination):
    """Keep quantized projections intact and add 2 * (x @ A) @ B as in MLX."""
    model = onnx.load(weights(destination.name))
    tensors = load_file(adapter)
    graph = model.graph
    nodes = []
    count = 0
    for node in graph.node:
        nodes.append(node)
        match = re.fullmatch(
            r"/model/layers\.(\d+)/attn/([qv]_proj)/MatMul_Q4", node.name
        )
        if not match:
            continue
        layer, proj = match.groups()
        key = f"layers.{layer}.self_attn.{proj}"
        a = tensors.pop(key + ".lora_a")
        b = tensors.pop(key + ".lora_b")
        attrs = {x.name: x.i for x in node.attribute}
        if (
            node.op_type != "MatMulNBits"
            or a.shape != (attrs["K"], 8)
            or b.shape != (8, attrs["N"])
            or not np.isfinite(a).all()
            or not np.isfinite(b).all()
        ):
            raise ValueError(f"Incompatible projection {key}")
        graph.initializer.extend(
            [
                numpy_helper.from_array(a.astype(np.float32), key + ".A"),
                numpy_helper.from_array(b.astype(np.float32) * 2, key + ".B"),
            ]
        )
        original = node.output[0]
        node.output[0] = key + ".base"
        nodes.extend(
            [
                helper.make_node(
                    "MatMul", [node.input[0], key + ".A"], [key + ".rank"]
                ),
                helper.make_node(
                    "MatMul", [key + ".rank", key + ".B"], [key + ".delta"]
                ),
                helper.make_node("Add", [key + ".base", key + ".delta"], [original]),
            ]
        )
        count += 1
    if tensors or count != 64:
        raise ValueError("Expected exactly 64 query and value adapters")
    del graph.node[:]
    graph.node.extend(nodes)
    onnx.save(model, destination)
    print("Exported", count, "projections,", destination.stat().st_size, "bytes")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("adapter", type=Path)
    args = parser.parse_args()
    run = json.loads((args.adapter.parent / "run.json").read_text())
    if run["revision"] != REVISION or run["tiled"]:
        raise ValueError("Expected a 500M single-view run")
    CACHE.mkdir(parents=True, exist_ok=True)
    decoder = CACHE / "export" / "decoder_model_merged_q4.onnx"
    decoder.parent.mkdir(exist_ok=True)
    export_decoder(args.adapter, decoder)
    revision = digest(decoder)
    site = CACHE / "site"
    subprocess.run(
        ["node_modules/.bin/vite", "build", "--base", "/", "--outDir", str(site)],
        cwd=ROOT,
        check=True,
        env={
            **os.environ,
            "VITE_SCAN_DECODER": revision,
            "VITE_SCAN_DECODER_BYTES": str(decoder.stat().st_size),
        },
    )
    folder = site / "model" / revision
    (folder / "onnx").mkdir(parents=True)
    for name in DIGESTS:
        shutil.copyfile(
            decoder if name == decoder.name else weights(name), folder / "onnx" / name
        )
    for path in (BUILD / "smol-base-500m").iterdir():
        if path.suffix in (".json", ".txt"):
            shutil.copyfile(path, folder / path.name)
    print("Private build", site, revision)


if __name__ == "__main__":
    main()
