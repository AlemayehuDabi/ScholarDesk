"""The template collection of D-024: "a template is everything". Each template sets the structure (slots with
intents), a layout for every slide, the look (a theme), the writing settings and sample pictures, and carries
sample content for its gallery preview. Registered into the same `templates` registry as the classic ones."""

from __future__ import annotations

from typing import Any

from scholardesk.create.templates import TEMPLATES, Slot, Template


def P(text: str) -> dict[str, Any]:
    return {"type": "paragraph", "text": text}


def L(*items: str, ordered: bool = False) -> dict[str, Any]:
    return {"type": "bullets", "items": list(items), "ordered": ordered}


def Hd(text: str) -> dict[str, Any]:
    return {"type": "heading", "level": 1, "text": text}


def Q(text: str, source: str | None = None) -> dict[str, Any]:
    return {"type": "quote", "text": text, "source": source}


def Img(scene: str, alt: str, caption: str | None = None) -> dict[str, Any]:
    return {"type": "image", "assetId": f"sample:{scene}", "alt": alt, "caption": caption}


def Bars(
    title: str,
    cats: list[str],
    values: list[float],
    series: str,
    caption: str | None = None,
    kind: str = "bar",
) -> dict[str, Any]:
    return {
        "type": "chart",
        "caption": caption,
        "chart": {
            "type": kind,
            "title": title,
            "categories": cats,
            "series": [{"name": series, "values": values}],
        },
    }


def Tbl(header: list[str], *rows: list[str]) -> dict[str, Any]:
    return {"type": "table", "header": header, "rows": [list(r) for r in rows]}


def S(title: str, intent: str, layout: str, example: str, *sample: dict[str, Any]) -> Slot:
    return Slot(title, intent, layout=layout, example=example, sample=tuple(sample))  # type: ignore[arg-type]


def reg(t: Template) -> None:
    TEMPLATES.register(t.id, t, label=t.label, kind=t.kind, replace=True)


# -- core: one template per common academic deck ------------------------------------------------------------
reg(
    Template(
        "thesis_defense",
        "Thesis defence",
        "slides",
        "Calm serif slides for a viva or PhD defence: one idea per slide.",
        (
            S(
                "Title",
                "Thesis title, candidate, supervisor and date.",
                "title",
                "Microplastics in urban rivers",
                P("Sources, transport and seasonal load across twelve sampling sites"),
                P("Your Name · Supervisor: Prof. Name · June 2026"),
            ),
            S(
                "Outline",
                "The five parts of the talk, in order.",
                "agenda",
                "Outline",
                L(
                    "Background and gap",
                    "Research questions",
                    "Method",
                    "Findings",
                    "Contributions and limits",
                    ordered=True,
                ),
            ),
            S(
                "Research question",
                "The central research question, in one sentence.",
                "statement",
                "Research question",
                Q(
                    "How much microplastic does an urban river carry — and when?",
                    "Answered through RQ1–RQ3",
                ),
            ),
            S(
                "Method",
                "Three stages of the method, each with what was done.",
                "steps",
                "Method",
                L(
                    "**Sampling**: 12 sites, monthly for 18 months, 100 L filtered per sample.",
                    "**Lab analysis**: density separation, then FTIR to identify polymer type.",
                    "**Modelling**: load regressed on rainfall and land use per catchment.",
                ),
            ),
            S(
                "Main finding",
                "The main finding as a chart, with a one-line takeaway.",
                "chart",
                "Load peaks in the wet season",
                P("Wet-season load is 3.1× the dry-season mean (particles per m³)."),
                Bars(
                    "Particles per m³",
                    ["Jan", "Mar", "May", "Jul", "Sep", "Nov"],
                    [22, 30, 48, 92, 74, 35],
                    "Load",
                ),
            ),
            S(
                "Contributions and limits",
                "What the thesis adds, and where it stops.",
                "two_column",
                "Contributions and limits",
                Hd("Contributions"),
                L(
                    "First 18-month series for the basin",
                    "Open polymer-ID dataset",
                    "Rainfall-based load model",
                ),
                Hd("Limits"),
                L("Particles under 50 µm not counted", "One basin only", "No sediment sampling"),
            ),
            S(
                "Thank you",
                "Thank the committee and invite questions.",
                "closing",
                "Thank you",
                P("Questions and discussion"),
                L("your.name@university.edu"),
            ),
        ),
        {"tone": "formal", "readingLevel": "graduate", "citationStyle": "apa", "slideCount": 15},
        "ivory",
        collection="core",
        audience="research",
        example="Microplastics in urban rivers",
    )
)

