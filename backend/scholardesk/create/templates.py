"""Document templates (PRODUCT 4.1 gallery). A registry: a new template is one registered object."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Literal

from scholardesk.docmodel.blocks import new_id
from scholardesk.docmodel.model import (
    DocKind,
    DocSettings,
    Document,
    Section,
    SlideLayout,
    parse_block,
)
from scholardesk.registry import Registry, registry


@dataclass(frozen=True)
class Slot:
    title: str
    intent: str
    level: int = 1
    layout: SlideLayout | None = None
    # D-024: what the slot looks like filled in. `sample` blocks (no ids) and `example` (a title) are shown in the
    # gallery preview; only the sample pictures are copied into a new document, as replaceable images.
    example: str = ""
    sample: tuple[dict[str, Any], ...] = ()


@dataclass(frozen=True)
class Template:
    id: str
    label: str
    kind: DocKind
    description: str
    slots: tuple[Slot, ...]
    settings: dict[str, Any] = field(default_factory=dict)
    theme: str | None = None
    collection: Literal["classic", "core", "studio"] = "classic"
    audience: Literal["research", "teaching", "students", "work"] = "research"
    example: str = ""  # the preview's document title


TEMPLATES: Registry[Template] = registry("templates")


def _t(t: Template) -> Template:
    return TEMPLATES.register(t.id, t, label=t.label, kind=t.kind)


_t(
    Template(
        "lab_report",
        "Lab report",
        "report",
        "Aim, method, results and discussion of an experiment.",
        (
            Slot(
                "Abstract",
                "A 3-4 sentence summary of the aim, method and main finding.",
                sample=(
                    {
                        "type": "paragraph",
                        "text": "We measured how fast crystal violet fades in sodium hydroxide using absorbance at 590 nm. The reaction was pseudo-first-order in dye. The rate constant was 0.031 ± 0.002 s⁻¹ at 22 °C, within 6% of the published value.",
                    },
                ),
            ),
            Slot(
                "Introduction",
                "Background and the aim or hypothesis of the experiment.",
                sample=(
                    {
                        "type": "paragraph",
                        "text": "Crystal violet reacts with hydroxide ions to form a colourless product. Because the dye absorbs strongly at 590 nm, its concentration can be followed with a spectrophotometer, and the rate law found from how the absorbance falls over time.",
                    },
                ),
            ),
            Slot(
                "Materials and method",
                "What was used and the steps followed, so another person could repeat it.",
                sample=(
                    {
                        "type": "bullets",
                        "items": [
                            "2.5 × 10⁻⁵ M crystal violet, 0.10 M NaOH",
                            "Spectrophotometer set to 590 nm",
                            "Readings every 15 s for 5 minutes, three trials",
                        ],
                    },
                ),
            ),
            Slot(
                "Results",
                "What was observed or measured; present data in a table or chart.",
                sample=(
                    {
                        "type": "table",
                        "caption": "Rate constants from three trials",
                        "header": ["Trial", "k (s⁻¹)", "R²"],
                        "rows": [
                            ["1", "0.030", "0.998"],
                            ["2", "0.033", "0.997"],
                            ["3", "0.031", "0.999"],
                            ["Mean", "0.031", "—"],
                        ],
                    },
                ),
            ),
            Slot(
                "Discussion",
                "What the results mean, sources of error and how they compare with theory.",
                sample=(
                    {
                        "type": "paragraph",
                        "text": "The plot of ln(A) against time was linear in every trial, which supports a first-order dependence on the dye. The small spread between trials most likely comes from temperature drift in the cuvette.",
                    },
                ),
            ),
            Slot(
                "Conclusion",
                "Whether the aim was met, in two or three sentences.",
                sample=(
                    {
                        "type": "paragraph",
                        "text": "The reaction is first order in crystal violet, with k = 0.031 s⁻¹ at 22 °C.",
                    },
                ),
            ),
        ),
        {
            "tone": "formal",
            "readingLevel": "undergrad",
            "targetWords": 1500,
            "citationStyle": "apa",
        },
        "lab",
        collection="core",
        audience="students",
        example="The rate constant of crystal violet fading",
    )
)
_t(
    Template(
        "thesis_chapter",
        "Thesis chapter",
        "report",
        "A structured chapter with sections and citations.",
        (
            Slot(
                "Introduction",
                "What this chapter covers and how it connects to the research question.",
            ),
            Slot(
                "Background and related work", "Key prior work and the gap this research addresses."
            ),
            Slot(
                "Methodology", "Design, data and methods, with justification for the choices made."
            ),
            Slot("Findings", "The main results, organised around the research questions."),
            Slot("Discussion", "Interpretation, limitations and implications."),
            Slot("Summary", "A short recap that leads to the next chapter."),
        ),
        {"tone": "formal", "readingLevel": "graduate", "targetWords": 4000, "citationStyle": "apa"},
        "academic",
    )
)
_t(
    Template(
        "research_proposal",
        "Research proposal",
        "proposal",
        "Problem, aims, method, timeline and expected impact.",
        (
            Slot(
                "Summary",
                "The problem, the approach and the expected contribution in one paragraph.",
            ),
            Slot("Problem and motivation", "Why this matters and what is currently unknown."),
            Slot(
                "Aims and research questions",
                "Clear, answerable questions the project will address.",
            ),
            Slot("Method", "How the questions will be answered: data, tools and analysis."),
            Slot("Timeline", "Phases and milestones, ideally as a table."),
            Slot("Expected outcomes and impact", "What will exist at the end and who benefits."),
        ),
        {"tone": "formal", "readingLevel": "graduate", "targetWords": 2000, "citationStyle": "apa"},
        "modern",
    )
)
_t(
    Template(
        "essay",
        "Essay",
        "essay",
        "Introduction, argued body and conclusion.",
        (
            Slot("Introduction", "Hook, context and a clear thesis statement."),
            Slot("First argument", "The strongest point supporting the thesis, with evidence."),
            Slot("Second argument", "A second point, with evidence, that builds on the first."),
            Slot("Counter-argument", "The best objection and why the thesis still holds."),
            Slot(
                "Conclusion",
                "Restate the thesis in light of the argument and end with an implication.",
            ),
        ),
        {"tone": "neutral", "readingLevel": "undergrad", "targetWords": 1200},
        "minimal",
    )
)
_t(
    Template(
        "lesson_plan",
        "Lesson plan",
        "lesson_plan",
        "Objectives, activities and assessment for one lesson.",
        (
            Slot(
                "Learning objectives",
                "Three measurable things students will be able to do by the end.",
            ),
            Slot("Materials", "Everything the teacher and students need."),
            Slot("Warm-up", "A 5-minute activity that activates prior knowledge."),
            Slot("Main activity", "Step-by-step teaching sequence with timings."),
            Slot("Assessment", "How the teacher will check understanding, with sample questions."),
            Slot("Homework and extension", "Follow-up tasks for practice and for fast learners."),
        ),
        {"tone": "friendly", "readingLevel": "school", "targetWords": 900},
        "teacher",
    )
)
_t(
    Template(
        "cv",
        "CV / résumé",
        "cv",
        "A compact one-page CV.",
        (
            Slot("Profile", "Two or three sentences on who you are and what you offer."),
            Slot("Experience", "Roles in reverse order, each with achievements as bullets."),
            Slot("Education", "Qualifications with institutions and dates."),
            Slot("Skills", "Grouped skills, as bullets."),
        ),
        {"tone": "formal", "readingLevel": "undergrad", "targetWords": 450},
        "resume",
    )
)
_t(
    Template(
        "cover_letter",
        "Cover letter",
        "letter",
        "A one-page letter for a job application.",
        (
            Slot("Opening", "Say which role you are applying for and why you are interested."),
            Slot("Why you", "Two relevant strengths backed by concrete examples."),
            Slot("Closing", "Thank the reader and suggest next steps."),
        ),
        {"tone": "formal", "targetWords": 350},
        "resume",
    )
)
_t(
    Template(
        "business_plan",
        "Business plan",
        "proposal",
        "Problem, solution, market, model and finances.",
        (
            Slot("Executive summary", "The business in one paragraph."),
            Slot("Problem and solution", "Who has the problem, and how the product solves it."),
            Slot("Market", "Who the customers are and how large the market is."),
            Slot("Business model", "How the business makes money."),
            Slot("Operations and team", "How it will run day to day and who is involved."),
            Slot("Financial plan", "Costs, revenue forecast and funding needs; use a table."),
        ),
        {"tone": "persuasive", "readingLevel": "undergrad", "targetWords": 2500},
        "modern",
    )
)
_t(
    Template(
        "meeting_minutes",
        "Meeting minutes",
        "minutes",
        "Attendees, decisions and action items.",
        (
            Slot("Meeting details", "Date, time, place and attendees."),
            Slot("Agenda and discussion", "What was discussed, item by item."),
            Slot("Decisions", "What was decided."),
            Slot("Action items", "Who does what by when, as a table."),
        ),
        {"tone": "neutral", "targetWords": 500},
        "minimal",
    )
)
_t(
    Template(
        "study_notes",
        "Study notes",
        "notes",
        "Clear notes on a topic with key terms and examples.",
        (
            Slot("Overview", "What the topic is and why it matters."),
            Slot("Key ideas", "The main concepts, each explained simply."),
            Slot("Worked example", "One example that applies the ideas step by step."),
            Slot("Key terms", "A short glossary of the important vocabulary."),
            Slot("Review questions", "Five questions to test yourself."),
        ),
        {"tone": "friendly", "readingLevel": "school", "targetWords": 800},
        "minimal",
    )
)


def _sample_images(slot: Slot) -> list[Any]:
    """The slot's sample pictures as image blocks (they resolve to pictures bundled with the app)."""
    out = []
    for b in slot.sample:
        if b.get("type") == "image":
            out.append(
                parse_block(
                    {
                        "type": "image",
                        "id": new_id(),
                        "assetId": b["assetId"],
                        "alt": b.get("alt", ""),
                    }
                )
            )
    return out


