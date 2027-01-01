"""Read only the prepared images and opaque IDs. Score predictions separately."""

import argparse
import json
from pathlib import Path

import mlx.core as mx
from finetune import BUILD, encode, generate, load_base, setup
from mlx.utils import tree_flatten


def run(split, adapter, base):
    directory = BUILD / "real" / split
    inputs = json.loads((directory / "inputs.json").read_text())
    mx.set_cache_limit(512 * 1024 * 1024)
    if base:
        model, processor = load_base(True, base)
        name = "smol-base-" + base
    else:
        metadata = adapter.parent / "run.json"
        settings = json.loads(metadata.read_text()) if metadata.exists() else {
            "size": "256m", "tiled": True
        }
        model, processor = setup(settings["tiled"], settings["size"])
        lm = model.language_model
        weights = mx.load(str(adapter))
        if set(weights) != set(dict(tree_flatten(lm.trainable_parameters()))):
            raise ValueError("Adapter does not match this model")
        lm.load_weights(list(weights.items()), strict=False)
        name = adapter.parent.name + "-" + adapter.stem
    lm = model.language_model
    lm.eval()
    results = {}
    for i in range(0, len(inputs), 8):
        rows = inputs[i : i + 8]
        prompts = encode(model, processor, rows, directory)
        texts = generate(lm, processor.tokenizer, prompts, max_tokens=1024)
        for row, text in zip(rows, texts, strict=True):
            results[row["id"]] = text
    path = directory / f"{name}-raw.json"
    path.write_text(json.dumps(results, indent=2))
    print(f"Saved {len(results)} predictions to {path}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("split", choices=["dev", "test"])
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("adapter", type=Path, nargs="?")
    mode.add_argument("--base", choices=["256m", "500m"])
    args = parser.parse_args()
    run(args.split, args.adapter, args.base)
