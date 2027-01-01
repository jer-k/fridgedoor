"""Exercise the training cache without running a model or downloading weights."""

import sqlite3
import unittest
from contextlib import closing
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import Mock

import numpy as np
from embedding_cache import EmbeddingCache, fingerprint


def encode(images):
    return np.array([[[image[0], 0xFFFF, 0x8000]] for image in images], dtype=np.uint16)


class EmbeddingCacheTest(unittest.TestCase):
    def setUp(self):
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)

    def cache(self):
        return closing(EmbeddingCache(self.root, "test"))

    def test_reopen_shuffled_with_repeated_and_changed_images(self):
        with self.cache() as cache:
            cache.batch([b"a", b"b"], encode)
        with self.cache() as cache:
            compute = Mock(wraps=encode)
            images = [b"b", b"c", b"a", b"c"]
            np.testing.assert_array_equal(cache.batch(images, compute), encode(images))
            compute.assert_called_once_with([b"c"])
            self.assertEqual((cache.hits, cache.misses), (3, 1))

    def test_repair_only_corrupt_entries(self):
        with self.cache() as cache:
            cache.batch([b"a"], encode)
            with cache.db:
                cache.db.execute(
                    "UPDATE embeddings SET features = zeroblob(length(features))"
                )
            cache.batch([b"b"], encode)
        with self.cache() as cache:
            compute = Mock(wraps=encode)
            images = [b"a", b"b"]
            np.testing.assert_array_equal(cache.batch(images, compute), encode(images))
            compute.assert_called_once_with([b"a"])

    def test_failed_batch_preserves_previous_commit(self):
        with self.cache() as cache:
            cache.batch([b"a"], encode)
            with cache.db:
                cache.db.execute(
                    """CREATE TRIGGER interrupt BEFORE INSERT ON embeddings
                    WHEN (SELECT count(*) FROM embeddings) = 2
                    BEGIN SELECT RAISE(ABORT, 'interrupted'); END"""
                )
            with self.assertRaisesRegex(sqlite3.IntegrityError, "interrupted"):
                cache.batch([b"b", b"c"], encode)
            cache.db.execute("DROP TRIGGER interrupt")
        with self.cache() as cache:
            compute = Mock(wraps=encode)
            cache.batch([b"a", b"b", b"c"], compute)
            compute.assert_called_once_with([b"b", b"c"])

    def test_fingerprint_tracks_encoder_inputs(self):
        def key(prompt="read", tiled=True):
            return fingerprint(self.root, "revision", prompt, {"tiled": tiled})

        weights = self.root / "model.safetensors"
        weights.write_bytes(b"base")
        original = key()
        self.assertEqual(original, key())
        self.assertNotEqual(original, key(prompt="different"))
        self.assertNotEqual(original, key(tiled=False))
        weights.write_bytes(b"edit")
        self.assertNotEqual(original, key())
        weights.write_bytes(b"base")
        (self.root / "tokenizer.json").write_text("{}")
        self.assertNotEqual(original, key())
