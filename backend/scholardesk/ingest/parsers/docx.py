from __future__ import annotations

import re
from pathlib import Path

import docx

from scholardesk.ingest.registry import PARSERS
from scholardesk.ingest.types import Block, ParseContext, ParsedDoc

_HEADING = re.compile(r"^heading\s*(\d)", re.I)


@PARSERS.register(
    "docx",
    label="Word document",
    exts=(".docx",),
    mimes=("application/vnd.openxmlformats-officedocument.wordprocessingml.document",),
)
class DocxParser:
    def parse(self, path: Path, ctx: ParseContext) -> ParsedDoc:
        d = docx.Document(str(path))
        out = ParsedDoc(
            title=(d.core_properties.title or "").strip() or path.stem,
            paginated=False,
            unit="section",
        )
        if d.core_properties.author:
            out.meta["author"] = d.core_properties.author
        stack: list[tuple[int, str]] = []
        for para in d.paragraphs:
            text = para.text.strip()
            if not text:
                continue
            m = _HEADING.match(
                para.style.name if para.style is not None and para.style.name else ""
            )
            if m or (para.style is not None and para.style.name == "Title"):
                level = int(m.group(1)) if m else 1
                stack = [s for s in stack if s[0] < level] + [(level, text)]
                out.blocks.append(
                    Block(text, None, None, " > ".join(t for _, t in stack), "heading")
                )
            else:
                out.blocks.append(Block(text, None, None, " > ".join(t for _, t in stack)))
        for table in d.tables:
            rows = [" | ".join(c.text.strip() for c in r.cells) for r in table.rows]
            if rows:
                out.blocks.append(
                    Block("\n".join(rows), None, None, " > ".join(t for _, t in stack), "table")
                )
        return out
