"""Table extraction (PRODUCT 4.4): tables in a PDF -> rows -> CSV. Uses PyMuPDF's table finder (text-based
PDFs only; scanned pages have no table structure to find)."""

from __future__ import annotations

import csv
import io
from pathlib import Path
from typing import Any

import pymupdf


def _clean(v: object) -> str:
    return " ".join(str(v or "").split())


def extract_tables(
    path: Path, pages: list[int] | None = None, max_pages: int = 400
) -> list[dict[str, Any]]:
    """[{page (1-based), index, header, rows}] for tables with at least two columns and two rows."""
    out: list[dict[str, Any]] = []
    with pymupdf.open(path) as doc:  # type: ignore[no-untyped-call]
        wanted = [p for p in (pages or range(1, doc.page_count + 1)) if 1 <= p <= doc.page_count]
        for p in wanted[:max_pages]:
            try:
                found = doc[p - 1].find_tables()
            except Exception:  # noqa: BLE001 - one odd page must not lose the other tables
                continue
            for i, t in enumerate(found.tables):
                grid = [[_clean(c) for c in row] for row in t.extract()]
                grid = [r for r in grid if any(r)]
                if len(grid) < 2 or max(len(r) for r in grid) < 2:
                    continue
                width = max(len(r) for r in grid)
                grid = [r + [""] * (width - len(r)) for r in grid]
                keep = [
                    c for c in range(width) if any(r[c] for r in grid)
                ]  # spacer columns hold nothing
                grid = [[r[c] for c in keep] for r in grid]
                if len(keep) < 2:
                    continue
                out.append({"page": p, "index": i, "header": grid[0], "rows": grid[1:]})
    return out


def to_csv(table: dict[str, Any]) -> bytes:
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(table["header"])
    w.writerows(table["rows"])
    return buf.getvalue().encode("utf-8-sig")