reg(
    Template(
        "lecture_slides",
        "Chalkboard lecture",
        "slides",
        "A dark board with bright key terms, built for a projector, with speaker notes.",
        (
            S(
                "Title",
                "Course, week, lecture title and length.",
                "title",
                "Cellular respiration",
                P("How cells turn glucose into usable energy"),
                P("Biology 101 · Week 3 · 50 minutes"),
            ),
            S(
                "Learning objectives",
                "Three measurable learning objectives.",
                "agenda",
                "By the end of today you can",
                L(
                    "Name the three stages of respiration",
                    "Say where each stage happens in the cell",
                    "Estimate the ATP yield of one glucose",
                    ordered=True,
                ),
            ),
            S(
                "Key terms",
                "Four key terms with one-line definitions.",
                "cards",
                "Key terms",
                L(
                    "**ATP**: the cell’s energy currency.",
                    "**Glycolysis**: glucose split into two pyruvate.",
                    "**Krebs cycle**: pyruvate broken down; carriers loaded.",
                    "**Electron transport**: carriers drive ATP synthase.",
                ),
            ),
            S(
                "The process",
                "The process in stages, with where and how much.",
                "steps",
                "Three stages",
                L(
                    "**Glycolysis**: cytoplasm · 2 ATP",
                    "**Krebs cycle**: mitochondrial matrix · 2 ATP",
                    "**Electron transport**: inner membrane · ~26 ATP",
                ),
            ),
            S(
                "Key number",
                "One memorable number and what it means.",
                "big_number",
                "Worth remembering",
                Hd("~30"),
                P("ATP from one molecule of glucose"),
                P("Older textbooks say 36–38; measured yields are lower."),
            ),
            S(
                "Quick check",
                "A quick multiple-choice question with one right answer (the answer goes in the notes).",
                "cards",
                "Where does glycolysis happen?",
                L(
                    "**A**: Mitochondrial matrix",
                    "**B**: Cytoplasm",
                    "**C**: Inner membrane",
                    "**D**: Nucleus",
                ),
            ),
            S(
                "Next time",
                "What comes next and what to prepare.",
                "closing",
                "Next week: photosynthesis",
                P("Read chapter 7 · Problem set 3 due Friday"),
            ),
        ),
        {"tone": "friendly", "readingLevel": "undergrad", "slideCount": 16},
        "chalk",
        collection="core",
        audience="teaching",
        example="Cellular respiration",
    )
)

reg(
    Template(
        "conference_talk",
        "Conference talk",
        "slides",
        "Big type and one red accent, readable from the back row. For 10–15 minute talks.",
        (
            S(
                "Title",
                "Title as a claim, subtitle, speaker and lab.",
                "title",
                "Cheap sensors, honest data",
                P("Calibrating low-cost PM2.5 sensors in three cities"),
                P("Your Name · Your Lab · Session 4B"),
            ),
            S(
                "The problem",
                "The number that makes the problem urgent.",
                "big_number",
                "The problem",
                Hd("99%"),
                P("of people breathe air above WHO guideline levels"),
                P("Source: WHO, 2022"),
            ),
            S(
                "The gap",
                "The gap your work fills, as one sentence.",
                "statement",
                "The gap",
                P("Low-cost sensors are everywhere. Their numbers are not yet trusted."),
            ),
            S(
                "The result",
                "The result that proves the claim, as a chart.",
                "chart",
                "Local calibration cuts error by two-thirds",
                P("RMSE in µg/m³ against reference monitors, 6 months."),
                Bars("Error (RMSE, µg/m³)", ["Raw", "Linear", "Ours"], [38, 21, 12], "RMSE"),
            ),
            S(
                "Next",
                "What happens next, in four steps.",
                "timeline",
                "Next",
                L(
                    "**2026**: open calibration models",
                    "**2027**: 10 more cities",
                    "**2027**: phone app for readings",
                    "**2028**: city dashboards",
                ),
            ),
            S(
                "Takeaway",
                "The takeaway in one line, and how to reach you.",
                "closing",
                "Calibrate locally. Publish the model.",
                P("Slides and code: your-lab.org/sensors"),
                L("your.name@lab.org"),
            ),
        ),
        {"tone": "persuasive", "readingLevel": "expert", "citationStyle": "ieee", "slideCount": 10},
        "signal",
        collection="core",
        audience="research",
        example="Cheap sensors, honest data",
    )
)