def template_to_document(
    tpl: Template, *, language: str = "en", title: str | None = None
) -> Document:
    """A new document with the template's structure, layouts, look, settings and sample pictures. The text is
    left for the user or the AI to write (sample text is in English and only shown in the preview)."""
    return Document(
        kind=tpl.kind,
        title=title or tpl.label,
        language=language,
        themeId=tpl.theme or "academic",
        settings=DocSettings(**tpl.settings),
        sections=[
            Section(
                id=new_id(),
                title=s.title,
                level=s.level,
                layout=s.layout,
                intent=s.intent,
                status="outline",
                blocks=_sample_images(s),
            )
            for s in tpl.slots
        ],
    )


def preview_document(tpl: Template, *, language: str = "en") -> Document:
    """The template filled with its sample content, for the gallery. Never stored."""
    sections = []
    for s in tpl.slots:
        blocks = [parse_block({**b, "id": new_id()}) for b in s.sample]
        notes = None
        sections.append(
            Section(
                id=new_id(),
                title=s.example or s.title,
                level=s.level,
                layout=s.layout,
                intent=s.intent,
                status="done",
                blocks=blocks,
                notes=notes,
            )
        )
    return Document(
        kind=tpl.kind,
        title=tpl.example or tpl.label,
        language=language,
        themeId=tpl.theme or "academic",
        settings=DocSettings(**tpl.settings),
        sections=sections,
        authors=["Your Name"] if tpl.kind != "slides" else [],
    )


def describe(tpl: Template) -> dict[str, Any]:
    return {
        "id": tpl.id,
        "label": tpl.label,
        "kind": tpl.kind,
        "description": tpl.description,
        "theme": tpl.theme,
        "settings": tpl.settings,
        "collection": tpl.collection,
        "audience": tpl.audience,
        "example": tpl.example,
        "sections": [
            {
                "title": s.title,
                "intent": s.intent,
                "layout": s.layout,
                "pictures": len(_sample_images(s)),
            }
            for s in tpl.slots
        ],
    }


# The template collection of D-024 registers itself into TEMPLATES.
from scholardesk.create import template_library  # noqa: E402,F401
