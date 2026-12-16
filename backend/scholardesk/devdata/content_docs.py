"""Written documents for the seed, as plain dicts that the document layer validates. Each document starts as an
outline (version 1), is written by the "AI" (version 2), then edited, refined and edited again, so the version
history looks like real use. Text is original and fictional."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

Block = dict[str, Any]


def para(bid: str, text: str) -> Block:
    return {"id": bid, "type": "paragraph", "text": text}


def bullets(bid: str, *items: str) -> Block:
    return {"id": bid, "type": "bullets", "ordered": False, "items": list(items)}


def table(bid: str, caption: str, header: list[str], rows: list[list[str]]) -> Block:
    return {"id": bid, "type": "table", "caption": caption, "header": header, "rows": rows}


def callout(bid: str, variant: str, text: str) -> Block:
    return {"id": bid, "type": "callout", "variant": variant, "text": text}


def quote(bid: str, text: str, source: str | None = None) -> Block:
    return {"id": bid, "type": "quote", "text": text, "source": source}


def chart(
    bid: str, caption: str, categories: list[str], series: dict[str, list[float]], title: str
) -> Block:
    return {
        "id": bid,
        "type": "chart",
        "caption": caption,
        "chart": {
            "type": "bar",
            "title": title,
            "categories": categories,
            "series": [{"name": n, "values": v} for n, v in series.items()],
        },
    }


def section(
    sid: str,
    title: str,
    intent: str,
    blocks: list[Block],
    *,
    layout: str | None = None,
    notes: str | None = None,
    level: int = 1,
    status: str = "done",
) -> dict[str, Any]:
    return {
        "id": sid,
        "title": title,
        "level": level,
        "layout": layout,
        "blocks": blocks,
        "notes": notes,
        "status": status,
        "intent": intent,
    }


@dataclass
class DocSpec:
    key: str
    kind: str
    title: str
    theme: str
    settings: dict[str, Any]
    sections: list[dict[str, Any]]
    # (library sample key, citation id) pairs that become the bibliography
    cites: list[tuple[str, str]] = field(default_factory=list)
    authors: list[str] | None = None
    subtitle: str | None = None
    # the user's small edit (version 3): (section id, block id, new block)
    user_edit: tuple[str, str, Block] | None = None
    # the AI refine (version 4): same shape
    refine: tuple[str, str, Block] | None = None
    # a final user edit (version 5): (section id, after block id, new block)
    final_insert: tuple[str, str | None, Block] | None = None
    # hours ago for versions 1..n (oldest first)
    version_hours_ago: tuple[float, ...] = (50, 49, 30, 26, 24)


LAB_REPORT = DocSpec(
    key="lab-report",
    kind="report",
    title="Lab report: C4 carbon fixation in maize",
    theme="academic",
    subtitle="Comparing maize (C4) with wheat (C3) across temperatures",
    authors=["Sara Haile"],
    settings={
        "citationStyle": "apa",
        "readingLevel": "undergrad",
        "tone": "formal",
        "targetWords": 1500,
    },
    cites=[("ch3", "ch3"), ("sandoval-2004-c4-evolution", "sandoval")],
    sections=[
        section(
            "lab-abstract",
            "Abstract",
            "Summarise the aim, method and main result in four sentences.",
            [
                para(
                    "lab-abs-1",
                    "We measured net CO2 uptake in maize (*Zea mays*, C4) and wheat (*Triticum aestivum*, C3) leaves at rising temperatures. Maize kept its uptake stable above 30 °C while wheat declined by 34 %, consistent with suppressed photorespiration in C4 plants.",
                ),
            ],
        ),
        section(
            "lab-intro",
            "Introduction",
            "Explain photorespiration and why C4 plants avoid most of it.",
            [
                para(
                    "lab-intro-1",
                    "RuBisCO, the enzyme that fixes carbon in the Calvin cycle, also binds oxygen. In hot, dry conditions this oxygenation wastes fixed carbon in a process called photorespiration [@cite:ch3].",
                ),
                para(
                    "lab-intro-2",
                    "C4 plants avoid much of this loss by concentrating CO2 around RuBisCO in bundle-sheath cells [@cite:sandoval]. We therefore expected maize to keep its photosynthetic rate at high temperature while wheat would not.",
                ),
                bullets(
                    "lab-intro-3",
                    "Hypothesis: maize uptake is stable between 20 and 35 °C",
                    "Hypothesis: wheat uptake declines as temperature rises",
                ),
            ],
        ),
        section(
            "lab-methods",
            "Materials and method",
            "Describe the plants, growth conditions and the gas-exchange measurements.",
            [
                para(
                    "lab-meth-1",
                    "Six plants of each species were grown for 21 days in a growth chamber with 14 hours of light a day. We measured net CO2 uptake on the youngest fully expanded leaf with a portable gas analyser at 20, 25, 30 and 35 °C, letting each leaf settle for ten minutes before reading. Each value is the mean of three readings.",
                ),
                bullets(
                    "lab-meth-2",
                    "Light intensity: 400 µmol m-2 s-1",
                    "Leaf chamber CO2: 400 ppm",
                    "Relative humidity: held near 55 %",
                ),
            ],
        ),
        section(
            "lab-results",
            "Results",
            "Report the uptake rates in a table and a chart, then describe the trend.",
            [
                table(
                    "lab-res-1",
                    "Table 1. Net CO2 uptake (µmol m-2 s-1), mean of six plants",
                    ["Temperature", "Maize (C4)", "Wheat (C3)", "Difference"],
                    [
                        ["20 °C", "31.2", "24.8", "+6.4"],
                        ["25 °C", "34.6", "23.1", "+11.5"],
                        ["30 °C", "35.1", "19.4", "+15.7"],
                        ["35 °C", "33.9", "16.3", "+17.6"],
                    ],
                ),
                chart(
                    "lab-res-2",
                    "Figure 1. Net CO2 uptake by temperature",
                    ["20 °C", "25 °C", "30 °C", "35 °C"],
                    {
                        "Maize (C4)": [31.2, 34.6, 35.1, 33.9],
                        "Wheat (C3)": [24.8, 23.1, 19.4, 16.3],
                    },
                    "Net CO2 uptake (µmol m-2 s-1)",
                ),
                para(
                    "lab-res-3",
                    "The difference between the two species widened as temperature rose, from 6.4 µmol m-2 s-1 at 20 °C to 17.6 at 35 °C.",
                ),
            ],
        ),
        section(
            "lab-discussion",
            "Discussion",
            "Interpret the trend using what is known about rubisco and the C4 pathway.",
            [
                para(
                    "lab-disc-1",
                    "The difference between the two species widened as temperature rose. This is likely because of the fact that at higher temperatures RuBisCO's affinity for oxygen increases relative to CO2, and so wheat, which does not have any mechanism to concentrate CO2, loses a progressively larger share of its fixed carbon to photorespiration, whereas maize does not.",
                ),
                para(
                    "lab-disc-2",
                    "Our maize values fell slightly at 35 °C, which may reflect stomatal closure rather than photorespiration. A repeat with controlled humidity would separate the two effects.",
                ),
                callout(
                    "lab-disc-3",
                    "warning",
                    "The 35 °C maize reading comes from three leaves only. Treat the small decline with caution.",
                ),
            ],
        ),
        section(
            "lab-conclusion",
            "Conclusion",
            "State what the data show and what to do next.",
            [
                para(
                    "lab-conc-1",
                    "Maize sustained higher net CO2 uptake than wheat at every temperature, and the advantage grew with heat. The results support the idea that the C4 pathway protects against photorespiration at high temperature.",
                ),
            ],
        ),
    ],
    user_edit=(
        "lab-methods",
        "lab-meth-1",
        para(
            "lab-meth-1",
            "Six plants of each species were grown for 21 days in a growth chamber with 14 hours of light a day. We measured net CO2 uptake on the youngest fully expanded leaf with a portable gas analyser, held at 400 ppm CO2, at 20, 25, 30 and 35 °C, letting each leaf settle for ten minutes before reading. Each value is the mean of three readings.",
        ),
    ),
    refine=(
        "lab-discussion",
        "lab-disc-1",
        para(
            "lab-disc-1",
            "The difference between the two species widened as temperature rose. At higher temperatures RuBisCO binds oxygen more readily, so wheat, which cannot concentrate CO2, loses more fixed carbon to photorespiration [@cite:ch3]. Maize avoids this loss because PEP carboxylase delivers CO2 to its bundle-sheath cells.",
        ),
    ),
    final_insert=(
        "lab-intro",
        "lab-intro-2",
        callout(
            "lab-intro-4",
            "tip",
            "Define photorespiration in one sentence before the hypotheses, for readers outside the course.",
        ),
    ),
    version_hours_ago=(52, 51, 30, 26, 24),
)

SLIDES = DocSpec(
    key="slides",
    kind="slides",
    title="Introduction to photosynthesis",
    theme="bold-pitch",
    subtitle="Biology 101, first-year lecture",
    settings={"slideCount": 8, "readingLevel": "undergrad", "tone": "friendly"},
    cites=[("ch3", "ch3")],
    sections=[
        section(
            "sl-1",
            "Introduction to photosynthesis",
            "Title slide.",
            [para("sl-1-a", "Biology 101, first-year lecture")],
            layout="title",
            notes="Welcome the class and say that today is about how plants make their own food.",
        ),
        section(
            "sl-2",
            "Why photosynthesis matters",
            "Explain why it is the base of most food chains.",
            [
                bullets(
                    "sl-2-a",
                    "It captures light energy as chemical energy",
                    "It releases the oxygen we breathe",
                    "It is the base of almost every food chain",
                )
            ],
            layout="title_bullets",
            notes="Ask: what would happen to a food web if plants stopped photosynthesising?",
        ),
        section(
            "sl-3",
            "Two stages, one process",
            "Introduce the light reactions and the Calvin cycle.",
            [
                bullets(
                    "sl-3-a",
                    "Light reactions: thylakoid membranes, make ATP and NADPH",
                    "Calvin cycle: stroma, builds sugar from CO2",
                    "The stages depend on each other",
                )
            ],
            layout="title_bullets",
            notes="Draw the chloroplast and mark both locations.",
        ),
        section(
            "sl-4",
            "The light reactions",
            "Photosystems, electron flow and ATP.",
            [
                bullets(
                    "sl-4-a",
                    "Photosystem II splits water and releases oxygen",
                    "Electron transport pumps protons into the thylakoid space",
                    "ATP synthase makes ATP; photosystem I makes NADPH",
                )
            ],
            layout="title_bullets",
            notes="Remind students that the oxygen comes from water.",
        ),
        section(
            "sl-5",
            "The Calvin cycle",
            "Fixation, reduction, regeneration.",
            [
                bullets(
                    "sl-5-a",
                    "Fixation: rubisco adds CO2 to RuBP",
                    "Reduction: ATP and NADPH make G3P",
                    "Regeneration: more ATP rebuilds RuBP",
                )
            ],
            layout="title_bullets",
            notes="Three CO2 in, one G3P out: use the counting example from the reading [@cite:ch3].",
        ),
        section(
            "sl-6",
            "C3, C4 and CAM compared",
            "A compact comparison table.",
            [
                table(
                    "sl-6-a",
                    "How the three strategies deal with photorespiration",
                    ["", "C3", "C4", "CAM"],
                    [
                        ["First product", "3-PGA", "Oxaloacetate", "Malic acid"],
                        ["Separation", "None", "In space", "In time"],
                        ["Examples", "Rice, wheat", "Maize, sugarcane", "Cacti, pineapple"],
                    ],
                )
            ],
            layout="table",
            notes="Give students two minutes to fill in the last row themselves.",
        ),
        section(
            "sl-7",
            "Photorespiration rises with heat",
            "Illustrative chart of the cost of oxygen binding.",
            [
                chart(
                    "sl-7-a",
                    "Illustrative values, not measurements",
                    ["20 °C", "25 °C", "30 °C", "35 °C"],
                    {"C3 plant": [8, 13, 21, 30], "C4 plant": [1, 1, 2, 3]},
                    "Share of fixed carbon lost (%)",
                )
            ],
            layout="chart",
            notes="Stress that the chart is a teaching illustration.",
        ),
        section(
            "sl-8",
            "Key takeaways",
            "Close with three sentences.",
            [],
            layout="title_bullets",
            status="outline",
        ),
    ],
    refine=(
        "sl-5",
        "sl-5-a",
        bullets(
            "sl-5-a",
            "Fixation: rubisco adds CO2 to RuBP",
            "Reduction: ATP and NADPH make G3P",
            "Regeneration: ATP rebuilds RuBP",
        ),
    ),
    user_edit=(
        "sl-3",
        "sl-3-a",
        bullets(
            "sl-3-a",
            "Light reactions: thylakoid membranes, make ATP and NADPH",
            "Calvin cycle: stroma, builds sugar from CO2",
            "Each stage depends on the other",
        ),
    ),
    version_hours_ago=(30, 29, 4, 2),
)

ESSAY = DocSpec(
    key="essay",
    kind="essay",
    title="Why do C4 plants thrive in heat?",
    theme="minimal",
    settings={
        "citationStyle": "apa",
        "readingLevel": "undergrad",
        "tone": "neutral",
        "targetWords": 600,
    },
    cites=[("ch3", "ch3")],
    sections=[
        section(
            "es-intro",
            "Introduction",
            "Pose the question.",
            [
                para(
                    "es-intro-1",
                    "Maize and sugarcane grow fastest in the hottest part of the year, while many crops slow down. The reason lies in how each plant handles a wasteful reaction of rubisco, the enzyme at the centre of photosynthesis.",
                )
            ],
        ),
        section(
            "es-body",
            "The problem with oxygen",
            "Explain photorespiration.",
            [
                para(
                    "es-body-1",
                    "Rubisco can bind oxygen instead of carbon dioxide, which wastes energy and releases carbon that was already fixed [@cite:ch3]. The effect grows on hot, dry days, when closed stomata lower the carbon dioxide inside the leaf.",
                )
            ],
        ),
        section(
            "es-solution",
            "A carbon dioxide pump",
            "Explain the C4 solution.",
            [
                para(
                    "es-sol-1",
                    "C4 plants fix carbon dioxide first with PEP carboxylase and pass it to bundle-sheath cells, where rubisco works in a carbon-dioxide-rich setting [@cite:ch3]. The price is extra ATP, which is easy to afford under strong light.",
                )
            ],
        ),
        section(
            "es-conclusion",
            "Conclusion",
            "Wrap up.",
            [
                para(
                    "es-conc-1",
                    "Heat tips rubisco toward oxygen, and the C4 pathway cancels that effect. That is why C4 plants thrive where it is hot and bright.",
                )
            ],
        ),
    ],
    version_hours_ago=(130, 129, 128),
    user_edit=(
        "es-intro",
        "es-intro-1",
        para(
            "es-intro-1",
            "Maize and sugarcane grow fastest in the hottest part of the year, while many other crops slow down. The reason lies in how each plant handles a wasteful reaction of rubisco, the enzyme at the centre of photosynthesis.",
        ),
    ),
)

NOTES = DocSpec(
    key="notes",
    kind="notes",
    title="Study notes: cellular respiration",
    theme="minimal",
    settings={"readingLevel": "undergrad", "tone": "friendly"},
    cites=[],
    sections=[
        section(
            "nt-1",
            "The three stages",
            "List the stages.",
            [
                bullets(
                    "nt-1-a",
                    "Glycolysis in the cytosol: 2 ATP net",
                    "Citric acid cycle in the mitochondrial matrix",
                    "Oxidative phosphorylation on the inner membrane: most of the ATP",
                )
            ],
        ),
        section(
            "nt-2",
            "Remember",
            "One exam tip.",
            [
                callout(
                    "nt-2-a",
                    "tip",
                    "Oxygen is only needed at the very end, as the final electron acceptor.",
                )
            ],
        ),
    ],
    version_hours_ago=(300, 299),
)

DOCS = (SLIDES, LAB_REPORT, ESSAY, NOTES)