reg(
    Template(
        "classroom_lesson",
        "Classroom lesson",
        "slides",
        "Warm, rounded and playful, with a clear lesson flow from warm-up to exit ticket.",
        (
            S(
                "Title",
                "Subject, grade, lesson title and length.",
                "title",
                "Fractions on a number line",
                P("Maths · Grade 5 · Lesson 4 of 8"),
                P("45 minutes"),
            ),
            S(
                "Warm-up",
                "A 5-minute warm-up that wakes up prior knowledge.",
                "statement",
                "Warm-up · 5 min",
                P("Which is bigger: ½ or ⅓? Show it with a drawing."),
            ),
            S(
                "Key words",
                "Four words the class will use today, with child-friendly definitions.",
                "cards",
                "Words we’ll use",
                L(
                    "**Numerator**: the top number: how many parts.",
                    "**Denominator**: the bottom number: parts in a whole.",
                    "**Equivalent**: same value, different look.",
                    "**Number line**: a line that shows numbers in order.",
                ),
            ),
            S(
                "Activity",
                "The main activity as numbered steps.",
                "steps",
                "Today’s activity",
                L(
                    "**Fold**: fold your paper strip in half, then again.",
                    "**Mark**: mark halves, quarters and eighths.",
                    "**Place**: put the fraction cards on the line.",
                    "**Share**: explain one card to your partner.",
                ),
            ),
            S(
                "Exit ticket",
                "One question with one right answer (the answer goes in the notes).",
                "cards",
                "Which fraction is equal to 2/4?",
                L("**A**: 1/4", "**B**: 1/2", "**C**: 3/4", "**D**: 2/8"),
            ),
            S(
                "Well done",
                "Praise and homework.",
                "closing",
                "Great work today!",
                P("Homework: worksheet page 12"),
            ),
        ),
        {"tone": "friendly", "readingLevel": "school", "slideCount": 8},
        "meadow",
        collection="core",
        audience="teaching",
        example="Fractions on a number line",
    )
)

reg(
    Template(
        "project_pitch",
        "Project pitch",
        "slides",
        "Dark cards on a soft glow, made to win a grant panel or demo day.",
        (
            S(
                "Title",
                "Project name, one-line promise, amount and duration.",
                "title",
                "River Watch",
                P("Community-collected water-quality data, open to everyone"),
                P("Requested: $48,000 · 18 months"),
            ),
            S(
                "Problem and solution",
                "The problem and your solution, side by side.",
                "two_column",
                "Problem → solution",
                Hd("Today"),
                L(
                    "Rivers tested twice a year",
                    "Data locked in PDFs",
                    "Communities learn too late",
                ),
                Hd("With River Watch"),
                L(
                    "Weekly tests by trained volunteers",
                    "Open data portal and API",
                    "Alerts when levels rise",
                ),
            ),
            S(
                "Deliverables",
                "Three concrete deliverables.",
                "cards",
                "What we’ll deliver",
                L(
                    "**20 test kits**: placed with schools and clubs along the river.",
                    "**Open portal**: every reading public within a day.",
                    "**Training**: 60 volunteers certified to a shared protocol.",
                ),
            ),
            S(
                "Timeline",
                "Milestones by quarter.",
                "timeline",
                "Timeline",
                L(
                    "**Q1**: recruit and train",
                    "**Q2**: deploy 20 kits",
                    "**Q3**: launch portal",
                    "**Q4–Q6**: report and scale",
                ),
            ),
            S(
                "Budget",
                "Budget lines and the total, as a table.",
                "table",
                "Budget",
                Tbl(
                    ["Item", "Amount"],
                    ["Equipment", "$18,000"],
                    ["Coordinator (part-time)", "$21,000"],
                    ["Training", "$5,000"],
                    ["Open-access publication", "$4,000"],
                    ["Total", "$48,000"],
                ),
            ),
            S(
                "The ask",
                "The ask, in one line, and a contact.",
                "closing",
                "$48,000 to make river data public",
                P("Thank you"),
                L("team@riverwatch.example"),
            ),
        ),
        {
            "tone": "persuasive",
            "readingLevel": "undergrad",
            "citationStyle": "apa",
            "slideCount": 10,
        },
        "aurora",
        collection="core",
        audience="research",
        example="River Watch",
    )
)

