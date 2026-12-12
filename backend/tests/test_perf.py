"""Phase 3 acceptance: a 300-page PDF must ingest in well under 5 minutes (Standard tier)."""

from __future__ import annotations

import time
from pathlib import Path

import pymupdf
import pytest

from scholardesk.api.app import build_context
from scholardesk.config import Settings
from scholardesk.ingest import pipeline
from scholardesk.jobs.manager import JobManager

WORDS = [
    "cell",
    "membrane",
    "enzyme",
    "protein",
    "energy",
    "glucose",
    "oxygen",
    "carbon",
    "nitrogen",
    "cycle",
    "molecule",
    "reaction",
    "organism",
    "tissue",
]


def make_book(path: Path, pages: int = 300) -> Path:
    doc = pymupdf.open()
    for i in range(pages):
        page = doc.new_page()
        text = " ".join(
            WORDS[(i * 7 + j * 3) % len(WORDS)] + (str(i) if j % 40 == 0 else "")
            for j in range(330)
        )
        page.insert_textbox(
            pymupdf.Rect(50, 50, 545, 790),
            f"Chapter {i // 20 + 1}, page {i + 1}. " + text,
            fontsize=9,
        )
    doc.save(str(path))
    doc.close()
    return path


def test_300_page_pdf_ingests_quickly(tmp_path: Path) -> None:
    ctx = build_context(Settings(data_dir=tmp_path / "d", token="x"))
    pdf = make_book(tmp_path / "book.pdf")
    doc_id, _ = pipeline.register_file(ctx, pdf, "book.pdf")
    jm = JobManager()
    t = time.perf_counter()
    job = jm.wait(jm.submit("i", lambda jc: pipeline.ingest(ctx, jc, doc_id)).id, timeout=300)
    elapsed = time.perf_counter() - t
    assert job.status == "done", job.error
    assert job.result["pages"] == 300 and job.result["chunks"] >= 300
    print(
        f"300 pages -> {job.result['chunks']} chunks in {elapsed:.1f}s with {ctx.services['embedder'].model_id}"
    )
    assert elapsed < 300, "Phase 3 acceptance: under 5 minutes"
    if ctx.services["embedder"].model_id == "hashing-v1":
        assert elapsed < 60
    row = ctx.db.one("SELECT COUNT(*) AS n FROM chunk_vecs")
    assert row is not None and row["n"] == job.result["chunks"]


@pytest.mark.skipif(
    not (
        Path(__file__).resolve().parents[2]
        / ".tools/models/embeddings/multilingual-e5-small/model.onnx"
    ).exists(),
    reason="embedding model not fetched",
)
def test_300_page_pdf_with_the_real_embedder(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv(
        "SCHOLARDESK_EMBED_DIR",
        str(Path(__file__).resolve().parents[2] / ".tools/models/embeddings/multilingual-e5-small"),
    )
    test_300_page_pdf_ingests_quickly(tmp_path)
