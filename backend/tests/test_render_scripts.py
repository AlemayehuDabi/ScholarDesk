"""Documents in every shipped language export to PDF/DOCX/HTML with a font that has their letters."""

from __future__ import annotations

import io

import docx
import pymupdf
import pytest

from scholardesk import languages
from scholardesk.docmodel.model import Document, Section
from scholardesk.render import render_document
from scholardesk.render.charts import ChartRenderer
from scholardesk.render.strings import STRINGS
from scholardesk.themes import get_theme

from .render_fixtures import blocks

SAMPLES = {
    "en": ("Photosynthesis", "Plants turn light into sugar.", "Noto"),
    "es": ("Fotosíntesis", "Las plantas convierten la luz en azúcar.", "Noto"),
    "pt-BR": ("Fotossíntese", "As plantas transformam luz em açúcar.", "Noto"),
    "de": ("Photosynthese", "Pflanzen wandeln Licht in Zucker um.", "Noto"),
    "tr": ("Fotosentez", "Bitkiler ışığı şekere dönüştürür. İğdır, şişe.", "Noto"),
    "fr": ("Photosynthèse", "Les plantes transforment la lumière en sucre.", "Noto"),
    "ru": ("Фотосинтез", "Растения превращают свет в сахар.", "Noto"),
    "hi": ("प्रकाश संश्लेषण", "पौधे प्रकाश को शर्करा में बदलते हैं।", "Devanagari"),
    "ko": ("광합성", "식물은 빛을 당으로 바꿉니다.", "CJKkr"),
    "zh-Hans": ("光合作用", "植物把光能转化为糖。", "CJKsc"),
    "ja": ("光合成", "植物は光を糖に変えます。", "CJKjp"),
    "ar": ("التمثيل الضوئي", "يحوّل النبات الضوء إلى طاقة.", "Arabic"),
}


def _doc(lang: str) -> Document:
    title, text, _ = SAMPLES[lang]
    return Document(
        id=f"doc-{lang}",
        kind="report",
        title=title,
        language=lang,
        themeId="academic",
        sections=[
            Section(
                id="s1",
                title=title,
                level=1,
                status="done",
                blocks=blocks(
                    {"id": "p1", "type": "paragraph", "text": text},
                    {
                        "id": "c1",
                        "type": "chart",
                        "caption": None,
                        "chart": {
                            "type": "bar",
                            "title": title,
                            "categories": [title, text[:6]],
                            "series": [{"name": "n", "values": [1, 3]}],
                        },
                    },
                ),
            )
        ],
    )


def test_samples_cover_every_language() -> None:
    assert set(SAMPLES) == set(languages.codes())


@pytest.mark.parametrize("lang", sorted(SAMPLES))
def test_pdf_embeds_a_font_for_the_script(lang: str) -> None:
    title, text, font = SAMPLES[lang]
    pdf = pymupdf.open(stream=render_document(_doc(lang), "pdf").data, filetype="pdf")
    names = " ".join(f[3] for page in pdf for f in page.get_fonts())
    assert font in names, (lang, names)
    if lang != "ar":  # Arabic extraction from Typst PDFs is unreliable (see the export warning)
        assert title in pdf[0].get_text()
        assert text.rstrip("。।.") in pdf[0].get_text().replace("\n", "")


@pytest.mark.parametrize("lang", sorted(SAMPLES))
def test_other_formats_carry_the_text(lang: str) -> None:
    title, text, _ = SAMPLES[lang]
    html = render_document(_doc(lang), "html").data.decode()
    assert title in html and text in html and f'lang="{lang}"' in html
    word = docx.Document(io.BytesIO(render_document(_doc(lang), "docx").data))
    assert text in "\n".join(p.text for p in word.paragraphs)
    assert render_document(_doc(lang), "md").data.decode().startswith(f"# {title}")


@pytest.mark.parametrize("lang", sorted(SAMPLES))
def test_charts_draw_every_script_without_missing_glyphs(
    lang: str, caplog: pytest.LogCaptureFixture
) -> None:
    title, text, _ = SAMPLES[lang]
    spec = {
        "type": "bar",
        "title": title,
        "categories": [title, text[:6]],
        "series": [{"name": "n", "values": [1, 3]}],
    }
    with caplog.at_level("WARNING"):
        png = ChartRenderer(get_theme("academic"), lang).render(spec, "png")
    assert png.startswith(b"\x89PNG")
    assert not [r for r in caplog.records if "missing from font" in r.getMessage()]


def test_page_label_is_translated_in_every_language() -> None:
    assert all(STRINGS[c]["page"].strip() for c in languages.codes())