reg(
    Template(
        "journal_club",
        "Journal club",
        "slides",
        "Newsprint, serif headlines and column rules for presenting and critiquing a paper.",
        (
            S(
                "The paper",
                "The paper’s question as a headline, and the full reference.",
                "title",
                "Does sleep consolidate memory?",
                P("Author A, Author B. Title of the paper. Journal. 2025;12(3):45–58."),
                P("Journal Club · No. 14 · Presented by Your Name"),
            ),
            S(
                "The claim",
                "The paper’s main claim, quoted or paraphrased.",
                "statement",
                "The claim",
                Q("One night of slow-wave sleep improves recall by about 20%.", "Abstract, p. 45"),
            ),
            S(
                "Key figure",
                "The key result and what it shows, as a chart.",
                "chart",
                "The key figure",
                P("Recall over 48 hours, sleep vs. wake groups (n = 64)."),
                Bars(
                    "Recall (%)",
                    ["0 h", "12 h", "24 h", "48 h"],
                    [62, 64, 75, 74],
                    "Sleep",
                    kind="line",
                ),
            ),
            S(
                "Verdict",
                "Strengths and weaknesses of the study.",
                "two_column",
                "Verdict",
                Hd("Strengths"),
                L("Pre-registered", "Polysomnography, not self-report", "Open data"),
                Hd("Weaknesses"),
                L("Students aged 18–24 only", "Single lab", "Word lists, not real tasks"),
            ),
            S(
                "Discussion",
                "Three questions to open the discussion.",
                "agenda",
                "For discussion",
                L(
                    "Would the effect survive a real exam?",
                    "What would a better control group be?",
                    "Should this change how we study?",
                    ordered=True,
                ),
            ),
        ),
        {"tone": "formal", "readingLevel": "graduate", "citationStyle": "ieee", "slideCount": 8},
        "broadsheet",
        collection="core",
        audience="students",
        example="Does sleep consolidate memory?",
    )
)

# -- studio: ten design languages ---------------------------------------------------------------------------
reg(
    Template(
        "visual_story",
        "Visual editorial",
        "slides",
        "A magazine feature: big photographs, serif headlines and captions.",
        (
            S(
                "Title",
                "Headline and standfirst beside a lead photograph.",
                "title",
                "The quiet return of the urban forest",
                P("How ten cities planted their way out of the heat — and what the data says now."),
                P("Words by Your Name · Photographs by Name"),
                Img("forest", "Mist over a stand of pines"),
            ),
            S(
                "Opening",
                "A pull quote that sets up the story.",
                "statement",
                "Opening",
                Q(
                    "We didn’t plant trees for beauty. We planted them because the asphalt was killing people.",
                    "A city forester, interviewed in March",
                ),
            ),
            S(
                "Chapter one",
                "A short story with one supporting photograph.",
                "image_text",
                "Shade is infrastructure",
                P(
                    "Street temperatures under a full canopy run up to 8 °C cooler than open pavement. In the hottest week of 2025, emergency calls in tree-poor districts were almost double those in leafy ones."
                ),
                Img("leaves", "Close-up of large leaves", "Leaf canopy, botanical garden."),
            ),
            S(
                "In pictures",
                "Three photographs with captions.",
                "gallery",
                "In pictures",
                Img("forest", "Pine forest", "The ridge plantation, year six."),
                Img("leaves", "Leaves", "Native understorey returns first."),
                Img("city", "City at night", "Heat maps are made after dark."),
            ),
            S(
                "Closing",
                "A closing line and where to read more.",
                "closing",
                "Plant for the summer after next.",
                P("The full feature and data: folio.example/forests"),
                L("Thank you"),
            ),
        ),
        {
            "tone": "friendly",
            "readingLevel": "undergrad",
            "citationStyle": "harvard",
            "slideCount": 12,
        },
        "folio",
        collection="studio",
        audience="research",
        example="The quiet return of the urban forest",
    )
)

