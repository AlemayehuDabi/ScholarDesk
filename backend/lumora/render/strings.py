"""Labels used inside generated files, in the document's language."""

from __future__ import annotations

STRINGS: dict[str, dict[str, str]] = {
    "en": {
        "contents": "Contents",
        "references": "References",
        "page": "Page",
        "of": "of",
        "figure": "Figure",
        "table": "Table",
        "notes": "Speaker notes",
        "slide": "Slide",
        "chart": "Chart",
        "diagram": "Diagram",
        "image": "Image",
        "continued": "(continued)",
        "by": "By",
    },
    "fr": {
        "contents": "Table des matières",
        "references": "Références",
        "page": "Page",
        "of": "sur",
        "figure": "Figure",
        "table": "Tableau",
        "notes": "Notes de l'intervenant",
        "slide": "Diapositive",
        "chart": "Graphique",
        "diagram": "Diagramme",
        "image": "Image",
        "continued": "(suite)",
        "by": "Par",
    },
    "ar": {
        "contents": "المحتويات",
        "references": "المراجع",
        "page": "صفحة",
        "of": "من",
        "figure": "الشكل",
        "table": "الجدول",
        "notes": "ملاحظات المتحدث",
        "slide": "شريحة",
        "chart": "رسم بياني",
        "diagram": "مخطط",
        "image": "صورة",
        "continued": "(تابع)",
        "by": "بقلم",
    },
}
RTL_LANGS = {"ar", "he", "fa", "ur"}


def strings_for(lang: str) -> dict[str, str]:
    return STRINGS.get(lang.split("-")[0], STRINGS["en"])


def is_rtl(lang: str) -> bool:
    return lang.split("-")[0] in RTL_LANGS
