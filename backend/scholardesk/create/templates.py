"""Document templates (PRODUCT 4.1 gallery). A registry: a new template is one registered object."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

from scholardesk.docmodel.blocks import new_id
from scholardesk.docmodel.model import DocKind, DocSettings, Document, Section, SlideLayout
from scholardesk.registry import Registry, registry


@dataclass(frozen=True)
class Slot:
    title: str
    intent: str
    level: int = 1
    layout: SlideLayout | None = None


@dataclass(frozen=True)
class Template:
    id: str
    label: str
    kind: DocKind
    description: str
    slots: tuple[Slot, ...]
    settings: dict[str, Any] = field(default_factory=dict)
    theme: str | None = None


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
            Slot("Abstract", "A 3-4 sentence summary of the aim, method and main finding."),
            Slot("Introduction", "Background and the aim or hypothesis of the experiment."),
            Slot(
                "Materials and method",
                "What was used and the steps followed, so another person could repeat it.",
            ),
            Slot("Results", "What was observed or measured; present data in a table or chart."),
            Slot(
                "Discussion",
                "What the results mean, sources of error and how they compare with theory.",
            ),
            Slot("Conclusion", "Whether the aim was met, in two or three sentences."),
        ),
        {
            "tone": "formal",
            "readingLevel": "undergrad",
            "targetWords": 1500,
            "citationStyle": "apa",
        },
        "academic",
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
_t(
    Template(
        "lecture_slides",
        "Lecture slides",
        "slides",
        "A teaching deck with speaker notes.",
        (
            Slot("Title", "Title and subtitle for the lecture.", layout="title"),
            Slot(
                "Why this matters",
                "Motivate the topic with a question or short story.",
                layout="title_bullets",
            ),
            Slot(
                "Key concept 1",
                "The first main idea with a simple explanation.",
                layout="title_bullets",
            ),
            Slot("Key concept 2", "The second main idea.", layout="title_bullets"),
            Slot("Example", "A worked example or case.", layout="title_bullets"),
            Slot("Summary", "Three take-aways.", layout="title_bullets"),
        ),
        {"tone": "friendly", "slideCount": 6},
        "bold-pitch",
    )
)


def template_to_document(
    tpl: Template, *, language: str = "en", title: str | None = None
) -> Document:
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
            )
            for s in tpl.slots
        ],
    )


def describe(tpl: Template) -> dict[str, Any]:
    return {
        "id": tpl.id,
        "label": tpl.label,
        "kind": tpl.kind,
        "description": tpl.description,
        "theme": tpl.theme,
        "settings": tpl.settings,
        "sections": [{"title": s.title, "intent": s.intent} for s in tpl.slots],
    }