reg(
    Template(
        "architecture_project",
        "Modern architecture",
        "slides",
        "Concrete grey on a blueprint grid with brass details. Precise and quiet.",
        (
            S(
                "Title",
                "Project name, site and a hero photograph of the building.",
                "title",
                "Riverside Mill",
                P("Adaptive reuse of an 1890s textile mill as a public library and studios."),
                P("Your Studio · Design review, Stage 3"),
                Img("facade", "Concrete facade with a grid of windows"),
            ),
            S(
                "Site",
                "Section divider: the site, its context, access and light.",
                "section_header",
                "Site",
                P("Context, access and light"),
            ),
            S(
                "Programme",
                "The building programme as blocks with areas.",
                "kpis",
                "Programme",
                L(
                    "**2,400 m²** public library across two floors",
                    "**1,100 m²** artist studios, north light",
                    "**650 m²** covered market hall",
                    "**380 m²** café and river terrace",
                ),
            ),
            S(
                "Existing conditions",
                "Existing conditions in photographs.",
                "gallery",
                "Existing conditions",
                Img("arches", "Brick arcade", "Ground-floor arcade — retained."),
                Img("stairs", "Stair in raking light", "Stair core — rebuilt."),
                Img("facade", "Facade", "Window grid — restored."),
            ),
            S(
                "Schedule of areas",
                "Schedule of areas with the total, as a table.",
                "table",
                "Schedule of areas",
                Tbl(
                    ["Level", "Use", "Area"],
                    ["Ground", "Market hall, café", "1,030 m²"],
                    ["First", "Library", "1,200 m²"],
                    ["Second", "Library, reading room", "1,200 m²"],
                    ["Third", "Studios", "1,100 m²"],
                    ["Total", "", "4,530 m²"],
                ),
            ),
            S(
                "Next stage",
                "Next stage and contact.",
                "closing",
                "Next: Stage 4 — technical design",
                P("Planning submission March 2027"),
                L("studio@example.org"),
            ),
        ),
        {"tone": "formal", "readingLevel": "expert", "slideCount": 14},
        "plan",
        collection="studio",
        audience="work",
        example="Riverside Mill",
    )
)

reg(
    Template(
        "documentary",
        "Cinematic story",
        "slides",
        "Full-bleed photographs under dark grades and amber titles. Every slide is a scene.",
        (
            S(
                "Opening frame",
                "Title over a full-bleed image, like an opening frame.",
                "image_full",
                "After the Flood",
                P("One river city, three years, forty voices."),
                Img("city", "A city skyline at night", "Still: the old harbour, 02:14."),
            ),
            S(
                "Chapter",
                "Chapter card over a darkened image.",
                "section_header",
                "The Night the Water Came",
                Img("forest", "Forest in mist"),
            ),
            S(
                "A voice",
                "A spoken line over an image, with who said it.",
                "image_full",
                "“The river was in my kitchen before the siren started.”",
                P("Mara, 71 — fisherwoman"),
                Img("ocean", "A grey sea under a pale sky"),
            ),
            S(
                "Scale",
                "One number, centred, on black.",
                "big_number",
                "In production since 2024",
                Hd("40"),
                P("interviews, 600 hours of footage, one city learning to live with water"),
            ),
            S(
                "Stills",
                "Three stills, like a contact sheet.",
                "gallery",
                "Stills",
                Img("ocean", "Sea", "Part I — The Night"),
                Img("city", "City", "Part II — The Return"),
                Img("mountains", "Mountains at dawn", "Part III — Higher Ground"),
            ),
            S(
                "Release",
                "Release date and contact.",
                "closing",
                "Coming 2027",
                P("Seeking a broadcast partner"),
                L("producer@example.org"),
            ),
        ),
        {"tone": "persuasive", "readingLevel": "undergrad", "slideCount": 12},
        "reel",
        collection="studio",
        audience="work",
        example="After the Flood",
    )
)

