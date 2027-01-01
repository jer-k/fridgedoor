"""Fine-tune the browser experiment's SmolVLM revision on Apple silicon."""

import argparse
import json
import math
import random
from contextlib import closing
from io import BytesIO
from pathlib import Path
from time import perf_counter

import mlx.core as mx
import mlx.optimizers as optim
import numpy as np
from embedding_cache import EmbeddingCache, fingerprint
from huggingface_hub import snapshot_download
from mlx import nn
from mlx.utils import tree_flatten
from mlx_vlm import load
from mlx_vlm.models.cache import KVCache
from mlx_vlm.trainer.peft.lora_layers import LoRALinear
from PIL import Image

BUILD = Path(__file__).resolve().parents[2] / "build"
DATA = BUILD / "dataset"
BASE = BUILD / "smol-base"
HARD = BUILD / "dataset-hard"
MAX_ANSWER = 320
REVISION = "d039ab0d4b9311b617e8ffec1d06c8464364aeb3"
PROMPT = (
    "Read this schedule. List only active events, skipping canceled events. "
    "Write one line per event in the format YYYY-MM-DD Title."
)


def base_spec(size):
    if size == "500m":
        folder = BUILD / "smol-base-500m"
        repo = "HuggingFaceTB/SmolVLM-500M-Instruct"
        revision = "753c1752602b5e739af7a7fa6947a635051897a3"
    elif size == "256m":
        folder = BASE
        repo = "HuggingFaceTB/SmolVLM-256M-Instruct"
        revision = REVISION
    else:
        raise ValueError("Unknown SmolVLM size")
    return folder, repo, revision


def load_base(tiled, size):
    folder, repo, revision = base_spec(size)
    if not all(
        (folder / name).exists()
        for name in (
            "model.safetensors",
            "config.json",
            "tokenizer.json",
            "preprocessor_config.json",
            "processor_config.json",
            "chat_template.json",
            "tokenizer_config.json",
        )
    ):
        snapshot_download(
            repo,
            revision=revision,
            local_dir=folder,
            allow_patterns=["*.json", "merges.txt", "model.safetensors"],
            ignore_patterns=["onnx/*"],
        )
    model, processor = load(str(folder))
    processor.image_processor.do_image_splitting = tiled
    processor.image_processor.size = (
        {"height": 1024, "width": 1024} if tiled else {"longest_edge": 512}
    )
    model.freeze()
    return model, processor


def setup(tiled=False, size="256m"):
    model, processor = load_base(tiled, size)
    for layer in model.layers:
        attn = layer.self_attn
        for name in ("q_proj", "v_proj"):
            setattr(
                attn, name, LoRALinear.from_base(getattr(attn, name), r=8, scale=2.0)
            )
    weights = dict(tree_flatten(model.trainable_parameters()))
    if not weights or any(not key.endswith(("lora_a", "lora_b")) for key in weights):
        raise RuntimeError("Expected only LoRA parameters to be trainable")
    print(
        mx.device_info()["device_name"],
        size, "tiled" if tiled else "overview",
        sum(w.size for w in weights.values()),
        "trainable",
    )
    return model, processor


def read_split(split, root=DATA):
    return [
        json.loads(line) for line in (root / f"{split}.jsonl").read_text().splitlines()
    ]


def rendered_prompt(processor):
    content = [{"type": "image"}, {"type": "text", "text": PROMPT}]
    return processor.tokenizer.apply_chat_template(
        [{"role": "user", "content": content}],
        tokenize=False,
        add_generation_prompt=True,
    )


def encode(model, processor, rows, root=DATA):
    return encode_images(model, processor, [root / row["image"] for row in rows])


