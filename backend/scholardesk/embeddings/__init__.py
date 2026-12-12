"""Embedders (D-003). A registry of providers so a new embedding backend is one new file.

Built-ins: "hashing" (deterministic fallback, tests) and, once installed, the ONNX multilingual model.
"""

from __future__ import annotations

import hashlib
import math
import re
import struct
from collections.abc import Sequence
from typing import TYPE_CHECKING, Protocol, runtime_checkable

from scholardesk.registry import Registry, registry

if TYPE_CHECKING:
    from scholardesk.config import Settings


@runtime_checkable
class Embedder(Protocol):
    model_id: str
    dim: int

    def embed(self, texts: Sequence[str], kind: str = "passage") -> list[list[float]]: ...


EMBEDDERS: Registry[type] = registry("embedders")


@EMBEDDERS.register(
    "hashing", label="Built-in keyword embedder (fallback)", needs_model=False, priority=-10
)
class HashingEmbedder:
    """Deterministic, dependency-free fallback used when no embedding model is installed and in tests.
    Keyword-ish quality only: real retrieval quality comes from the ONNX model."""

    model_id = "hashing-v1"

    def __init__(self, dim: int = 256) -> None:
        self.dim = dim

    def embed(self, texts: Sequence[str], kind: str = "passage") -> list[list[float]]:
        return [self._one(t) for t in texts]

    def _one(self, text: str) -> list[float]:
        vec = [0.0] * self.dim
        for tok in re.findall(r"\w+", text.lower(), flags=re.UNICODE):
            h = int.from_bytes(hashlib.blake2b(tok.encode(), digest_size=8).digest(), "big")
            vec[h % self.dim] += 1.0 if (h >> 32) & 1 else -1.0
        norm = math.sqrt(sum(v * v for v in vec)) or 1.0
        return [v / norm for v in vec]


def pack(vec: Sequence[float]) -> bytes:
    return struct.pack(f"{len(vec)}f", *vec)


def select_embedder(settings: Settings) -> Embedder:
    """Best available embedder: the highest-priority registered one whose model is installed."""
    EMBEDDERS.autodiscover("scholardesk.embeddings")
    for entry in EMBEDDERS.entries():
        cls = entry.obj
        avail = getattr(cls, "available", None)
        if avail is None or avail(settings):
            create = getattr(cls, "create", None)
            instance: Embedder = create(settings) if create else cls()
            return instance
    return HashingEmbedder()
