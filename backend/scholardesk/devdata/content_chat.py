"""Chat conversations for the seed. Assistant replies carry [n] markers; each marker maps to one `CiteRef`
(a passage of a seeded document), and the seed turns those into the same citation objects the app stores."""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class CiteRef:
    doc: str  # library sample key
    find: str  # phrase that identifies the passage


@dataclass(frozen=True)
class MessageSpec:
    role: str  # user | assistant
    text: str
    cites: tuple[CiteRef, ...] = ()


@dataclass(frozen=True)
class ChatSpec:
    title: str
    mode: str  # qa | tutor | free
    scope: str | None  # a collection name, a library sample key, or None for the whole library
    hours_ago: float
    messages: tuple[MessageSpec, ...]
    tutor_state: tuple[int, int] | None = None  # (hints, asks) kept for tutor chats


def u(text: str) -> MessageSpec:
    return MessageSpec("user", text)


def a(text: str, *cites: CiteRef) -> MessageSpec:
    return MessageSpec("assistant", text, cites)


C3_PASSAGE = CiteRef("ch3", "Because the first stable product")
C4_PASSAGE = CiteRef("ch3", "PEP carboxylase fixes")
SANDOVAL = CiteRef("sandoval-2004-c4-evolution", "Low atmospheric carbon dioxide")
CAM_PASSAGE = CiteRef("ch3", "separate the steps in time")
STOMATA_CAM = CiteRef("plant-anatomy", "CAM plants do the opposite")

CHATS: tuple[ChatSpec, ...] = (
    ChatSpec(
        "C3 and C4 plants compared",
        "qa",
        "Biology 101",
        2,
        (
            u("What is the difference between C3 and C4 plants?"),
            a(
                "Both fix carbon with the Calvin cycle, but they differ in where and how carbon dioxide is first captured. "
                "In C3 plants, rubisco fixes carbon dioxide directly, producing the three-carbon compound 3-phosphoglycerate [1]. "
                "C4 plants first fix carbon dioxide into a four-carbon compound using PEP carboxylase, which has no affinity for oxygen, "
                "and carry it into bundle-sheath cells, where it is released around rubisco [2]. This keeps photorespiration low on hot, "
                "dry days, which is why maize and sugarcane do well in those conditions [3].\n\n"
                "- C3: one pathway, first product 3-PGA, more photorespiration.\n"
                "- C4: two cell types, first product oxaloacetate, extra ATP for each carbon dioxide delivered.",
                C3_PASSAGE,
                C4_PASSAGE,
                SANDOVAL,
            ),
            u("And where do CAM plants fit in?"),
            a(
                "CAM plants solve the same problem by separating the steps in time rather than space. They open their stomata at night "
                "and store carbon dioxide as organic acids in vacuoles [1], then release it to the Calvin cycle during the day while the "
                "stomata stay closed [2].",
                CAM_PASSAGE,
                STOMATA_CAM,
            ),
        ),
    ),
    ChatSpec(
        "Light reactions, step by step",
        "tutor",
        "lecture7",
        5,
        (
            u("Help me understand the light reactions."),
            a(
                "Let's build it up together. First, where do you think it happens? The light reactions take place in the thylakoid "
                "membranes inside the chloroplast [1]. Photosystem II absorbs light and loses electrons. What do you think the plant "
                "uses to replace them?",
                CiteRef("lecture7", "Thylakoid membranes inside"),
            ),
            u("Water?"),
            a(
                "Yes. Water is split at photosystem II [1], which gives the electrons back. That step also releases a gas we breathe. "
                "Which one do you think it is?",
                CiteRef("lecture7", "Splits water"),
            ),
        ),
        (2, 0),
    ),
    ChatSpec(
        "Why does RuBisCO bind oxygen?",
        "qa",
        "ch3",
        72,
        (
            u("Why does RuBisCO bind oxygen?"),
            a(
                "Rubisco can bind oxygen in place of carbon dioxide, a reaction called photorespiration [1]. It becomes more frequent on "
                "hot, dry days: when stomata close, carbon dioxide inside the leaf falls and oxygen rises, which tips the balance toward "
                "oxygen binding [2].",
                CiteRef("ch3", "Rubisco can also bind oxygen"),
                CiteRef("ch3", "tips the balance"),
            ),
        ),
    ),
    ChatSpec(
        "Outline for the maize lab report",
        "free",
        None,
        96,
        (
            u("Can you suggest an outline for a lab report on C4 carbon fixation in maize?"),
            a(
                "Here is a structure that works for a short lab report:\n\n"
                "1. Abstract: aim, method and main result in four sentences\n"
                "2. Introduction: photorespiration and why C4 plants avoid it\n"
                "3. Materials and method: plants, growth conditions, gas-exchange settings\n"
                "4. Results: a table of uptake by temperature and one figure\n"
                "5. Discussion: why the gap widens with heat, and what could confound it\n"
                "6. Conclusion: what the data show and the next experiment\n\n"
                "My general knowledge stops at its training date and can be wrong, so check facts against your sources.",
            ),
        ),
    ),
    ChatSpec(
        "Chemiosmosis in plain words",
        "tutor",
        "ch3",
        140,
        (
            u("Explain chemiosmosis in plain words."),
            a(
                "Think of a dam. Pumping protons into the thylakoid space builds up pressure, like water behind a dam [1]. "
                "When the protons flow back through ATP synthase, the flow drives the machine that makes ATP. "
                "What do you think plays the role of the pump?",
                CiteRef("ch3", "proton gradient"),
            ),
        ),
        (1, 0),
    ),
    ChatSpec(
        "Glycolysis vs fermentation",
        "qa",
        "respiration",
        288,
        (
            u("What is the difference between glycolysis and fermentation?"),
            a(
                "Glycolysis breaks glucose into pyruvate in the cytosol and nets 2 ATP, without needing oxygen [1]. Fermentation is what "
                "follows when oxygen is missing: it regenerates NAD+ so glycolysis can keep running, but it adds no further ATP [2].",
                CiteRef("respiration", "net gain"),
                CiteRef("respiration", "regenerate NAD+"),
            ),
        ),
    ),
    ChatSpec(
        "Practice questions on enzymes",
        "tutor",
        "ch3",
        430,
        (
            u("Quiz me on the enzymes in photosynthesis."),
            a(
                "Let's start with one. Which enzyme attaches carbon dioxide to ribulose bisphosphate in the Calvin cycle [1]? "
                "Give it a try, and tell me how sure you are.",
                CiteRef("ch3", "carbon fixation"),
            ),
        ),
        (1, 0),
    ),
    ChatSpec(
        "Paraphrasing the stomata paragraph",
        "free",
        None,
        600,
        (
            u(
                "Can you paraphrase this: Stomata are pores in the epidermis, each flanked by two guard cells."
            ),
            a(
                "Here are two options:\n\n"
                "- Stomata are tiny openings in a leaf's outer layer, and each one is bordered by a pair of guard cells.\n"
                "- Each stoma is a small pore in the epidermis with a guard cell on either side.",
            ),
        ),
    ),
)
