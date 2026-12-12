"""Tables and charts from pasted data or CSV (PRODUCT 4.1 "Tables and charts")."""

from __future__ import annotations

import csv
import io
import re
from typing import Any

from scholardesk.docmodel.blocks import ChartBlock, ChartSeries, ChartSpec, TableBlock
from scholardesk.errors import UserError

MAX_ROWS = 500
MAX_COLS = 30


class DataError(UserError):
    pass


def parse_rows(text: str) -> list[list[str]]:
    text = text.strip("﻿\n\r ")
    if not text:
        raise DataError("There is no data to read. Paste a table or CSV.")
    sample = "\n".join(text.splitlines()[:10])
    try:
        dialect: Any = csv.Sniffer().sniff(sample, delimiters=",;\t|")
    except csv.Error:
        dialect = csv.excel_tab if "\t" in sample else csv.excel
    rows = [
        [c.strip() for c in r]
        for r in csv.reader(io.StringIO(text), dialect)
        if any(c.strip() for c in r)
    ]
    if len(rows) < 2:
        raise DataError("Need at least a header row and one data row.")
    if len(rows) > MAX_ROWS + 1 or max(len(r) for r in rows) > MAX_COLS:
        raise DataError(
            f"That is too large: up to {MAX_ROWS} rows and {MAX_COLS} columns are supported."
        )
    width = max(len(r) for r in rows)
    return [r + [""] * (width - len(r)) for r in rows]


def to_number(cell: str) -> float | None:
    s = re.sub(r"[\s $€£%]", "", cell)
    if not s:
        return None
    if re.fullmatch(r"-?\d{1,3}(\.\d{3})+,\d+", s):  # 1.234,56 (European)
        s = s.replace(".", "").replace(",", ".")
    elif re.fullmatch(r"-?\d{1,3}(,\d{3})+(\.\d+)?", s):  # 1,234.56
        s = s.replace(",", "")
    elif re.fullmatch(r"-?\d+,\d+", s):  # 12,5
        s = s.replace(",", ".")
    try:
        return float(s)
    except ValueError:
        return None


def make_table(text: str, caption: str | None = None) -> dict[str, Any]:
    rows = parse_rows(text)
    return TableBlock(caption=caption, header=rows[0], rows=rows[1:]).model_dump()


def make_chart(
    text: str, chart_type: str = "bar", caption: str | None = None, title: str | None = None
) -> dict[str, Any]:
    """First column = categories (or x values), every other fully numeric column = one series."""
    rows = parse_rows(text)
    header, body = rows[0], rows[1:]
    categories = [r[0] for r in body]
    series: list[ChartSeries] = []
    for j in range(1, len(header)):
        nums = [to_number(r[j]) for r in body]
        if all(n is not None for n in nums):
            series.append(
                ChartSeries(
                    name=header[j] or f"Series {j}",
                    values=[float(n) for n in nums if n is not None],
                )
            )
    if not series:
        raise DataError(
            "No numeric columns were found to chart. The first column is used for labels; the others must be numbers."
        )
    if chart_type == "pie":
        series = series[:1]
    spec = ChartSpec(
        type=chart_type, title=title, xLabel=header[0] or None, categories=categories, series=series
    )
    return ChartBlock(caption=caption, chart=spec).model_dump()
