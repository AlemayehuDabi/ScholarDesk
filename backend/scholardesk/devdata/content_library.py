"""Sample library documents for the seed. All text is original and fictional: titles and authors are made up and
the files say so in their metadata. The science (photosynthesis, C3/C4/CAM, respiration) is accurate."""

from __future__ import annotations

from dataclasses import dataclass

from scholardesk.devdata.samplefiles import PageSpec, SampleFile, SectionSpec, SlideSpec

BIOLOGY = "Biology 101"
THESIS = "Thesis: drought tolerance"
HANDOUTS = "Lecture handouts"
UNSORTED = "Unsorted"
COLLECTIONS = [BIOLOGY, THESIS, HANDOUTS, UNSORTED]


@dataclass(frozen=True)
class LibraryItem:
    file: SampleFile
    collection: str
    age_days: float  # when it was "added", counted back from now
    expect_ready: bool = True


CHAPTER3 = SampleFile(
    key="ch3",
    filename="plant-biology-ch3-photosynthesis.pdf",
    kind="pdf",
    title="Plant Biology, chapter 3: Photosynthesis",
    author="R. Okafor",
    year=2023,
    pages=(
        PageSpec(
            "3.1 Photosynthesis turns light into chemical energy",
            (
                "Photosynthesis is the process by which plants, algae and some bacteria convert light energy into "
                "chemical energy stored in sugar. In plants it takes place in chloroplasts, organelles whose inner "
                "membranes are stacked into thylakoids surrounded by a fluid called the stroma.",
                "The overall reaction combines carbon dioxide and water to make glucose and oxygen. It is usually "
                "divided into two linked stages: the light reactions, which occur in the thylakoid membranes, and "
                "the Calvin cycle, which occurs in the stroma.",
                "The light reactions capture energy from sunlight and store it in ATP and NADPH. The Calvin cycle "
                "uses that ATP and NADPH to build sugar from carbon dioxide, which is why it is sometimes called "
                "the carbon reactions.",
            ),
        ),
        PageSpec(
            "3.2 The light reactions",
            (
                "Chlorophyll and other pigments in photosystem II absorb photons and excite electrons. Water is "
                "split to replace the lost electrons, releasing oxygen as a by-product. The excited electrons pass "
                "along an electron transport chain between the two photosystems.",
                "As electrons move down the chain, protons are pumped from the stroma into the thylakoid space. The "
                "resulting proton gradient drives ATP synthase, which makes ATP in a process called chemiosmosis. "
                "At photosystem I the electrons are energized again and finally reduce NADP+ to NADPH.",
            ),
        ),
        PageSpec(
            "3.3 The Calvin cycle",
            (
                "The Calvin cycle has three phases. In carbon fixation the enzyme rubisco attaches carbon dioxide "
                "to the five-carbon sugar ribulose bisphosphate (RuBP). The unstable six-carbon product splits "
                "immediately into two molecules of 3-phosphoglycerate (3-PGA).",
                "In the reduction phase, ATP and NADPH convert 3-PGA into glyceraldehyde 3-phosphate (G3P). For "
                "every three molecules of carbon dioxide that enter the cycle, six molecules of G3P are made, but "
                "only one leaves the cycle as net product. The other five are used in the regeneration phase, which "
                "uses more ATP to rebuild RuBP.",
                "Because the first stable product is a three-carbon compound, plants that rely on this pathway "
                "alone are called C3 plants. Rice, wheat and soybeans are C3 plants.",
            ),
        ),
        PageSpec(
            "3.4 Photorespiration",
            (
                "Rubisco can also bind oxygen in place of carbon dioxide. This reaction, called photorespiration, "
                "consumes ATP and releases carbon dioxide that the plant has already fixed, so it wastes energy "
                "without producing sugar.",
                "Photorespiration becomes more frequent on hot, dry days. When stomata close to save water, carbon "
                "dioxide inside the leaf falls and oxygen rises, which tips the balance toward oxygen binding. In "
                "many C3 plants photorespiration can reduce photosynthetic output by a quarter or more.",
            ),
        ),
        PageSpec(
            "3.5 C4 plants",
            (
                "C4 plants reduce photorespiration by separating carbon capture from the Calvin cycle in space. In "
                "mesophyll cells the enzyme PEP carboxylase fixes carbon dioxide into a four-carbon compound, "
                "oxaloacetate. PEP carboxylase has a much higher affinity for carbon dioxide than rubisco and no "
                "affinity for oxygen.",
                "The four-carbon compound is carried into bundle-sheath cells, where it releases carbon dioxide "
                "around rubisco. Because carbon dioxide is concentrated there, rubisco rarely binds oxygen. Maize "
                "and sugarcane are C4 plants, and they do well in hot, bright conditions. The cost is extra ATP "
                "for every carbon dioxide molecule that is delivered.",
            ),
        ),
        PageSpec(
            "3.6 CAM plants",
            (
                "CAM plants such as cacti and pineapple separate the steps in time instead of space. They open "
                "their stomata at night, fix carbon dioxide into organic acids such as malic acid, and store the "
                "acids in vacuoles.",
                "During the day the stomata stay closed to save water. The stored acids release carbon dioxide to "
                "the Calvin cycle in the same cells. CAM lets plants survive in very dry habitats, but their growth "
                "is slow.",
            ),
        ),
    ),
)

