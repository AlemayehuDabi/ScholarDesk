"""Readable text from a ZIM article (Kiwix/mwoffliner HTML): titles, headings and paragraphs, without the
scripts, navigation boxes, edit links and footnote markers."""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from html.parser import HTMLParser

SKIP_TAGS = {
    "script",
    "style",
    "head",
    "nav",
    "footer",
    "figure",
    "table",
    "sup",
    "svg",
    "noscript",
    "button",
}
SKIP_CLASSES = {
    "navbox",
    "reflist",
    "references",
    "mw-editsection",
    "hatnote",
    "infobox",
    "toc",
    "metadata",
    "noprint",
    "sidebar",
    "thumb",
    "reference",
}
BLOCK_TAGS = {
    "p",
    "li",
    "dd",
    "dt",
    "blockquote",
    "h1",
    "h2",
    "h3",
    "h4",
    "h5",
    "h6",
    "div",
    "section",
    "tr",
    "br",
}
HEADINGS = {"h1", "h2", "h3", "h4", "h5", "h6"}
_SKIP_HEADINGS = {
    "references",
    "external links",
    "see also",
    "notes",
    "further reading",
    "bibliography",
    "sources",
    "footnotes",
    "citations",
    "références",
    "liens externes",
    "voir aussi",
    "notes et références",
    "المراجع",
    "وصلات خارجية",
    "انظر أيضا",
    "انظر أيضًا",
    "هوامش",
}


@dataclass
class Section:
    heading: str
    text: str


@dataclass
class _State:
    skip_depth: int = 0
    stack: list[bool] = field(default_factory=list)  # per open tag: does it start a skipped region?


class _Extractor(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.title = ""
        self.sections: list[Section] = [Section("", "")]
        self._st = _State()
        self._buf: list[str] = []
        self._heading: str | None = None  # tag name while inside a heading
        self._in_title = False

    VOID = {"br", "img", "meta", "link", "hr", "input", "source", "wbr"}

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag in self.VOID:
            if tag == "br" and not self._st.skip_depth:
                self._buf.append(" ")
            return
        cls = set((dict(attrs).get("class") or "").split())
        skip = tag in SKIP_TAGS or bool(cls & SKIP_CLASSES)
        self._st.stack.append(skip)
        if skip:
            self._st.skip_depth += 1
            return
        if tag == "title":
            self._in_title = True
        if tag in BLOCK_TAGS:
            self._flush()
        if tag in HEADINGS:
            self._heading = tag

    def handle_endtag(self, tag: str) -> None:
        if tag in self.VOID or not self._st.stack:
            return
        skipped = self._st.stack.pop()
        if skipped:
            self._st.skip_depth -= 1
            return
        if tag == "title":
            self._in_title = False
        if tag in HEADINGS and self._heading == tag:
            text = " ".join("".join(self._buf).split())
            self._buf = []
            self._heading = None
            if text:
                self.sections.append(Section(text, ""))
            return
        if tag in BLOCK_TAGS:
            self._flush()

    def handle_data(self, data: str) -> None:
        if self._in_title:
            self.title += data
        elif not self._st.skip_depth:
            self._buf.append(data)

    def _flush(self) -> None:
        text = " ".join("".join(self._buf).split())
        self._buf = []
        if self._heading is None and text:
            s = self.sections[-1]
            s.text = (s.text + "\n" + text) if s.text else text


def extract(html: str) -> tuple[str, list[Section]]:
    """(title, sections). The first section has an empty heading: the article's lead. Boilerplate sections
    (references, external links...) are dropped; so are sections without text."""
    p = _Extractor()
    p.feed(html)
    p.close()
    p._flush()
    kept = [
        s for s in p.sections if s.text.strip() and s.heading.strip().lower() not in _SKIP_HEADINGS
    ]
    return " ".join(p.title.split()), kept


_MARK = re.compile(r"\[\s*(?:\d+|[a-z]|citation needed|note \d+)\s*\]", re.IGNORECASE)


def clean_text(text: str) -> str:
    return _MARK.sub("", text).strip()
