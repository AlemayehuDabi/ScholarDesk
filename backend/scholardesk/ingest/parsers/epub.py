from __future__ import annotations

from pathlib import Path

from bs4 import BeautifulSoup
from ebooklib import ITEM_DOCUMENT, epub

from scholardesk.ingest.registry import PARSERS
from scholardesk.ingest.types import Block, ParseContext, ParsedDoc


@PARSERS.register("epub", label="E-book (EPUB)", exts=(".epub",), mimes=("application/epub+zip",))
class EpubParser:
    def parse(self, path: Path, ctx: ParseContext) -> ParsedDoc:
        book = epub.read_epub(str(path), options={"ignore_ncx": True})
        titles = book.get_metadata("DC", "title")
        out = ParsedDoc(
            title=titles[0][0] if titles else path.stem, paginated=False, unit="chapter"
        )
        creators = book.get_metadata("DC", "creator")
        if creators:
            out.meta["author"] = creators[0][0]
        items = [i for i in book.get_items_of_type(ITEM_DOCUMENT)]
        for n, item in enumerate(items, start=1):
            ctx.report(n / max(len(items), 1), f"Reading chapter {n}")
            soup = BeautifulSoup(item.get_content(), "html.parser")
            head = soup.find(["h1", "h2", "title"])
            chapter = head.get_text(" ", strip=True) if head else f"Chapter {n}"
            for el in soup.find_all(["p", "li", "h1", "h2", "h3", "blockquote"]):
                text = el.get_text(" ", strip=True)
                if text:
                    out.blocks.append(
                        Block(
                            text,
                            None,
                            None,
                            chapter,
                            "heading" if el.name.startswith("h") else "text",
                        )
                    )
        return out