def encode_images(model, processor, sources):
    """The frozen image encoder and prompt embeddings are shared by all epochs."""
    start = perf_counter()
    prompt = rendered_prompt(processor)
    batches = []
    tiled = processor.image_processor.do_image_splitting
    batch_size = 4 if tiled else 8
    for i in range(0, len(sources), batch_size):
        images = []
        for source in sources[i : i + batch_size]:
            with Image.open(source) as image:
                images.append(image.convert("RGB"))
        inputs = processor(
            text=[prompt] * len(images),
            images=[[im] for im in images],
            return_tensors="np",
        )
        if tiled and inputs["pixel_values"].shape[1:] != (5, 3, 512, 512):
            raise ValueError("Expected four 512px tiles and the full-page view")
        features = model.get_input_embeddings(
            mx.array(inputs["input_ids"]),
            mx.array(inputs["pixel_values"]).astype(mx.bfloat16),
            pixel_attention_mask=mx.array(inputs["pixel_attention_mask"]),
        ).inputs_embeds
        mx.eval(features)
        batches.append(features)
        if i == 0 or (i + batch_size) % 200 == 0 or i + len(images) == len(sources):
            print(
                "encoded", i + len(images), "in", round(perf_counter() - start, 2), "s"
            )
    return mx.concatenate(batches)


def training_prompts(model, processor, cache, paths):
    """Hash and decode the same image bytes, independently of labels and row order."""

    def compute(images):
        features = encode_images(model, processor, [BytesIO(image) for image in images])
        if features.dtype != mx.bfloat16:
            raise ValueError("Expected bfloat16 prompts")
        return np.asarray(features.view(mx.uint16))

    bits = cache.batch([path.read_bytes() for path in paths], compute)
    return mx.array(bits).view(mx.bfloat16)


def targets(tokenizer, rows, limit=MAX_ANSWER):
    answers = []
    for row in rows:
        lines = [event["date"] + " " + event["title"] for event in row["events"]]
        ids = tokenizer.encode(" " + "\n".join(lines), add_special_tokens=False)
        answers.append(ids + [tokenizer.eos_token_id])
    length = max(map(len, answers))
    print("longest target", length, "tokens, limit", limit)
    if length > limit:
        raise ValueError("Training answer exceeds the token limit")
    return mx.array([row + [0] * (length - len(row)) for row in answers]), mx.array(
        list(map(len, answers))
    )


def loss_fn(lm, prompts, tokens, lengths):
    """Predict each answer token from its prefix, ignoring prompt and padding."""
    embeddings = mx.concatenate([prompts, lm.embed_tokens(tokens[:, :-1])], axis=1)
    logits = lm(None, inputs_embeds=embeddings).logits[:, prompts.shape[1] - 1 :]
    loss = nn.losses.cross_entropy(logits.astype(mx.float32), tokens)
    valid = mx.arange(tokens.shape[1]) < lengths[:, None]
    return (loss * valid).sum() / valid.sum()