reg(
    Template(
        "swiss_report",
        "Swiss report",
        "slides",
        "A strict grid, flush-left type, huge numerals and three flat colours.",
        (
            S(
                "Title",
                "Title set large, with year and author.",
                "title",
                "How cities move",
                P("Walking, cycling and transit in 24 mid-sized cities"),
                P("Your Name · Mobility Lab · Report 2026"),
            ),
            S(
                "Findings",
                "Section numeral and title.",
                "section_header",
                "Findings",
                P("What changed between 2016 and 2026"),
            ),
            S(
                "Headline",
                "One number set very large.",
                "big_number",
                "Headline",
                Hd("+41%"),
                P("more trips by bicycle than ten years ago"),
                P("Median across 24 cities, 2016–2026."),
            ),
            S(
                "Mode share",
                "A chart with a one-line takeaway.",
                "chart",
                "Share of trips by mode",
                P("Cycling is the smallest mode but the fastest growing."),
                Bars(
                    "Share of trips (%)",
                    ["Car", "Transit", "Walk", "Bike"],
                    [46, 22, 19, 13],
                    "Share",
                ),
            ),
            S(
                "Recommendations",
                "Three recommendations in columns.",
                "steps",
                "Recommendations",
                L(
                    "**Connect**: close the gaps between existing lanes first.",
                    "**Protect**: physical separation on roads above 30 km/h.",
                    "**Measure**: count every lane, every month, in public.",
                ),
            ),
            S(
                "Data",
                "Contact and where to find the data.",
                "closing",
                "Data: mobility-lab.example",
                P("All figures CC BY 4.0"),
                L("your.name@lab.example"),
            ),
        ),
        {"tone": "neutral", "readingLevel": "expert", "citationStyle": "harvard", "slideCount": 12},
        "raster",
        collection="studio",
        audience="research",
        example="How cities move",
    )
)

reg(
    Template(
        "field_report",
        "Field report",
        "slides",
        "Moss, clay and sand, with photographs in soft rounded frames.",
        (
            S(
                "Title",
                "Title beside a photograph.",
                "title",
                "Wetlands, restored",
                P("Five years of bringing water, birds and peat back to the lower valley."),
                P("Your Name · Valley Wetland Trust"),
                Img("leaves", "Wetland plants"),
            ),
            S(
                "Hopeful number",
                "One hopeful number and what it means.",
                "big_number",
                "Since 2021",
                Hd("62"),
                P("bird species recorded on land that had nine"),
                P("Monthly transect counts, all seasons."),
            ),
            S(
                "What came back",
                "Three things the project restored.",
                "cards",
                "What came back",
                L(
                    "**Water**: drains blocked; the water table rose 40 cm.",
                    "**Peat**: carbon loss stopped on 120 hectares.",
                    "**Life**: otters seen again in 2025.",
                ),
            ),
            S(
                "A place",
                "A place and a short story, with a photograph.",
                "image_text",
                "Slow water is good water",
                P(
                    "We did not dig anything. We stopped the water leaving. Within two winters the old channels filled, and the rest followed."
                ),
                Img("mountains", "Valley at dawn", "The valley from the east ridge."),
            ),
            S(
                "Milestones",
                "Milestones over time.",
                "timeline",
                "Five years",
                L(
                    "**2021**: drains blocked",
                    "**2022**: first flooding",
                    "**2024**: peat stabilised",
                    "**2026**: otters breeding",
                ),
            ),
            S(
                "Visit",
                "Thanks and how to visit.",
                "closing",
                "Come and listen to it.",
                P("Open days every first Sunday"),
                L("hello@wetland.example"),
            ),
        ),
        {"tone": "friendly", "readingLevel": "undergrad", "citationStyle": "apa", "slideCount": 12},
        "terra",
        collection="studio",
        audience="research",
        example="Wetlands, restored",
    )
)

reg(
    Template(
        "luxury_brand",
        "Luxury minimal",
        "slides",
        "Ivory, ink and gold hairlines, arched photographs and a great deal of air.",
        (
            S(
                "Title",
                "Name, collection and season, centred.",
                "title",
                "Glass & Light",
                P("The 2027 Collection"),
                P("Maison Verre · Presented in Paris, January 2027"),
            ),
            S(
                "The idea",
                "An arched photograph beside a short essay.",
                "image_text",
                "Made slowly, to be kept",
                P(
                    "Each piece is blown by hand and finished over three days. We made fewer pieces this year, and made each one better."
                ),
                Img("silk", "Folds of ivory silk", "Study in ivory, atelier archive."),
            ),
            S(
                "Promise",
                "A short line, centred.",
                "statement",
                "Our promise",
                P("Nothing we make is meant to be replaced."),
            ),
            S(
                "Contents",
                "The collection as a refined contents list.",
                "agenda",
                "The collection",
                L(
                    "**Lumière**: pendant lights",
                    "**Onde**: vases and vessels",
                    "**Halo**: table lamps",
                    "**Atelier pieces**: by appointment",
                    ordered=True,
                ),
            ),
            S(
                "The house",
                "A second photograph with a short text.",
                "image_text",
                "Our rooms in the Marais",
                P("Open by appointment, Tuesday to Saturday."),
                Img("arches", "A quiet arcade", "Rue Vieille-du-Temple."),
            ),
            S(
                "Close",
                "A quiet close.",
                "closing",
                "Merci",
                P("maison-verre.example"),
                L("contact@maison-verre.example"),
            ),
        ),
        {"tone": "formal", "readingLevel": "undergrad", "slideCount": 10},
        "atelier",
        collection="studio",
        audience="work",
        example="Glass & Light",
    )
)