LECTURE7 = SampleFile(
    key="lecture7",
    filename="lecture-07-the-light-reactions.pptx",
    kind="pptx",
    title="Lecture 7: The light reactions",
    author="Dr. Haile",
    slides=(
        SlideSpec(
            "Lecture 7: The light reactions",
            ("Biology 101, week 7",),
            "Start by drawing a chloroplast on the board.",
        ),
        SlideSpec(
            "Where the light reactions happen",
            (
                "Thylakoid membranes inside the chloroplast",
                "Two photosystems, II and I, linked by an electron transport chain",
                "Products: ATP, NADPH and oxygen",
            ),
            "Ask students where the Calvin cycle happens, then link the two stages.",
        ),
        SlideSpec(
            "Photosystem II",
            (
                "Absorbs light best at 680 nm",
                "Splits water to replace the electrons it loses",
                "Releases oxygen and protons into the thylakoid space",
            ),
            "The oxygen we breathe comes from water, not from carbon dioxide. Students often mix this up.",
        ),
        SlideSpec(
            "The electron transport chain",
            (
                "Electrons move through plastoquinone, the cytochrome complex and plastocyanin",
                "Energy released on the way pumps protons into the thylakoid space",
            ),
            "",
        ),
        SlideSpec(
            "Chemiosmosis",
            (
                "Protons build up inside the thylakoid space",
                "They flow back through ATP synthase",
                "The flow drives the production of ATP from ADP and phosphate",
            ),
            "Compare with a water wheel turned by a dam.",
        ),
        SlideSpec(
            "Photosystem I and NADPH",
            (
                "Absorbs light best at 700 nm",
                "Electrons are passed to ferredoxin",
                "NADP+ reductase uses them to make NADPH",
            ),
            "",
        ),
        SlideSpec(
            "Cyclic electron flow",
            (
                "Electrons loop back around photosystem I",
                "Makes extra ATP but no NADPH",
                "Helps balance the ATP to NADPH ratio the Calvin cycle needs",
            ),
            "Optional: only if there is time.",
        ),
        SlideSpec(
            "Summary",
            (
                "Light energy becomes chemical energy in ATP and NADPH",
                "Oxygen is released as a by-product of splitting water",
                "ATP and NADPH power the Calvin cycle",
            ),
            "Set the reading for chapter 3.3 before the next lecture.",
        ),
    ),
)


