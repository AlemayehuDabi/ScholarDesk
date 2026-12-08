"""Spike 4: hybrid retrieval baseline (sqlite-vec + FTS5 + RRF) on a tiny synthetic corpus.

Uses a deterministic hashing embedder so it needs no model download. Reports hit rate of the
correct *page* in the top-k so we have a baseline to compare the real embedding model against.
"""
from __future__ import annotations

import hashlib
import re
import sqlite3
import struct

import numpy as np
import sqlite_vec

DIM = 256
PAGES = {
    1: "Photosynthesis converts light energy into chemical energy stored in glucose.",
    2: "C3 plants fix carbon dioxide directly through the Calvin cycle using RuBisCO.",
    3: "C4 plants separate carbon fixation spatially using mesophyll and bundle sheath cells.",
    4: "Mitochondria produce ATP through oxidative phosphorylation in cellular respiration.",
    5: "DNA replication is semiconservative and uses helicase and DNA polymerase.",
    6: "The Krebs cycle oxidises acetyl-CoA producing NADH and FADH2 electron carriers.",
}
QUERIES = {
    "difference between C3 and C4 plants carbon fixation": {2, 3},
    "how do mitochondria make ATP": {4},
    "what enzymes copy DNA": {5},
    "where does glucose come from in plants": {1},
}


def tok(text: str) -> list[str]:
    return re.findall(r"[a-z0-9]+", text.lower())


def embed(text: str) -> bytes:
    v = np.zeros(DIM, dtype=np.float32)
    for t in tok(text):
        h = int(hashlib.md5(t.encode()).hexdigest(), 16)
        v[h % DIM] += 1.0 if (h >> 8) & 1 else -1.0
    n = np.linalg.norm(v) or 1.0
    return struct.pack(f"{DIM}f", *(v / n))


def main() -> None:
    db = sqlite3.connect(":memory:")
    db.enable_load_extension(True)
    sqlite_vec.load(db)
    db.enable_load_extension(False)
    db.execute("CREATE TABLE chunks (id INTEGER PRIMARY KEY, page INTEGER, text TEXT)")
    db.execute("CREATE VIRTUAL TABLE fts USING fts5(text, content='chunks', content_rowid='id')")
    db.execute(f"CREATE VIRTUAL TABLE vecs USING vec0(id INTEGER PRIMARY KEY, embedding FLOAT[{DIM}])")
    for page, text in PAGES.items():
        db.execute("INSERT INTO chunks VALUES (?,?,?)", (page, page, text))
        db.execute("INSERT INTO fts(rowid, text) VALUES (?,?)", (page, text))
        db.execute("INSERT INTO vecs(id, embedding) VALUES (?,?)", (page, embed(text)))
    hits = 0
    for q, gold in QUERIES.items():
        vec = [r[0] for r in db.execute("SELECT id FROM vecs WHERE embedding MATCH ? AND k=4 ORDER BY distance", (embed(q),))]
        fq = " OR ".join(tok(q))
        kw = [r[0] for r in db.execute("SELECT rowid FROM fts WHERE fts MATCH ? ORDER BY rank LIMIT 4", (fq,))]
        score: dict[int, float] = {}
        for ranking in (vec, kw):
            for i, cid in enumerate(ranking):
                score[cid] = score.get(cid, 0.0) + 1.0 / (60 + i + 1)
        top = sorted(score, key=lambda c: -score[c])[:3]
        ok = bool(gold & set(top))
        hits += ok
        print(f"{'OK ' if ok else 'MISS'} {q!r} -> {top}")
    print(f"hit rate: {hits}/{len(QUERIES)}")
    assert hits == len(QUERIES)


if __name__ == "__main__":
    main()