reg(
    Template(
        "creative_pitch",
        "Creative studio",
        "slides",
        "Electric blue, acid green and pink stickers. Loud on purpose.",
        (
            S(
                "Title",
                "A loud title.",
                "title",
                "Turn it up.",
                P("A new identity for Campus Radio 98.4"),
                P("Studio Name · Your Name · Spring term"),
            ),
            S(
                "Insight",
                "The insight, in one punchy line.",
                "statement",
                "The insight",
                P("Nobody listens to the radio. Everybody listens to people they like."),
            ),
            S(
                "Ideas",
                "Three ideas as stickers.",
                "cards",
                "Three big ideas",
                L(
                    "**Faces first**: every host gets a colour, a sound and a sticker.",
                    "**Live everywhere**: shows clip straight to short video.",
                    "**Loud merch**: tote bags people actually want.",
                ),
            ),
            S(
                "Plan",
                "The plan in three steps.",
                "steps",
                "The plan",
                L(
                    "**Week 1**: logo, colours and sound.",
                    "**Week 3**: host stickers and socials.",
                    "**Week 6**: launch party, live.",
                ),
            ),
            S(
                "Thanks",
                "A loud thank-you.",
                "closing",
                "Thanks! Questions?",
                P("studio-name.example"),
                L("@studioname"),
            ),
        ),
        {"tone": "friendly", "readingLevel": "undergrad", "slideCount": 8},
        "riot",
        collection="studio",
        audience="students",
        example="Turn it up.",
    )
)

reg(
    Template(
        "data_story",
        "Data story",
        "slides",
        "Information design: number tiles, charts and a calm categorical palette.",
        (
            S(
                "Title",
                "Title, what was measured and how many responded.",
                "title",
                "Student Wellbeing 2026",
                P("What 4,812 students told us about sleep, money and belonging"),
                P("Institutional Research Office · Survey report, n = 4,812"),
            ),
            S(
                "At a glance",
                "Four headline numbers with change since last year.",
                "kpis",
                "At a glance",
                L(
                    "**71%** feel they belong (+6 pts)",
                    "**6.4 h** average sleep (−0.3 h)",
                    "**38%** work 15+ h a week (+4 pts)",
                    "**1 in 5** skipped meals to save money",
                ),
            ),
            S(
                "Breakdown",
                "A part-to-whole breakdown, as a pie chart.",
                "chart",
                "Where students turn for help",
                P("1 in 9 told no one. That group reported the lowest belonging scores."),
                Bars(
                    "Where students turn for help",
                    ["Friends", "Family", "University services", "No one"],
                    [44, 27, 18, 11],
                    "Share",
                    kind="pie",
                ),
            ),
            S(
                "Comparison",
                "A comparison chart with one takeaway.",
                "chart",
                "Hours of paid work per week",
                P("38% now work 15 hours or more — the level linked to lower grades."),
                Bars(
                    "Students (%)",
                    ["0", "1–9", "10–14", "15–24", "25+"],
                    [31, 18, 13, 24, 14],
                    "Students",
                ),
            ),
            S(
                "Method",
                "How the data was collected, as a flow.",
                "steps",
                "Method",
                L(
                    "**Invite**: 22,000 students, by email",
                    "**Respond**: 4,812 complete (22%)",
                    "**Weight**: by year, faculty and gender",
                    "**Report**: ±1.4 pts at 95% confidence",
                ),
            ),
            S(
                "Explore",
                "Where to explore the data.",
                "closing",
                "Explore every chart",
                P("dashboards.example.edu/wellbeing"),
                L("research@example.edu"),
            ),
        ),
        {"tone": "neutral", "readingLevel": "undergrad", "citationStyle": "apa", "slideCount": 12},
        "metric",
        collection="studio",
        audience="research",
        example="Student Wellbeing 2026",
    )
)

