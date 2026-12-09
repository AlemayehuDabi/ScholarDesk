"""Generators for small test documents in every supported format."""

from __future__ import annotations

from pathlib import Path


def make_docx(path: Path) -> Path:
    import docx

    d = docx.Document()
    d.core_properties.title = "Soil Science"
    d.add_heading("Soil Science", level=1)
    d.add_heading("Composition", level=2)
    d.add_paragraph(
        "Soil is a mixture of minerals, organic matter, water and air. Clay particles are the smallest mineral particles."
    )
    d.add_heading("Horizons", level=2)
    d.add_paragraph("The topsoil horizon is rich in humus and supports most plant roots.")
    t = d.add_table(rows=2, cols=2)
    t.cell(0, 0).text, t.cell(0, 1).text, t.cell(1, 0).text, t.cell(1, 1).text = (
        "Type",
        "Texture",
        "Sand",
        "Coarse",
    )
    d.save(str(path))
    return path


def make_pptx(path: Path) -> Path:
    from pptx import Presentation

    prs = Presentation()
    s1 = prs.slides.add_slide(prs.slide_layouts[0])
    s1.shapes.title.text = "Plate Tectonics"
    s1.placeholders[1].text = "Lecture 4"
    s2 = prs.slides.add_slide(prs.slide_layouts[1])
    s2.shapes.title.text = "Convergent boundaries"
    s2.placeholders[
        1
    ].text = "Two plates move toward each other.\nSubduction forms deep ocean trenches."
    s2.notes_slide.notes_text_frame.text = "Mention the Mariana Trench here."
    prs.save(str(path))
    return path


def make_epub(path: Path) -> Path:
    from ebooklib import epub

    b = epub.EpubBook()
    b.set_identifier("x")
    b.set_title("Astronomy Basics")
    b.add_author("S. Sagan")
    chapters = []
    for i, (title, body) in enumerate(
        [
            ("The Sun", "The Sun is a G-type main-sequence star."),
            ("The Moon", "The Moon orbits Earth every 27 days."),
        ],
        1,
    ):
        c = epub.EpubHtml(title=title, file_name=f"c{i}.xhtml", lang="en")
        c.content = f"<h1>{title}</h1><p>{body}</p>"
        b.add_item(c)
        chapters.append(c)
    b.toc = tuple(chapters)
    b.add_item(epub.EpubNcx())
    b.add_item(epub.EpubNav())
    b.spine = ["nav", *chapters]
    epub.write_epub(str(path), b)
    return path


def make_md(path: Path) -> Path:
    path.write_text(
        "# Study Notes\n\nIntro paragraph about notes.\n\n## Algebra\n\nA linear equation has the form ax + b = 0.\n"
        "Solve it by isolating x.\n\n## Geometry\n\nThe angles of a triangle sum to 180 degrees.\n",
        encoding="utf-8",
    )
    return path
