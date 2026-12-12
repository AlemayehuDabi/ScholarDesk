from __future__ import annotations

import re
from pathlib import Path

from scholardesk.ingest.registry import PARSERS
from scholardesk.ingest.types import Block, ParseContext, ParsedDoc

_MD_HEADING = re.compile(r"^(#{1,6})\s+(.*\S)\s*$")


def read_text(path: Path) -> str:
    raw = path.read_bytes()
    for enc in ("utf-8-sig", "utf-16", "cp1256", "latin-1"):  # cp1256: common for Arabic on Windows
        try:
            return raw.decode(enc)
        except UnicodeDecodeError:
            continue
    return raw.decode("utf-8", errors="replace")


@PARSERS.register(
    "text", label="Text / Markdown", exts=(".txt", ".md"), mimes=("text/plain", "text/markdown")
)
class TextParser:
    def parse(self, path: Path, ctx: ParseContext) -> ParsedDoc:
        out = ParsedDoc(title=path.stem, paginated=False, unit="section")
        stack: list[tuple[int, str]] = []
        para: list[str] = []

        def flush() -> None:
            if para:
                out.blocks.append(
                    Block(" ".join(para), None, None, " > ".join(t for _, t in stack))
                )
                para.clear()

        for line in read_text(path).splitlines():
            if m := _MD_HEADING.match(line):
                flush()
                level, title = len(m.group(1)), m.group(2)
                stack = [s for s in stack if s[0] < level] + [(level, title)]
                if level == 1 and out.title == path.stem:
                    out.title = title
                out.blocks.append(
                    Block(title, None, None, " > ".join(t for _, t in stack), "heading")
                )
            elif not line.strip():
                flush()
            else:
                para.append(line.strip())
        flush()
        return out