reg(
    Template(
        "travel_journal",
        "Travel & fieldwork",
        "slides",
        "Landscape photographs, coordinates and field-journal captions.",
        (
            S(
                "Opening",
                "Place name over a landscape, with coordinates.",
                "image_full",
                "The Skeleton Coast",
                P("Field notes from a season among the dunes, 2026 · 19.0° S, 12.8° E"),
                Img("dunes", "Desert dunes at sunset", "Dune sea near Torra Bay, 18:40."),
            ),
            S(
                "The route",
                "The route as stops along the way.",
                "timeline",
                "640 km in 21 days",
                L(
                    "**Swakopmund**: day 1 — supplies",
                    "**Cape Cross**: day 4 — seal colony",
                    "**Torra Bay**: day 11 — dune camp",
                    "**Möwe Bay**: day 19 — research station",
                ),
            ),
            S(
                "A place",
                "One place, one photograph, a short journal entry.",
                "image_text",
                "Where the fog comes in",
                P(
                    "Every morning the cold current pushes fog twenty kilometres inland. Beetles, lichens and our tents drink from it."
                ),
                Img("ocean", "Cold Atlantic coastline", "Fog bank at 07:10."),
            ),
            S(
                "From the notebook",
                "Three photographs from the journey.",
                "gallery",
                "From the notebook",
                Img("dunes", "Dunes", "Barchan dunes, day 12."),
                Img("mountains", "Ridge at dawn", "Inland ridge, day 15."),
                Img("ocean", "Coast", "Shipwreck coast, day 18."),
            ),
            S(
                "Journal",
                "A journal line as a quote.",
                "statement",
                "Journal · Day 19",
                P("Nothing here is empty. It is only very quiet."),
            ),
            S(
                "Field log",
                "Thanks and the full field log.",
                "closing",
                "Read the full field log",
                P("fieldnotes.example/skeleton-coast"),
                L("Your Name · Geography Dept."),
            ),
        ),
        {"tone": "friendly", "readingLevel": "undergrad", "slideCount": 12},
        "atlas",
        collection="studio",
        audience="research",
        example="The Skeleton Coast",
    )
)

reg(
    Template(
        "lab_meeting",
        "Lab meeting",
        "slides",
        "Research imagery with figure numbers, method steps and fine hairlines.",
        (
            S(
                "Title",
                "Title beside a research image with a figure label.",
                "title",
                "Tracking neural stem cells as they wake",
                P("Live imaging of quiescence exit in the adult hippocampus"),
                P("Your Name · Lab of Name · Lab meeting, 4 December 2026"),
                Img("cells", "Fluorescence micrograph of cells"),
            ),
            S(
                "Pipeline",
                "The method as a pipeline.",
                "steps",
                "Pipeline",
                L(
                    "**Label**: inducible GFP reporter",
                    "**Image**: two-photon, every 6 h for 10 days",
                    "**Track**: automated lineage tracing",
                    "**Classify**: quiescent, active, lost",
                ),
            ),
            S(
                "Key figure",
                "A key figure with three notes.",
                "chart",
                "Most cells wake once — and then stop",
                L(
                    "72% divide only once or twice",
                    "Re-entry peaks at day 3",
                    "Lost cells cluster near vessels",
                ),
                Bars(
                    "Cells still dividing (%)",
                    ["d0", "d2", "d4", "d6", "d8", "d10"],
                    [100, 64, 38, 22, 15, 11],
                    "Dividing",
                    kind="line",
                ),
            ),
            S(
                "Where this leaves us",
                "What we know and what we don’t.",
                "two_column",
                "Where this leaves us",
                Hd("Shown"),
                L(
                    "Single-cell tracking for 10 days",
                    "Exit is rare and brief",
                    "Niche position matters",
                ),
                Hd("Open"),
                L(
                    "What triggers the exit?",
                    "Is it the same in ageing?",
                    "Can it be extended safely?",
                ),
            ),
            S(
                "Thank you",
                "Acknowledgements and contact.",
                "closing",
                "Thank you",
                P("Funded by Agency grant no. 000000 · Imaging Core Facility"),
                L("your.name@institute.example"),
            ),
        ),
        {"tone": "formal", "readingLevel": "expert", "citationStyle": "ieee", "slideCount": 16},
        "lumen",
        collection="studio",
        audience="research",
        example="Tracking neural stem cells as they wake",
    )
)
