"""Opt-in checks of the real multilingual embedding model (needs scripts/fetch-embedding.sh).
Run with SCHOLARDESK_EMBED_DIR=<dir> or after fetching into .tools/."""

from __future__ import annotations

import os
import time
from pathlib import Path

import numpy as np
import pytest

from scholardesk.embeddings.onnx_e5 import OnnxE5Embedder

DEFAULT = (
    Path(__file__).resolve().parents[2]
    / ".tools"
    / "models"
    / "embeddings"
    / "multilingual-e5-small"
)
DIR = Path(os.environ.get("SCHOLARDESK_EMBED_DIR") or DEFAULT)
pytestmark = pytest.mark.skipif(
    not (DIR / "model.onnx").is_file(), reason="embedding model not fetched"
)


@pytest.fixture(scope="module")
def emb() -> OnnxE5Embedder:
    return OnnxE5Embedder(DIR)


def cos(a: list[float], b: list[float]) -> float:
    return float(np.dot(a, b))


def test_vectors_are_unit_length_and_384_dim(emb: OnnxE5Embedder) -> None:
    v = emb.embed(["hello world", "bonjour"])
    assert len(v) == 2 and len(v[0]) == 384
    assert all(abs(float(np.linalg.norm(x)) - 1) < 1e-4 for x in v)


def test_batching_changes_results_only_negligibly(emb: OnnxE5Embedder) -> None:
    # The int8 model quantises activations per batch, so vectors move by ~0.5% (cosine 0.993-0.999),
    # far below the 0.05+ margins that separate relevant from irrelevant passages.
    texts = [
        "short",
        "a much longer sentence about photosynthesis in plants " * 5,
        "mid length text here",
    ]
    together = emb.embed(texts)
    alone = [emb.embed([t])[0] for t in texts]
    assert all(cos(a, b) > 0.98 for a, b in zip(together, alone, strict=True))


def test_semantic_ranking_in_english(emb: OnnxE5Embedder) -> None:
    q = emb.embed(["What produces ATP in the cell?"], kind="query")[0]
    docs = emb.embed(
        ["Mitochondria produce most of the cell's ATP.", "The French Revolution began in 1789."]
    )
    assert cos(q, docs[0]) > cos(q, docs[1]) + 0.05


@pytest.mark.parametrize(
    "query,answer,distractor",
    [
        (
            "Quelle organite produit l'ATP dans la cellule ?",
            "Mitochondria produce most of the ATP in eukaryotic cells.",
            "The Treaty of Versailles was signed in 1919.",
        ),
        (
            "ما الذي ينتج الطاقة ATP في الخلية؟",
            "Mitochondria produce most of the ATP in eukaryotic cells.",
            "The Treaty of Versailles was signed in 1919.",
        ),
        (
            "Where does photosynthesis happen?",
            "La photosynthèse a lieu dans les chloroplastes des cellules végétales.",
            "Le traité de Versailles a été signé en 1919.",
        ),
        (
            "أين تحدث عملية البناء الضوئي؟",
            "التمثيل الضوئي يحدث في البلاستيدات الخضراء داخل خلايا النبات.",
            "تم توقيع معاهدة فرساي عام 1919.",
        ),
    ],
)
def test_cross_language_retrieval(
    emb: OnnxE5Embedder, query: str, answer: str, distractor: str
) -> None:
    q = emb.embed([query], kind="query")[0]
    a, d = emb.embed([answer, distractor])
    assert cos(q, a) > cos(q, d), (query, cos(q, a), cos(q, d))


def test_long_text_is_truncated_not_an_error(emb: OnnxE5Embedder) -> None:
    assert len(emb.embed(["word " * 5000])[0]) == 384


def test_throughput_is_usable_on_cpu(emb: OnnxE5Embedder) -> None:
    texts = [
        "Photosynthesis converts light energy into chemical energy stored in glucose. " * 6
    ] * 32
    t = time.perf_counter()
    emb.embed(texts)
    per_chunk = (time.perf_counter() - t) / len(texts)
    print(f"embedding speed: {1 / per_chunk:.0f} chunks/s")
    assert (
        per_chunk < 0.5
    )  # a 600-chunk (300-page) document indexes in under 5 minutes even on a slow CPU