def _paper(
    key: str,
    title: str,
    author: str,
    year: int,
    journal: str,
    doi_suffix: str,
    abstract_and_intro: tuple[str, ...],
    methods: tuple[str, ...],
    results: tuple[str, ...],
) -> SampleFile:
    byline = f"{author}. {journal}, {year}. doi:10.5555/{doi_suffix}"
    return SampleFile(
        key=key,
        filename=f"{key}.pdf",
        kind="pdf",
        title=title,
        author=author,
        year=year,
        pages=(
            PageSpec(title, (byline, *abstract_and_intro)),
            PageSpec("Methods", methods),
            PageSpec("Results and discussion", results),
        ),
    )


PAPER_SANDOVAL = _paper(
    "sandoval-2004-c4-evolution",
    "The evolution of C4 photosynthesis: a synthesis",
    "M. Sandoval",
    2004,
    "Plant Evolution Review",
    "sample.2004.001",
    (
        "Abstract. C4 photosynthesis has arisen many times in flowering plants. We ask why and how the C4 pathway "
        "evolved so many separate times, and what conditions favoured it.",
        "The pathway concentrates carbon dioxide around rubisco and so reduces photorespiration. Understanding its "
        "repeated origins helps explain why C4 species dominate warm grasslands today.",
    ),
    (
        "We reviewed phylogenetic, fossil and physiological evidence from 19 plant families. The sample comprised "
        "45 independent C4 lineages identified from published phylogenies, together with their closest C3 relatives.",
        "Origin dates were estimated from molecular clocks calibrated with fossil evidence. Physiological data came "
        "from leaf gas-exchange measurements reported in earlier studies.",
    ),
    (
        "Low atmospheric carbon dioxide combined with heat and aridity favoured the origin of C4 photosynthesis. "
        "Most lineages arose in the last 30 million years, after carbon dioxide levels fell.",
        "At the same leaf temperature, C4 plants reach water-use efficiency roughly 1.5 to 2 times that of C3 plants, "
        "because they lose less water for each unit of carbon gained.",
        "Limitations. Origin dates rest on molecular clocks with wide error ranges, so the order of events in some "
        "families remains uncertain.",
    ),
)
PAPER_LINDQVIST = _paper(
    "lindqvist-2009-c4-water-stress",
    "C4 photosynthesis and water stress",
    "H. Lindqvist",
    2009,
    "Annals of Plant Physiology",
    "sample.2009.014",
    (
        "Abstract. Is C4 photosynthesis more or less sensitive to drought than C3 photosynthesis? We combine "
        "published leaf-level studies to compare how the two types respond as water becomes scarce.",
        "Because C4 plants are common in dry habitats, many assume they tolerate drought better. The evidence is "
        "less clear once the severity of the drought is taken into account.",
    ),
    (
        "We synthesised 31 published leaf gas-exchange studies, mostly of C4 grasses and maize, that reported "
        "photosynthesis under controlled soil water deficits.",
        "Studies were grouped by drought severity and duration, and the response of each species was expressed "
        "relative to its well-watered rate.",
    ),
    (
        "C4 species kept their water-use advantage under mild drought, but metabolic limits appeared under severe "
        "stress, when photosynthesis fell steeply.",
        "Leaf water-use efficiency of C4 plants was roughly 1.5 to 2 times that of C3 plants across the studies "
        "that measured both.",
        "Limitations. Most studies were pot experiments with short drought cycles, which may not match drought in "
        "the field.",
    ),
)
PAPER_ACHEBE = _paper(
    "achebe-2007-drought-single-species",
    "Drought constraints on C4 photosynthesis within one grass species",
    "T. Achebe",
    2007,
    "Journal of Experimental Grass Biology",
    "sample.2007.032",
    (
        "Abstract. Does the C4 advantage survive drought within a single species? We exploit a grass that contains "
        "both C3 and C4 forms to compare the two pathways in the same genetic background.",
        "Comparing species confounds the pathway with many other differences. A single species with both forms "
        "gives a cleaner test.",
    ),
    (
        "We used a controlled greenhouse drought with gas exchange and chlorophyll fluorescence measurements. The "
        "sample was C3 and C4 subspecies, with 8 plants per treatment.",
        "Water was withheld gradually over three weeks and photosynthesis was measured every second day.",
    ),
    (
        "The C4 subspecies lost its photosynthetic advantage under severe drought. Under well-watered conditions "
        "it had higher water-use efficiency than the C3 subspecies, but this difference disappeared as stress grew.",
        "Limitations. A single species was studied in greenhouse conditions only, so results may not transfer to "
        "field populations.",
    ),
)
PAPER_WHITFIELD = _paper(
    "whitfield-2014-wue-pathway",
    "Increasing water use efficiency along the C3 to C4 pathway",
    "J. Whitfield",
    2014,
    "Journal of Experimental Grass Biology",
    "sample.2014.007",
    (
        "Abstract. How does stomatal behaviour change between C3, intermediate and C4 species? We measure gas "
        "exchange across a genus that spans the whole evolutionary transition.",
        "Intermediate species share some features of C4 photosynthesis, so they show how water-use efficiency may "
        "have risen step by step.",
    ),
    (
        "We fitted a stomatal optimisation model to measurements on 11 Flaveria species, from fully C3 to fully "
        "C4, grown under common conditions.",
        "Gas exchange was recorded at several light levels and the model was fitted separately for each species.",
    ),
    (
        "Water-use efficiency rose step by step along the pathway, not only at full C4. Intermediate species "
        "already gained part of the advantage.",
        "The pattern suggests that the C4 pathway evolved through a series of small improvements, each of which "
        "saved water.",
        "Limitations. The model assumes constant leaf temperature, which is rarely true outdoors.",
    ),
)
PAPER_NAKAMURA = _paper(
    "nakamura-2011-stomatal-traits",
    "Stomatal trait diversity amongst grasses",
    "K. Nakamura",
    2011,
    "Plant Evolution Review",
    "sample.2011.021",
    (
        "Abstract. Do photosynthetic pathway and habitat explain differences in stomatal traits among grasses? We "
        "compare stomata across species from open and shaded habitats.",
        "Stomata control both carbon gain and water loss, so their size and density are central to drought "
        "tolerance.",
    ),
    (
        "We made a common-garden comparison of 62 grass species grown together for one season. Stomatal density "
        "and size were measured on the youngest fully expanded leaf.",
        "Species were classified by photosynthetic pathway and by the habitat they come from.",
    ),
    (
        "C4 grasses tended to have smaller and denser stomata than C3 grasses, and habitat explained part of the "
        "variation within each group.",
        "Smaller stomata can open and close faster, which may help C4 grasses match water loss to carbon demand.",
        "Limitations. Plants were grown for a single season, so effects of year-to-year variation are unknown.",
    ),
)
PAPERS = (PAPER_SANDOVAL, PAPER_LINDQVIST, PAPER_ACHEBE, PAPER_WHITFIELD, PAPER_NAKAMURA)

