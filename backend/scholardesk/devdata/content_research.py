"""Research data for the seed: a literature matrix over the five sample papers, plus references and queued searches."""

from __future__ import annotations

from dataclasses import dataclass

MATRIX_NAME = "C4 photosynthesis under drought"
COLUMNS = [
    {"key": "question", "label": "Research question"},
    {"key": "method", "label": "Method"},
    {"key": "sample", "label": "Sample"},
    {"key": "findings", "label": "Key findings"},
    {"key": "limitations", "label": "Limitations"},
    {"key": "wue", "label": "Water-use efficiency"},
]


@dataclass(frozen=True)
class Cell:
    text: str
    page: int | None
    edited: bool = False


@dataclass(frozen=True)
class MatrixRow:
    doc: str  # library sample key
    authors: str
    year: int
    cells: dict[str, Cell]


ROWS = (
    MatrixRow(
        "sandoval-2004-c4-evolution",
        "M. Sandoval",
        2004,
        {
            "question": Cell("Why and how did the C4 pathway evolve so many separate times?", 1),
            "method": Cell("Review of phylogenetic, fossil and physiological evidence.", 2),
            "sample": Cell("45 independent C4 lineages across 19 plant families", 2),
            "findings": Cell(
                "Low atmospheric CO2 plus heat and aridity favoured C4 origins; most arose in the last 30 million years",
                3,
            ),
            "limitations": Cell("Origin dates rest on molecular clocks with wide error ranges", 3),
            "wue": Cell(
                "C4 plants reach about 1.5 to 2 times the water-use efficiency of C3 at the same temperature",
                3,
            ),
        },
    ),
    MatrixRow(
        "lindqvist-2009-c4-water-stress",
        "H. Lindqvist",
        2009,
        {
            "question": Cell("Is C4 photosynthesis more or less sensitive to drought than C3?", 1),
            "method": Cell("Synthesis of published leaf gas-exchange studies.", 2),
            "sample": Cell("31 studies, mostly C4 grasses and maize", 2),
            "findings": Cell(
                "C4 keeps its water-use advantage under mild drought, but metabolic limits appear under severe stress",
                3,
            ),
            "limitations": Cell("Most studies were pot experiments with short drought cycles", 3),
            "wue": Cell("WUE of C4 leaves is roughly 1.5 to 2 times that of C3", 3, edited=True),
        },
    ),
    MatrixRow(
        "achebe-2007-drought-single-species",
        "T. Achebe",
        2007,
        {
            "question": Cell("Does the C4 advantage survive drought within a single species?", 1),
            "method": Cell("Controlled greenhouse drought with gas exchange and fluorescence.", 2),
            "sample": Cell("C3 and C4 subspecies, 8 plants per treatment", 2),
            "findings": Cell(
                "The C4 subspecies lost its photosynthetic advantage under severe drought", 3
            ),
            "limitations": Cell("Single species, greenhouse conditions only", 3, edited=True),
            "wue": Cell("Higher in C4 under well-watered conditions only", 3),
        },
    ),
    MatrixRow(
        "whitfield-2014-wue-pathway",
        "J. Whitfield",
        2014,
        {
            "question": Cell(
                "How does stomatal behaviour change between C3, intermediate and C4 species?", 1
            ),
            "method": Cell("Stomatal optimisation model fitted to measurements.", 2),
            "sample": Cell("11 Flaveria species, C3 to C4", 2),
            "findings": Cell("WUE rises step by step along the pathway, not only at full C4", 3),
            "limitations": Cell("The model assumes constant leaf temperature", 3),
            "wue": Cell("Intermediate species already gain part of the advantage", 3),
        },
    ),
    MatrixRow(
        "nakamura-2011-stomatal-traits",
        "K. Nakamura",
        2011,
        {
            "question": Cell(
                "Do photosynthetic pathway and habitat explain differences in stomatal traits?", 1
            ),
            "method": Cell("Common-garden comparison.", 2),
            "sample": Cell("62 grass species", 2),
            "findings": Cell(
                "C4 grasses tended to have smaller, denser stomata than C3 grasses", 3
            ),
            "limitations": Cell("Plants were grown for a single season", 3),
            "wue": Cell("Not reported", None),
        },
    ),
)


@dataclass(frozen=True)
class ExternalReference:
    title: str
    family: str
    given: str
    year: int
    container: str
    raw: str
    source_doc: str  # sample key of the paper whose bibliography it came from


EXTERNAL_REFERENCES = (
    ExternalReference(
        "Carbon isotope evidence for the spread of grasslands",
        "Ferreira",
        "A.",
        2001,
        "Journal of Ancient Climates",
        "Ferreira, A. (2001). Carbon isotope evidence for the spread of grasslands. Journal of Ancient Climates, 12, 44-59.",
        "sandoval-2004-c4-evolution",
    ),
    ExternalReference(
        "Kranz anatomy and the origins of bundle-sheath cells",
        "Oyelaran",
        "D.",
        1999,
        "Plant Structure Letters",
        "Oyelaran, D. (1999). Kranz anatomy and the origins of bundle-sheath cells. Plant Structure Letters, 7, 101-118.",
        "sandoval-2004-c4-evolution",
    ),
    ExternalReference(
        "Leaf gas exchange under progressive soil drying",
        "Brandt",
        "E.",
        2003,
        "Annals of Plant Physiology",
        "Brandt, E. (2003). Leaf gas exchange under progressive soil drying. Annals of Plant Physiology, 21, 233-247.",
        "lindqvist-2009-c4-water-stress",
    ),
)

QUEUED_SEARCHES = (
    "C4 photosynthesis drought tolerance grasses",
    "stomatal conductance C3 C4 intermediate species",
    "water use efficiency Flaveria",
)
