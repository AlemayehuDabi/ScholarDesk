"""Builds small real ZIM files for tests (libzim's writer), so pack code is tested against the real format."""

from __future__ import annotations

from pathlib import Path

from libzim.writer import Creator, Hint, Item, StringProvider

ARTICLES = {
    "Photosynthesis": (
        "Photosynthesis",
        "<p>Photosynthesis is the process by which green plants use sunlight to make sugar from carbon dioxide and water.</p>"
        "<h2>Light reactions</h2><p>The light reactions take place in the thylakoid membranes and produce ATP and oxygen.</p>"
        "<p>Chlorophyll absorbs red and blue light.<sup>[1]</sup></p>"
        "<h2>References</h2><p>Smith 2001. A paper nobody should cite.</p>",
    ),
    "Mitochondrion": (
        "Mitochondrion",
        "<p>The mitochondrion is an organelle that produces most of the cell's ATP through cellular respiration.</p>"
        "<h2>Structure</h2><p>It has an outer membrane and a folded inner membrane called cristae.</p>",
    ),
    "French_Revolution": (
        "French Revolution",
        "<p>The French Revolution began in 1789 and ended the absolute monarchy in France.</p>",
    ),
}


class _Page(Item):
    def __init__(self, path: str, title: str, body: str) -> None:
        super().__init__()
        self.path, self.title = path, title
        self.html = f"<html><head><title>{title}</title><script>var x=1;</script></head><body><h1>{title}</h1>{body}</body></html>"

    def get_path(self) -> str:
        return self.path

    def get_title(self) -> str:
        return self.title

    def get_mimetype(self) -> str:
        return "text/html"

    def get_contentprovider(self) -> StringProvider:
        return StringProvider(self.html)

    def get_hints(self) -> dict[Hint, int]:
        return {Hint.FRONT_ARTICLE: True}


def make_zim(
    path: Path, *, title: str = "Test pack", language: str = "eng", articles: dict | None = None
) -> Path:  # type: ignore[type-arg]
    with Creator(path).config_indexing(True, "eng") as c:
        c.set_mainpath("Photosynthesis")
        for key, (t, body) in (articles or ARTICLES).items():
            c.add_item(_Page(key, t, body))
        c.add_redirection(
            "Photosynthesis_(process)",
            "Photosynthesis (process)",
            "Photosynthesis",
            {Hint.FRONT_ARTICLE: True},
        )
        c.add_metadata("Title", title)
        c.add_metadata("Description", "A tiny pack for tests")
        c.add_metadata("Language", language)
        c.add_metadata("Creator", "tests")
        c.add_metadata("Publisher", "tests")
        c.add_metadata("Name", "test_pack")
        c.add_metadata("Date", "2026-01-01")
    return path