RESPIRATION_GUIDE = SampleFile(
    key="respiration",
    filename="cellular-respiration-study-guide.docx",
    kind="docx",
    title="Cellular respiration: study guide",
    author="Biology 101 teaching team",
    sections=(
        SectionSpec(
            "Glycolysis",
            (
                "Glycolysis takes place in the cytosol and breaks one molecule of glucose into two molecules of "
                "pyruvate. It makes a net gain of 2 ATP and 2 NADH and does not need oxygen.",
            ),
        ),
        SectionSpec(
            "The citric acid cycle",
            (
                "Pyruvate enters the mitochondrial matrix, where it is converted to acetyl-CoA. The citric acid "
                "cycle then completes the oxidation of glucose, releasing carbon dioxide and producing NADH, "
                "FADH2 and a small amount of ATP.",
            ),
        ),
        SectionSpec(
            "Oxidative phosphorylation",
            (
                "NADH and FADH2 give their electrons to the electron transport chain in the inner mitochondrial "
                "membrane. Oxygen is the final electron acceptor and combines with protons to form water. The "
                "proton gradient drives ATP synthase, which makes most of the cell's ATP, roughly 26 to 28 "
                "molecules per glucose.",
            ),
        ),
        SectionSpec(
            "Fermentation",
            (
                "Without oxygen, cells regenerate NAD+ by fermentation so that glycolysis can continue. Lactic acid "
                "fermentation produces lactate, and alcohol fermentation produces ethanol and carbon dioxide. "
                "Fermentation yields only the 2 ATP made in glycolysis.",
            ),
        ),
    ),
)

