"""Retrieval-level citation eval. Prints hit@1 / hit@3 for the active embedder.

    python -m evals.citations.run            # embedder chosen like the app does (e5 if installed)
    SCHOLARDESK_EMBED_DIR=.tools/models/embeddings/multilingual-e5-small python -m evals.citations.run
"""

from __future__ import annotations

import json
import tempfile
from pathlib import Path

from scholardesk.api.app import build_context
from scholardesk.config import Settings
from scholardesk.ingest import pipeline
from scholardesk.jobs.manager import JobContext, JobManager
from scholardesk.rag.retrieve import hybrid_search

from .build import CORPUS, build_pdf, evaluate


def main() -> None:
    with tempfile.TemporaryDirectory() as d:
        ctx = build_context(Settings(data_dir=Path(d), token="x"))
        pdf = build_pdf(Path(d) / "biology.pdf")
        doc_id, _ = pipeline.register_file(ctx, pdf, "biology.pdf")
        jm = JobManager()
        job = jm.wait(jm.submit("i", lambda jc: pipeline.ingest(ctx, jc, doc_id)).id, timeout=300)
        assert job.status == "done", job.error
        embedder = ctx.services["embedder"]

        def search(q: str) -> list[int]:
            # a hit covers every page in its cited range
            return [p for h in hybrid_search(ctx, q).hits if h.page_start for p in range(h.page_start, (h.page_end or h.page_start) + 1)]

        res = evaluate(search)
        ungrounded = sum(hybrid_search(ctx, q).grounded for q in CORPUS["off_topic"])
        answerable = sum(hybrid_search(ctx, q["q"]).grounded for q in CORPUS["questions"])
        print(json.dumps({"embedder": embedder.model_id, **{k: v for k, v in res.items() if k != "misses"},
                          "grounded_on_topic": f"{answerable}/{len(CORPUS['questions'])}",
                          "grounded_off_topic (want 0)": f"{ungrounded}/{len(CORPUS['off_topic'])}",
                          "misses": res["misses"]}, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
