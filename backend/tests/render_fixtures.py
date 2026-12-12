"""Documents used by the renderer tests: every block type, citations, RTL, slides."""

from __future__ import annotations

from typing import Any

from scholardesk.docmodel.model import CitationRef, DocSettings, Document, Section, parse_block

REFS = [
    CitationRef(
        id="r1",
        libraryDocId="d1",
        csl={
            "type": "article-journal",
            "title": "Photosynthesis in C4 plants",
            "author": [{"family": "Smith", "given": "Jane"}, {"family": "Doe", "given": "John"}],
            "issued": {"date-parts": [[2020]]},
            "container-title": "Plant Journal",
            "volume": "12",
            "page": "1-10",
        },
    ),
    CitationRef(
        id="r2",
        libraryDocId="d2",
        csl={
            "type": "document",
            "title": "Introductory Biology",
            "author": [{"literal": "A. Teacher"}],
            "issued": {"date-parts": [[2024]]},
        },
    ),
]
CHART = {
    "type": "bar",
    "title": "Sales",
    "xLabel": "Quarter",
    "categories": ["Q1", "Q2", "Q3"],
    "series": [{"name": "North", "values": [10, 20, 15]}, {"name": "South", "values": [8, 12, 22]}],
}


def blocks(*raw: dict[str, Any]) -> list[Any]:
    return [parse_block(b) for b in raw]


def report(theme: str = "academic", **over: Any) -> Document:
    return Document(
        id="doc-report",
        kind="report",
        title="Photosynthesis: a short report",
        subtitle="First-year biology",
        authors=["Ada Student"],
        language="en",
        themeId=theme,
        settings=DocSettings(citationStyle="apa"),
        bibliography=REFS,
        sections=[
            Section(
                id="s1",
                title="Introduction",
                level=1,
                status="done",
                blocks=blocks(
                    {
                        "id": "b1",
                        "type": "paragraph",
                        "text": "Plants convert **light** into *chemical energy* using `ATP` [@cite:r1]. See also [@cite:r2].",
                    },
                    {
                        "id": "b2",
                        "type": "callout",
                        "variant": "tip",
                        "text": "Remember: light reactions come first.",
                    },
                    {
                        "id": "b3",
                        "type": "bullets",
                        "ordered": False,
                        "items": [
                            "Chlorophyll absorbs light",
                            "Water is split",
                            "Sugar is made [@cite:r1]",
                        ],
                    },
                ),
            ),
            Section(
                id="s2",
                title="Method",
                level=2,
                status="done",
                blocks=blocks(
                    {"id": "b4", "type": "heading", "level": 2, "text": "Materials"},
                    {
                        "id": "b5",
                        "type": "bullets",
                        "ordered": True,
                        "items": ["Leaf discs", "Bicarbonate solution", "Lamp"],
                    },
                    {
                        "id": "b6",
                        "type": "table",
                        "caption": "Observations",
                        "header": ["Time (min)", "Discs floating"],
                        "rows": [["0", "0"], ["5", "3"], ["10", "9 | 10"]],
                    },
                    {
                        "id": "b7",
                        "type": "quote",
                        "text": "Nothing in biology makes sense except in the light of evolution.",
                        "source": "Dobzhansky",
                    },
                ),
            ),
            Section(
                id="s3",
                title="Results",
                level=1,
                status="done",
                blocks=blocks(
                    {"id": "b8", "type": "chart", "caption": "Sales by quarter", "chart": CHART},
                    {
                        "id": "b9",
                        "type": "equation",
                        "latex": "6CO_2 + 6H_2O \\rightarrow C_6H_{12}O_6 + 6O_2",
                    },
                    {
                        "id": "b10",
                        "type": "diagram",
                        "caption": "Flow",
                        "mermaid": "graph TD; Light-->Sugar;",
                    },
                    {"id": "b11", "type": "page_break"},
                    {
                        "id": "b12",
                        "type": "paragraph",
                        "text": "Special characters: # $ % & _ { } ~ ^ \\ <tag> @mention *star* and a | pipe.",
                    },
                ),
            ),
        ],
        **over,
    )


def arabic() -> Document:
    return Document(
        id="doc-ar",
        kind="report",
        title="التمثيل الضوئي",
        subtitle="تقرير قصير",
        authors=["أحمد"],
        language="ar",
        themeId="academic",
        sections=[
            Section(
                id="a1",
                title="مقدمة",
                level=1,
                status="done",
                blocks=blocks(
                    {
                        "id": "x1",
                        "type": "paragraph",
                        "text": "يحوّل النبات **الضوء** إلى طاقة كيميائية. English words stay inside.",
                    },
                    {
                        "id": "x2",
                        "type": "bullets",
                        "ordered": False,
                        "items": ["الكلوروفيل", "الماء"],
                    },
                    {
                        "id": "x3",
                        "type": "table",
                        "caption": "ملاحظات",
                        "header": ["الزمن", "العدد"],
                        "rows": [["٠", "٣"]],
                    },
                    {
                        "id": "x4",
                        "type": "chart",
                        "caption": None,
                        "chart": {
                            "type": "bar",
                            "title": "المبيعات",
                            "categories": ["يناير", "فبراير"],
                            "series": [{"name": "س", "values": [1, 3]}],
                        },
                    },
                ),
            )
        ],
    )


def slides(theme: str = "bold-pitch", n: int = 4) -> Document:
    secs = [
        Section(
            id="t0",
            title="Photosynthesis",
            level=1,
            layout="title",
            status="done",
            notes="Welcome everyone.",
            blocks=blocks({"id": "t0a", "type": "paragraph", "text": "First-year biology"}),
        )
    ]
    for i in range(1, n):
        secs.append(
            Section(
                id=f"t{i}",
                title=f"Key idea {i}",
                level=1,
                layout="title_bullets",
                status="done",
                notes=f"Explain idea {i}.",
                blocks=blocks(
                    {
                        "id": f"t{i}a",
                        "type": "bullets",
                        "ordered": False,
                        "items": [
                            f"Point {i}.1 about energy",
                            f"Point {i}.2 with **emphasis**",
                            f"Point {i}.3 [@cite:r1]",
                        ],
                    }
                ),
            )
        )
    secs.append(
        Section(
            id="tc",
            title="Results",
            level=1,
            layout="chart",
            status="done",
            notes="Look at the chart.",
            blocks=blocks({"id": "tca", "type": "chart", "caption": None, "chart": CHART}),
        )
    )
    secs.append(
        Section(
            id="tt",
            title="Data",
            level=1,
            layout="table",
            status="done",
            notes=None,
            blocks=blocks(
                {
                    "id": "tta",
                    "type": "table",
                    "caption": None,
                    "header": ["A", "B"],
                    "rows": [["1", "2"], ["3", "4"]],
                }
            ),
        )
    )
    return Document(
        id="doc-slides",
        kind="slides",
        title="Photosynthesis",
        language="en",
        themeId=theme,
        settings=DocSettings(citationStyle="apa"),
        bibliography=REFS,
        sections=secs,
    )
