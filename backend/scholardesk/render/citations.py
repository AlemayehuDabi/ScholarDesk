"""In-text citations and bibliographies with citeproc-py and the bundled CSL styles (APA, MLA, IEEE, Harvard).
Only references that are actually cited appear in the bibliography."""

from __future__ import annotations

import re
import warnings
from pathlib import Path
from typing import Any

from scholardesk.docmodel.blocks import block_text_with_markers, cites_in
from scholardesk.docmodel.model import Document

CSL_DIR = Path(__file__).resolve().parent.parent / "csl"
STYLE_FILES = {
    "apa": "apa.csl",
    "mla": "modern-language-association.csl",
    "ieee": "ieee.csl",
    "harvard": "harvard-cite-them-right.csl",
}


def cited_ids(doc: Document) -> list[str]:
    """Reference ids in order of first citation."""
    seen: dict[str, None] = {}
    for s in doc.sections:
        for b in s.blocks:
            for c in cites_in(block_text_with_markers(b)):
                seen.setdefault(c, None)
    return list(seen)


def _flat(x: Any) -> str:
    return "".join(_flat(i) for i in x) if isinstance(x, list) else str(x)


class CitationProcessor:
    def __init__(self, doc: Document, style: str | None = None) -> None:
        self.style = style if style in STYLE_FILES else "apa"
        self.refs = {r.id: dict(r.csl, id=r.id) for r in doc.bibliography}
        self.order = [i for i in cited_ids(doc) if i in self.refs]
        self.missing = [i for i in cited_ids(doc) if i not in self.refs]
        self._plain: dict[str, str] = {}
        self._html: list[str] = []
        self._plain_bib: list[str] = []
        self._build()

    def _build(self) -> None:
        if not self.order:
            return
        try:
            with warnings.catch_warnings():
                warnings.simplefilter("ignore")
                from citeproc import (
                    Citation,
                    CitationItem,
                    CitationStylesBibliography,
                    CitationStylesStyle,
                    formatter,
                )
                from citeproc.source.json import CiteProcJSON

                source = CiteProcJSON([self.refs[i] for i in self.order])
                style = CitationStylesStyle(str(CSL_DIR / STYLE_FILES[self.style]), validate=False)
                for fmt, store in ((formatter.plain, "plain"), (formatter.html, "html")):
                    bib = CitationStylesBibliography(style, source, fmt)
                    cites = [Citation([CitationItem(i)]) for i in self.order]
                    for c in cites:
                        bib.register(c)
                    if store == "plain":
                        self._plain = {
                            i: _flat(bib.cite(c, lambda _x: None))
                            for i, c in zip(self.order, cites, strict=True)
                        }
                        self._plain_bib = [_flat(str(x)) for x in bib.bibliography()]
                    else:
                        self._html = [str(x) for x in bib.bibliography()]
        except Exception:  # noqa: BLE001 - a malformed reference must not break an export
            self._plain = {i: self._fallback(i) for i in self.order}
            self._plain_bib = [self._fallback_entry(i) for i in self.order]
            self._html = list(self._plain_bib)

    @staticmethod
    def _year(r: dict[str, Any]) -> str:
        """The publication year, tolerating malformed data (this is the path taken when data is bad)."""
        try:
            return str(r["issued"]["date-parts"][0][0])
        except (KeyError, IndexError, TypeError):
            return ""

    def _fallback(self, ref_id: str) -> str:
        r = self.refs[ref_id]
        year = self._year(r)
        title = str(r.get("title") or ref_id)
        return f"({title}, {year})" if year else f"({title})"

    def _fallback_entry(self, ref_id: str) -> str:
        r = self.refs[ref_id]
        authors = r.get("author")
        names: list[str] = []
        for a in authors if isinstance(authors, list) else []:
            if isinstance(a, dict):
                names.append(
                    str(
                        a.get("literal")
                        or ", ".join(x for x in (a.get("family"), a.get("given")) if x)
                    )
                )
        year = self._year(r)
        parts = [
            ", ".join(n for n in names if n) + "." if names else "",
            f"({year})." if year else "",
            f"{r.get('title', '')}." if r.get("title") else "",
        ]
        return " ".join(x for x in parts if x) or ref_id

    # -- API used by renderers -----------------------------------------------------------------------------
    def cite(self, ref_id: str) -> str:
        return self._plain.get(ref_id, "[?]")

    _LABEL = re.compile(r"^\[(\d+)\]\s*")

    @property
    def bibliography(self) -> list[str]:
        """Entry texts without any numeric label (see `labels`)."""
        return [self._LABEL.sub("", b, count=1) for b in self._plain_bib]

    @property
    def labels(self) -> list[str]:
        """'[1]' style labels for numeric styles (IEEE), '' for author-date styles."""
        out = []
        for i, b in enumerate(self._plain_bib, 1):
            m = self._LABEL.match(b)
            out.append(f"[{m.group(1)}]" if m else (f"[{i}]" if self.numeric else ""))
        return out

    @property
    def bibliography_html(self) -> list[str]:
        return [self._LABEL.sub("", b, count=1) for b in self._html]

    @property
    def numeric(self) -> bool:
        return self.style == "ieee"