def train_chunk(lm, optimizer, prompts, answers, lengths):
    grad_fn = nn.value_and_grad(lm, loss_fn)
    start = perf_counter()
    losses = []
    for i in range(0, len(prompts), 4):
        sizes = lengths[i : i + 4]
        width = ((sizes.max().item() + 31) // 32) * 32
        loss, grads = grad_fn(lm, prompts[i : i + 4], answers[i : i + 4, :width], sizes)
        optimizer.update(lm, grads)
        mx.eval(loss, lm.trainable_parameters(), optimizer.state)
        if not math.isfinite(loss.item()):
            raise RuntimeError("Non-finite training loss")
        losses.append(loss.item())
        done = min(i + 4, len(prompts))
        if done in (4, 40) or done % 200 == 0 or done == len(prompts):
            print(
                "trained",
                done,
                "in",
                round(perf_counter() - start, 2),
                "s, loss",
                round(sum(losses[-50:]) / len(losses[-50:]), 4),
                "peak GB",
                round(mx.get_peak_memory() / 1e9, 2),
            )
    return sum(losses) / len(losses)


def generate(lm, tokenizer, prompts, max_tokens=MAX_ANSWER):
    """Greedy decoding from image and prompt only, with independent end tokens."""
    cache = [KVCache() for _ in lm.layers]
    logits = lm(None, inputs_embeds=prompts, cache=cache).logits
    done = mx.zeros((len(prompts),), dtype=mx.bool_)
    outputs = []
    for _ in range(max_tokens):
        token = mx.argmax(logits[:, -1, :], axis=-1)
        done = done | (token == tokenizer.eos_token_id)
        outputs.append(token)
        if mx.all(done).item():
            break
        logits = lm(token[:, None], cache=cache).logits
    for tokens in mx.stack(outputs, axis=1).tolist():
        if tokenizer.eos_token_id in tokens:
            tokens = tokens[: tokens.index(tokenizer.eos_token_id)]
        yield tokenizer.decode(tokens, skip_special_tokens=True).strip()


def predict(lm, tokenizer, rows, prompts, name, output):
    start = perf_counter()
    raw = {}
    lm.eval()
    for i in range(0, len(rows), 16):
        texts = generate(lm, tokenizer, prompts[i : i + 16])
        for row, text in zip(rows[i : i + 16], texts, strict=True):
            raw[row["id"]] = text
    (output / f"{name}.json").write_text(json.dumps(raw, indent=2))
    print(
        name,
        "generated",
        len(raw),
        "in",
        round(perf_counter() - start, 2),
        "s",
        next(iter(raw.values()))[:160],
    )


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--expanded",
        action="store_true",
        help="Train on dataset-10k and save to smol-lora-10k",
    )
    parser.add_argument(
        "--tiled",
        action="store_true",
        help="Use 1024px schedules with four tiles and an overview on the expanded dataset",
    )
    parser.add_argument(
        "--mixed",
        action="store_true",
        help="Mix the expanded and hard training sets at 1024px",
    )
    parser.add_argument(
        "--documents",
        action="store_true",
        help="Mix the expanded, hard and document training sets at 1024px",
    )
    parser.add_argument(
        "--dense",
        action="store_true",
        help="Mix all four synthetic training sets at 1024px with longer answers",
    )
    parser.add_argument(
        "--phone-500m",
        action="store_true",
        help="Train SmolVLM-500M on all four synthetic sets with one 512px view",
    )
    parser.add_argument(
        "--challenge",
        action="store_true",
        help="Evaluate only on the separate hard examples",
    )
    parser.add_argument("--epochs", type=int, default=3)
    parser.add_argument(
        "--test",
        action="store_true",
        help="Use the held-out images for evaluation only",
    )
    modes = parser.add_mutually_exclusive_group()
    modes.add_argument(
        "--base", action="store_true", help="Evaluate the unchanged base model"
    )
    modes.add_argument(
        "--evaluate", type=Path, help="Reload an adapter for evaluation only"
    )
    args = parser.parse_args()
    if args.phone_500m and args.tiled:
        parser.error("--phone-500m requires a single 512px view")
    size = "500m" if args.phone_500m else "256m"
    if args.phone_500m:
        args.dense = True
    if args.dense:
        args.documents = True
    if args.documents:
        args.mixed = True
    if args.mixed:
        args.expanded = True
        args.tiled = not args.phone_500m
    if args.challenge and (args.test or not (args.evaluate or args.base)):
        parser.error("--challenge requires --evaluate or --base and excludes --test")
    if args.tiled and not args.expanded:
        parser.error("--tiled requires --expanded")
    if args.test and not (args.base or args.evaluate):
        parser.error("--test requires --evaluate or --base")
    if args.epochs < 1:
        parser.error("--epochs must be positive")
    mx.random.seed(42)
    rng = random.Random(42)
    output = BUILD / ("smol-lora-10k" if args.expanded else "smol-lora")
    if args.tiled:
        output = BUILD / "smol-lora-10k-1024"
    if args.tiled or args.phone_500m:
        mx.set_cache_limit(512 * 1024 * 1024)
    if args.mixed:
        output = BUILD / "smol-lora-20k-1024"
    if args.documents:
        output = BUILD / "smol-lora-30k-1024"
    if args.dense:
        output = BUILD / "smol-lora-40k-1024"
    if args.phone_500m:
        output = BUILD / "smol-lora-500m-40k-512"
    output.mkdir(parents=True, exist_ok=True)
    start = perf_counter()
    model, processor = setup(args.tiled, size)
    lm = model.language_model
    prefix = "test-" if args.test else ""
    validation = read_split("test" if args.test else "validation")
    if args.challenge:
        prefix = "challenge-"
        validation = read_split("challenge", HARD)
    valid_prompts = encode(
        model, processor, validation, HARD if args.challenge else DATA
    )
    print(prefix or "validation", "prompt shape", valid_prompts.shape)
    if args.base:
        predict(
            lm, processor.tokenizer, validation, valid_prompts, prefix + "base", output
        )
        return
    if args.evaluate:
        weights = mx.load(str(args.evaluate))
        if set(weights) != set(dict(tree_flatten(lm.trainable_parameters()))):
            raise ValueError("Adapter does not match this model")
        lm.load_weights(list(weights.items()), strict=False)
        predict(
            lm,
            processor.tokenizer,
            validation,
            valid_prompts,
            prefix + "reloaded",
            output,
        )
        return

    root = BUILD / "dataset-10k" if args.expanded else DATA
    folders = [root]
    if args.mixed:
        folders.append(HARD)
    if args.documents:
        folders.append(BUILD / "dataset-documents")
    if args.dense:
        folders.append(BUILD / "dataset-dense")
    training = []
    for folder in folders:
        rows = read_split("train", folder)
        if args.expanded and len(rows) != 10000:
            raise ValueError(f"Expected 10,000 training schedules in {folder}")
        training.extend(
            {"image": folder / row["image"], "events": row["events"]} for row in rows
        )
        del rows
    print(len(training), "schedules,", args.epochs, "epochs, output", output)
    if args.expanded:
        rng.shuffle(training)
    answers, lengths = targets(
        processor.tokenizer, training, 640 if args.dense else MAX_ANSWER
    )
    optimizer = optim.AdamW(learning_rate=2e-4, weight_decay=0.01)
    order = list(range(len(training)))
    chunk_size = 100 if args.tiled or args.phone_500m else 400
    folder, repo, revision = base_spec(size)
    (output / "run.json").write_text(json.dumps({
        "size": size, "repo": repo, "revision": revision, "tiled": args.tiled,
        "epochs": args.epochs, "examples": len(training), "seed": 42,
        "datasets": [root.name for root in folders],
    }, indent=2))
    namespace = fingerprint(
        folder, revision, rendered_prompt(processor), processor.image_processor.to_dict()
    )
    with closing(EmbeddingCache(BUILD / "smol-embeddings", namespace)) as cache:
        print("training embedding cache", cache.path)
        for epoch in range(1, args.epochs + 1):
            lm.train()
            print("starting epoch", epoch)
            if epoch > 1 or not args.expanded:
                rng.shuffle(order)
            total_loss = 0.0
            for i in range(0, len(order), chunk_size):
                indices = order[i : i + chunk_size]
                paths = [training[j]["image"] for j in indices]
                features = training_prompts(model, processor, cache, paths)
                idx = mx.array(indices)
                chunk_loss = train_chunk(
                    lm, optimizer, features, answers[idx], lengths[idx]
                )
                total_loss += chunk_loss * len(indices)
                print(
                    "epoch",
                    epoch,
                    "trained",
                    i + len(indices),
                    "of",
                    len(order),
                    "elapsed",
                    round(perf_counter() - start, 1),
                    "s",
                    "cache hits",
                    cache.hits,
                    "misses",
                    cache.misses,
                )
            name = f"epoch-{epoch}"
            mx.save_safetensors(
                str(output / f"{name}.safetensors"),
                dict(tree_flatten(lm.trainable_parameters())),
            )
            print(name, "mean training loss", round(total_loss / len(order), 4))
            predict(lm, processor.tokenizer, validation, valid_prompts, name, output)
    print("finished in", round(perf_counter() - start, 2), "s")


if __name__ == "__main__":
    main()