WEEK9_NOTES = SampleFile(
    key="notes-week9",
    filename="my-notes-week-9.md",
    kind="md",
    title="My notes, week 9",
    markdown=(
        "# My notes, week 9\n\n"
        "## Highlights from the reading\n\n"
        "Rubisco fixes carbon dioxide in the Calvin cycle, but it also binds oxygen. That wasteful reaction is "
        "photorespiration, and it gets worse when it is hot and dry.\n\n"
        "C4 plants avoid most of it by fixing carbon dioxide first with PEP carboxylase in the mesophyll and "
        "delivering it to the bundle-sheath cells. CAM plants do the same job by opening their stomata at night "
        "instead.\n\n"
        "## Questions for the lab\n\n"
        "Why did maize keep its uptake above 30 degrees while wheat did not? Check the temperature response curve "
        "and compare it with the C4 pathway notes.\n"
    ),
)

PLANT_ANATOMY = SampleFile(
    key="plant-anatomy",
    filename="plant-anatomy-leaves-and-stomata.epub",
    kind="epub",
    title="Plant Anatomy: Leaves and Stomata",
    author="L. Mensah",
    sections=(
        SectionSpec(
            "Leaf anatomy",
            (
                "A leaf is covered by an epidermis with a waxy cuticle that limits water loss. Beneath it, the "
                "mesophyll holds most of the chloroplasts: palisade cells below the upper surface capture light, "
                "and spongy cells below them leave air spaces for gas exchange.",
                "Vascular bundles, the veins, bring water and minerals in through the xylem and carry sugar out "
                "through the phloem. In C4 plants a ring of bundle-sheath cells surrounds each bundle, an "
                "arrangement called Kranz anatomy.",
            ),
        ),
        SectionSpec(
            "Stomata and guard cells",
            (
                "Stomata are pores in the epidermis, each flanked by two guard cells. When guard cells take up "
                "potassium and water they swell and bend apart, opening the pore for carbon dioxide to enter.",
                "Closing stomata saves water but cuts carbon dioxide uptake. Most plants open their stomata by "
                "day and close them at night, while CAM plants do the opposite.",
            ),
        ),
    ),
)

WHITEBOARD = SampleFile(
    key="whiteboard",
    filename="whiteboard-photo-calvin-cycle.png",
    kind="png",
    title="Whiteboard photo, Calvin cycle",
    image_lines=(
        "Calvin cycle",
        "CO2 + RuBP -> 2 x 3-PGA",
        "ATP + NADPH -> G3P",
        "RuBP is regenerated",
    ),
)

DAMAGED = SampleFile(
    key="damaged-download",
    filename="plant-physiology-ch8-damaged-download.pdf",
    kind="broken",
    title="Plant Physiology, chapter 8 (damaged download)",
)

LIBRARY: tuple[LibraryItem, ...] = (
    LibraryItem(CHAPTER3, BIOLOGY, 13),
    LibraryItem(LECTURE7, HANDOUTS, 17),
    LibraryItem(PAPER_SANDOVAL, THESIS, 19),
    LibraryItem(PAPER_LINDQVIST, THESIS, 18),
    LibraryItem(PAPER_ACHEBE, THESIS, 18),
    LibraryItem(PAPER_WHITFIELD, THESIS, 16),
    LibraryItem(PAPER_NAKAMURA, THESIS, 16),
    LibraryItem(RESPIRATION_GUIDE, BIOLOGY, 24),
    LibraryItem(WEEK9_NOTES, BIOLOGY, 5),
    LibraryItem(PLANT_ANATOMY, BIOLOGY, 26),
    LibraryItem(WHITEBOARD, UNSORTED, 3, expect_ready=False),
    LibraryItem(DAMAGED, UNSORTED, 1, expect_ready=False),
)
