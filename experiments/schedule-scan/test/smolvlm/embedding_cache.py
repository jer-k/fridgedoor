"""Persistent, content-addressed storage for frozen SmolVLM prompt embeddings."""

import hashlib
import json
import sqlite3
from importlib.metadata import version
from io import BytesIO

import numpy as np


def fingerprint(base, revision, prompt, preprocessing):
    """Only inputs upstream of the trainable language layers belong in the key."""
    files = {}
    for path in sorted(base.iterdir()):
        if path.is_file() and path.suffix in (".json", ".txt", ".safetensors"):
            with path.open("rb") as source:
                files[path.name] = hashlib.file_digest(source, "sha256").hexdigest()
    settings = {
        "format": "rgb-bfloat16-v1",
        "revision": revision,
        "files": files,
        "prompt": prompt,
        "preprocessing": preprocessing,
        "versions": {
            name: version(name)
            for name in ("mlx", "mlx-vlm", "transformers", "tokenizers", "pillow")
        },
    }
    return hashlib.sha256(json.dumps(settings, sort_keys=True).encode()).hexdigest()


class EmbeddingCache:
    """Store exact bfloat16 bits. Commit complete batches before training on them."""

    def __init__(self, directory, namespace):
        directory.mkdir(parents=True, exist_ok=True)
        self.path = directory / f"{namespace}.sqlite3"
        self.db = sqlite3.connect(self.path, timeout=30)
        self.db.execute(
            "CREATE TABLE IF NOT EXISTS embeddings ("
            "image BLOB PRIMARY KEY, checksum BLOB NOT NULL, features BLOB NOT NULL)"
        )
        self.hits = 0
        self.misses = 0

    def close(self):
        self.db.close()

    def _read(self, key):
        row = self.db.execute(
            "SELECT checksum, features FROM embeddings WHERE image = ?", (key,)
        ).fetchone()
        if row is None:
            return None
        checksum, data = row
        if hashlib.sha256(key + data).digest() != checksum:
            return None
        return np.load(BytesIO(data), allow_pickle=False)

    def batch(self, images, compute):
        """Encode only missing images and restore the caller's order, including repeats."""
        keys = [hashlib.sha256(image).digest() for image in images]
        unique = dict(zip(keys, images, strict=True))
        values = {key: self._read(key) for key in unique}
        missing = [key for key in unique if values[key] is None]
        if missing:
            features = compute([unique[key] for key in missing])
            if (
                features.dtype != np.uint16
                or features.ndim != 3
                or len(features) != len(missing)
            ):
                raise ValueError("Expected a batch of bfloat16 prompt embeddings")
            with self.db:
                for key, feature in zip(missing, features, strict=True):
                    buffer = BytesIO()
                    np.save(buffer, feature, allow_pickle=False)
                    data = buffer.getvalue()
                    self.db.execute(
                        "INSERT OR REPLACE INTO embeddings VALUES (?, ?, ?)",
                        (key, hashlib.sha256(key + data).digest(), data),
                    )
                    values[key] = feature
        self.misses += len(missing)
        self.hits += len(images) - len(missing)
        return np.stack([values[key] for key in keys])
