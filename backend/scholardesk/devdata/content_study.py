"""Flashcards, quizzes and the quiz attempts for the seed. Every item points at a real passage of a seeded
document: `doc` is the sample's key and `find` a phrase that identifies the passage inside it."""

from __future__ import annotations

from dataclasses import dataclass

LIGHT = "Light reactions"
CALVIN = "Calvin cycle"
PHOTORESP = "Photorespiration"
C4CAM = "C4 and CAM plants"
GLYCOLYSIS = "Glycolysis"
RESPIRATION = "Cell respiration"
ANATOMY = "Plant anatomy"
GENERAL = "Photosynthesis"


@dataclass(frozen=True)
class CardSpec:
    front: str
    back: str
    topic: str
    doc: str
    find: str


@dataclass(frozen=True)
class DeckSpec:
    name: str
    doc_keys: tuple[str, ...]
    first_review_days: tuple[int, int]  # earliest and latest "first reviewed" age, in days
    cards: tuple[CardSpec, ...]


def _c(front: str, back: str, topic: str, doc: str, find: str) -> CardSpec:
    return CardSpec(front, back, topic, doc, find)


PHOTOSYNTHESIS_DECK = DeckSpec(
    "Photosynthesis",
    ("ch3", "lecture7"),
    (5, 19),
    (
        _c(
            "Where do the light reactions occur?",
            "In the thylakoid membranes of the chloroplast.",
            GENERAL,
            "ch3",
            "thylakoid membranes",
        ),
        _c(
            "Where does the Calvin cycle occur?",
            "In the stroma of the chloroplast.",
            GENERAL,
            "ch3",
            "stroma",
        ),
        _c(
            "What does the overall reaction of photosynthesis combine and make?",
            "It combines carbon dioxide and water to make glucose and oxygen.",
            GENERAL,
            "ch3",
            "overall reaction",
        ),
        _c(
            "What do the light reactions store the captured energy in?",
            "In ATP and NADPH.",
            GENERAL,
            "ch3",
            "store it in ATP",
        ),
        _c(
            "What is a thylakoid?",
            "A flattened membrane sac inside the chloroplast. Stacks of them hold the light-capturing machinery.",
            GENERAL,
            "ch3",
            "thylakoids surrounded",
        ),
        _c(
            "What are the products of the light reactions?",
            "ATP, NADPH and oxygen.",
            LIGHT,
            "lecture7",
            "Products: ATP",
        ),
        _c(
            "Where does the oxygen released in photosynthesis come from?",
            "From water, which is split at photosystem II. It does not come from carbon dioxide.",
            LIGHT,
            "lecture7",
            "Splits water",
        ),
        _c(
            "What does photosystem II do?",
            "It absorbs light (best at 680 nm), splits water and passes excited electrons into the electron transport chain.",
            LIGHT,
            "lecture7",
            "680 nm",
        ),
        _c(
            "What does photosystem I do?",
            "It absorbs light (best at 700 nm) and re-energizes electrons, which are passed to ferredoxin to make NADPH.",
            LIGHT,
            "lecture7",
            "700 nm",
        ),
        _c(
            "What is chemiosmosis?",
            "Protons flowing back across a membrane through ATP synthase, which drives the production of ATP.",
            LIGHT,
            "ch3",
            "chemiosmosis",
        ),
        _c(
            "What builds the proton gradient in the thylakoid?",
            "Electrons moving down the transport chain pump protons from the stroma into the thylakoid space.",
            LIGHT,
            "ch3",
            "proton gradient",
        ),
        _c(
            "What does cyclic electron flow produce?",
            "Extra ATP, but no NADPH.",
            LIGHT,
            "lecture7",
            "Makes extra ATP",
        ),
        _c(
            "What reduces NADP+ to NADPH?",
            "Electrons from photosystem I, passed on by ferredoxin and the enzyme NADP+ reductase.",
            LIGHT,
            "lecture7",
            "NADP+ reductase",
        ),
        _c(
            "What is photorespiration?",
            "Rubisco binding oxygen instead of carbon dioxide, which wastes energy and releases carbon dioxide that was already fixed.",
            PHOTORESP,
            "ch3",
            "Rubisco can also bind oxygen",
        ),
        _c(
            "Why does photorespiration waste energy?",
            "It consumes ATP and releases fixed carbon dioxide without making sugar.",
            PHOTORESP,
            "ch3",
            "consumes ATP",
        ),
        _c(
            "When is photorespiration most common?",
            "On hot, dry days, when stomata close to save water.",
            PHOTORESP,
            "ch3",
            "hot, dry days",
        ),
        _c(
            "What happens to carbon dioxide and oxygen inside a leaf when stomata close?",
            "Carbon dioxide falls and oxygen rises, which favours oxygen binding by rubisco.",
            PHOTORESP,
            "ch3",
            "tips the balance",
        ),
        _c(
            "How much can photorespiration reduce output in many C3 plants?",
            "By a quarter or more.",
            PHOTORESP,
            "ch3",
            "quarter or more",
        ),
        _c("Name three C3 plants.", "Rice, wheat and soybeans.", PHOTORESP, "ch3", "Rice, wheat"),
        _c(
            "How do C4 plants reduce photorespiration?",
            "They capture carbon dioxide first in the mesophyll and deliver it to bundle-sheath cells, where rubisco works in a high carbon dioxide setting.",
            C4CAM,
            "ch3",
            "separating carbon capture",
        ),
        _c(
            "Which enzyme fixes carbon dioxide in the mesophyll of C4 plants?",
            "PEP carboxylase.",
            C4CAM,
            "ch3",
            "PEP carboxylase fixes",
        ),
        _c(
            "What is the first product of carbon fixation in C4 plants?",
            "Oxaloacetate, a four-carbon compound.",
            C4CAM,
            "ch3",
            "oxaloacetate",
        ),
        _c(
            "Why is PEP carboxylase well suited to C4 plants?",
            "It has a much higher affinity for carbon dioxide than rubisco and no affinity for oxygen.",
            C4CAM,
            "ch3",
            "no affinity for oxygen",
        ),
        _c(
            "Where does rubisco work in C4 plants?",
            "In the bundle-sheath cells.",
            C4CAM,
            "ch3",
            "bundle-sheath cells, where",
        ),
        _c(
            "What is the cost of the C4 pathway?",
            "Extra ATP for every carbon dioxide molecule that is delivered.",
            C4CAM,
            "ch3",
            "extra ATP",
        ),
        _c("Name two C4 plants.", "Maize and sugarcane.", C4CAM, "ch3", "Maize and sugarcane"),
        _c(
            "How do CAM plants separate the steps of photosynthesis?",
            "In time: they fix carbon dioxide at night and run the Calvin cycle by day.",
            C4CAM,
            "ch3",
            "separate the steps in time",
        ),
        _c(
            "Where do CAM plants store the acids they make at night?",
            "In vacuoles.",
            C4CAM,
            "ch3",
            "vacuoles",
        ),
    ),
)

CALVIN_DECK = DeckSpec(
    "Calvin cycle",
    ("ch3", "notes-week9"),
    (2, 10),
    (
        _c(
            "Which enzyme fixes carbon dioxide in the Calvin cycle?",
            "Rubisco.",
            CALVIN,
            "ch3",
            "carbon fixation",
        ),
        _c(
            "What does rubisco attach carbon dioxide to?",
            "The five-carbon sugar ribulose bisphosphate (RuBP).",
            CALVIN,
            "ch3",
            "ribulose bisphosphate",
        ),
        _c(
            "What is the first stable product of carbon fixation in C3 plants?",
            "3-phosphoglycerate (3-PGA), a three-carbon compound. Two molecules form from each RuBP.",
            CALVIN,
            "ch3",
            "3-phosphoglycerate",
        ),
        _c(
            "What are the three phases of the Calvin cycle?",
            "Carbon fixation, reduction and regeneration of RuBP.",
            CALVIN,
            "ch3",
            "three phases",
        ),
        _c(
            "What does the reduction phase make?",
            "Glyceraldehyde 3-phosphate (G3P), made from 3-PGA.",
            CALVIN,
            "ch3",
            "glyceraldehyde",
        ),
        _c(
            "What powers the reduction phase?",
            "ATP and NADPH from the light reactions.",
            CALVIN,
            "ch3",
            "reduction phase",
        ),
        _c(
            "How many carbon dioxide molecules must enter the cycle to make one net G3P?",
            "Three. Six G3P are made, but five are kept to regenerate RuBP.",
            CALVIN,
            "ch3",
            "three molecules of carbon dioxide",
        ),
        _c(
            "What happens to five of every six G3P molecules?",
            "They are used in the regeneration phase to rebuild RuBP.",
            CALVIN,
            "ch3",
            "regeneration phase",
        ),
        _c("What does the regeneration phase use?", "More ATP.", CALVIN, "ch3", "uses more ATP"),
        _c(
            "Why are plants that rely only on the Calvin cycle called C3 plants?",
            "Because the first stable product, 3-PGA, has three carbons.",
            CALVIN,
            "ch3",
            "C3 plants",
        ),
        _c(
            "Why is the Calvin cycle called the carbon reactions?",
            "It builds sugar from carbon dioxide, using the ATP and NADPH from the light reactions.",
            CALVIN,
            "ch3",
            "carbon reactions",
        ),
        _c(
            "Where does carbon fixation by rubisco take place?",
            "In the stroma of the chloroplast.",
            CALVIN,
            "ch3",
            "stroma",
        ),
        _c(
            "What happens to rubisco's choice of gas when it is hot and dry?",
            "It binds more oxygen, which causes photorespiration.",
            CALVIN,
            "notes-week9",
            "gets worse",
        ),
        _c(
            "Why do C4 plants cope better with heat?",
            "They concentrate carbon dioxide around rubisco, so it rarely binds oxygen.",
            CALVIN,
            "notes-week9",
            "C4 plants avoid",
        ),
        _c(
            "How do CAM plants supply the Calvin cycle during the day?",
            "With carbon dioxide released from acids stored overnight, so the stomata can stay closed.",
            CALVIN,
            "notes-week9",
            "CAM plants do the same job",
        ),
        _c(
            "What are the two molecules formed when RuBP gains a carbon dioxide?",
            "Two molecules of 3-PGA, from one unstable six-carbon compound.",
            CALVIN,
            "ch3",
            "splits",
        ),
    ),
)

RESPIRATION_DECK = DeckSpec(
    "Cell respiration",
    ("respiration",),
    (4, 17),
    (
        _c("Where does glycolysis occur?", "In the cytosol.", GLYCOLYSIS, "respiration", "cytosol"),
        _c(
            "What does glycolysis break glucose into?",
            "Two molecules of pyruvate.",
            GLYCOLYSIS,
            "respiration",
            "pyruvate",
        ),
        _c(
            "What is the net ATP gain from glycolysis?",
            "2 ATP (and 2 NADH).",
            GLYCOLYSIS,
            "respiration",
            "net gain",
        ),
        _c(
            "Does glycolysis need oxygen?", "No.", GLYCOLYSIS, "respiration", "does not need oxygen"
        ),
        _c(
            "Where does the citric acid cycle occur?",
            "In the mitochondrial matrix.",
            RESPIRATION,
            "respiration",
            "mitochondrial matrix",
        ),
        _c(
            "What is pyruvate converted to before the citric acid cycle?",
            "Acetyl-CoA.",
            RESPIRATION,
            "respiration",
            "acetyl-CoA",
        ),
        _c(
            "What does the citric acid cycle produce?",
            "Carbon dioxide, NADH, FADH2 and a small amount of ATP.",
            RESPIRATION,
            "respiration",
            "FADH2",
        ),
        _c(
            "Where is the electron transport chain of respiration?",
            "In the inner mitochondrial membrane.",
            RESPIRATION,
            "respiration",
            "inner mitochondrial",
        ),
        _c(
            "What is the final electron acceptor in respiration?",
            "Oxygen.",
            RESPIRATION,
            "respiration",
            "final electron acceptor",
        ),
        _c(
            "What does oxygen form at the end of the chain?",
            "Water, by combining with electrons and protons.",
            RESPIRATION,
            "respiration",
            "form water",
        ),
        _c(
            "What drives ATP synthase in mitochondria?",
            "The proton gradient across the inner membrane.",
            RESPIRATION,
            "respiration",
            "proton gradient",
        ),
        _c(
            "Roughly how much ATP does oxidative phosphorylation make per glucose?",
            "About 26 to 28 molecules.",
            RESPIRATION,
            "respiration",
            "26 to 28",
        ),
        _c(
            "Which molecules carry electrons to the transport chain?",
            "NADH and FADH2.",
            RESPIRATION,
            "respiration",
            "NADH and FADH2",
        ),
        _c(
            "Why does fermentation exist?",
            "It regenerates NAD+ so that glycolysis can continue without oxygen.",
            GLYCOLYSIS,
            "respiration",
            "regenerate NAD+",
        ),
        _c(
            "What does lactic acid fermentation produce?",
            "Lactate.",
            GLYCOLYSIS,
            "respiration",
            "lactate",
        ),
        _c(
            "What does alcohol fermentation produce?",
            "Ethanol and carbon dioxide.",
            GLYCOLYSIS,
            "respiration",
            "ethanol",
        ),
        _c(
            "How much ATP does fermentation yield?",
            "Only the 2 ATP made in glycolysis.",
            GLYCOLYSIS,
            "respiration",
            "only the 2 ATP",
        ),
        _c(
            "What does the citric acid cycle complete?",
            "The oxidation of glucose.",
            RESPIRATION,
            "respiration",
            "completes the oxidation",
        ),
        _c(
            "Which stage of respiration makes most of the ATP?",
            "Oxidative phosphorylation.",
            RESPIRATION,
            "respiration",
            "most of the cell's ATP",
        ),
        _c(
            "What is the overall purpose of cellular respiration?",
            "To turn the energy stored in glucose into ATP the cell can use.",
            RESPIRATION,
            "respiration",
            "Glycolysis",
        ),
    ),
)

ANATOMY_DECK = DeckSpec(
    "Plant anatomy",
    ("plant-anatomy",),
    (5, 18),
    (
        _c(
            "What does the waxy cuticle do?",
            "It limits water loss from the leaf surface.",
            ANATOMY,
            "plant-anatomy",
            "waxy cuticle",
        ),
        _c(
            "What covers the outside of a leaf?",
            "The epidermis.",
            ANATOMY,
            "plant-anatomy",
            "epidermis",
        ),
        _c(
            "Where are most chloroplasts found in a leaf?",
            "In the mesophyll.",
            ANATOMY,
            "plant-anatomy",
            "mesophyll holds",
        ),
        _c(
            "What do palisade cells do?",
            "They sit below the upper surface and capture light.",
            ANATOMY,
            "plant-anatomy",
            "palisade",
        ),
        _c(
            "What do spongy cells do?",
            "They leave air spaces that allow gas exchange.",
            ANATOMY,
            "plant-anatomy",
            "spongy",
        ),
        _c(
            "What are the veins of a leaf called?",
            "Vascular bundles.",
            ANATOMY,
            "plant-anatomy",
            "Vascular bundles",
        ),
        _c(
            "What does xylem carry?",
            "Water and minerals into the leaf.",
            ANATOMY,
            "plant-anatomy",
            "xylem",
        ),
        _c("What does phloem carry?", "Sugar out of the leaf.", ANATOMY, "plant-anatomy", "phloem"),
        _c(
            "What is Kranz anatomy?",
            "A ring of bundle-sheath cells around each vascular bundle, found in C4 plants.",
            ANATOMY,
            "plant-anatomy",
            "Kranz",
        ),
        _c(
            "What are stomata?",
            "Pores in the epidermis, each flanked by two guard cells.",
            ANATOMY,
            "plant-anatomy",
            "Stomata are pores",
        ),
        _c(
            "How do guard cells open a stoma?",
            "They take up potassium and water, swell and bend apart.",
            ANATOMY,
            "plant-anatomy",
            "potassium",
        ),
        _c(
            "What does closing the stomata cost the plant?",
            "Less carbon dioxide uptake.",
            ANATOMY,
            "plant-anatomy",
            "cuts carbon dioxide",
        ),
        _c(
            "When do most plants open their stomata?",
            "By day, closing them at night.",
            ANATOMY,
            "plant-anatomy",
            "by day",
        ),
        _c(
            "What stomatal pattern do CAM plants show?",
            "They open the stomata at night and keep them closed by day.",
            ANATOMY,
            "plant-anatomy",
            "CAM plants do the opposite",
        ),
    ),
)

DECKS = (PHOTOSYNTHESIS_DECK, CALVIN_DECK, RESPIRATION_DECK, ANATOMY_DECK)


@dataclass(frozen=True)
class QuestionSpec:
    key: str
    type: str  # mcq | true_false | short_answer
    topic: str
    question: str
    answer: (
        str | int | bool
    )  # mcq: index of the right option; true_false: the truth; short_answer: model answer
    explanation: str
    doc: str
    find: str
    options: tuple[str, ...] = ()


def _mcq(
    key: str,
    topic: str,
    question: str,
    options: tuple[str, ...],
    answer: int,
    explanation: str,
    doc: str,
    find: str,
) -> QuestionSpec:
    return QuestionSpec(key, "mcq", topic, question, answer, explanation, doc, find, options)


def _tf(
    key: str, topic: str, question: str, answer: bool, explanation: str, doc: str, find: str
) -> QuestionSpec:
    return QuestionSpec(key, "true_false", topic, question, answer, explanation, doc, find)


def _sa(
    key: str, topic: str, question: str, answer: str, explanation: str, doc: str, find: str
) -> QuestionSpec:
    return QuestionSpec(key, "short_answer", topic, question, answer, explanation, doc, find)


QUESTIONS: dict[str, QuestionSpec] = {
    q.key: q
    for q in (
        _mcq(
            "q1",
            LIGHT,
            "Where do the light reactions of photosynthesis take place?",
            ("Thylakoid membranes", "Stroma", "Cytosol", "Mitochondrial matrix"),
            0,
            "The light reactions occur in the thylakoid membranes. The Calvin cycle is in the stroma.",
            "ch3",
            "thylakoid membranes",
        ),
        _mcq(
            "q2",
            LIGHT,
            "Where does the oxygen released by photosynthesis come from?",
            ("Carbon dioxide", "Water", "Glucose", "Rubisco"),
            1,
            "Photosystem II splits water, releasing oxygen as a by-product.",
            "lecture7",
            "Splits water",
        ),
        _tf(
            "q3",
            LIGHT,
            "The light reactions produce ATP, NADPH and oxygen.",
            True,
            "These are the three products listed for the light reactions.",
            "lecture7",
            "Products: ATP",
        ),
        _sa(
            "q4",
            LIGHT,
            "Name the process by which a proton gradient drives the production of ATP.",
            "Chemiosmosis",
            "Protons flow back through ATP synthase, and this chemiosmosis makes ATP.",
            "ch3",
            "chemiosmosis",
        ),
        _mcq(
            "q5",
            LIGHT,
            "Which photosystem splits water?",
            ("Photosystem I", "Photosystem II", "The cytochrome complex", "ATP synthase"),
            1,
            "Photosystem II absorbs light at 680 nm and splits water to replace its electrons.",
            "lecture7",
            "680 nm",
        ),
        _tf(
            "q6",
            LIGHT,
            "Cyclic electron flow produces NADPH.",
            False,
            "Cyclic flow makes extra ATP but no NADPH.",
            "lecture7",
            "Makes extra ATP",
        ),
        _mcq(
            "q7",
            CALVIN,
            "Which enzyme attaches carbon dioxide to RuBP?",
            ("PEP carboxylase", "Rubisco", "ATP synthase", "Ferredoxin"),
            1,
            "Rubisco fixes carbon dioxide onto ribulose bisphosphate in carbon fixation.",
            "ch3",
            "carbon fixation",
        ),
        _mcq(
            "q8",
            CALVIN,
            "What is the first stable product of carbon fixation in C3 plants?",
            ("Oxaloacetate", "Glucose", "3-phosphoglycerate", "Malic acid"),
            2,
            "The unstable six-carbon product splits into two molecules of 3-PGA.",
            "ch3",
            "3-phosphoglycerate",
        ),
        _sa(
            "q9",
            CALVIN,
            "What are the three phases of the Calvin cycle?",
            "Carbon fixation, reduction and regeneration",
            "The cycle fixes carbon dioxide, reduces 3-PGA to G3P, then regenerates RuBP.",
            "ch3",
            "three phases",
        ),
        _tf(
            "q10",
            CALVIN,
            "For every three carbon dioxide molecules that enter the cycle, three G3P leave as net product.",
            False,
            "Six G3P are made, but only one leaves. The other five regenerate RuBP.",
            "ch3",
            "six molecules of G3P",
        ),
        _mcq(
            "q11",
            CALVIN,
            "What does the regeneration phase use to rebuild RuBP?",
            ("Light directly", "ATP", "Oxygen", "Chlorophyll"),
            1,
            "Regeneration uses more ATP.",
            "ch3",
            "uses more ATP",
        ),
        _mcq(
            "q12",
            CALVIN,
            "Where does the Calvin cycle occur?",
            ("Thylakoid space", "Stroma", "Cytosol", "Inner membrane"),
            1,
            "The Calvin cycle takes place in the stroma of the chloroplast.",
            "ch3",
            "stroma",
        ),
        _sa(
            "q13",
            CALVIN,
            "Why are plants that rely only on the Calvin cycle called C3 plants?",
            "Because the first stable product has three carbons",
            "The first stable product, 3-PGA, is a three-carbon compound.",
            "ch3",
            "C3 plants",
        ),
        _tf(
            "q14",
            CALVIN,
            "The Calvin cycle uses ATP and NADPH made by the light reactions.",
            True,
            "That is why it is sometimes called the carbon reactions.",
            "ch3",
            "carbon reactions",
        ),
        _mcq(
            "q15",
            PHOTORESP,
            "What is photorespiration?",
            (
                "Rubisco binding oxygen instead of carbon dioxide",
                "Respiration in the dark",
                "Fixation of carbon dioxide by PEP carboxylase",
                "Water loss through stomata",
            ),
            0,
            "Rubisco can bind oxygen, which wastes ATP and releases fixed carbon dioxide.",
            "ch3",
            "Rubisco can also bind oxygen",
        ),
        _mcq(
            "q16",
            PHOTORESP,
            "When is photorespiration most common?",
            ("Cool, humid days", "Hot, dry days", "In the dark", "In CAM plants at night"),
            1,
            "Hot, dry days close the stomata, so carbon dioxide falls and oxygen rises.",
            "ch3",
            "hot, dry days",
        ),
        _tf(
            "q17",
            PHOTORESP,
            "Photorespiration produces sugar.",
            False,
            "It consumes ATP and releases fixed carbon dioxide without making sugar.",
            "ch3",
            "consumes ATP",
        ),
        _sa(
            "q18",
            PHOTORESP,
            "Why does closing the stomata increase photorespiration?",
            "Carbon dioxide inside the leaf falls and oxygen rises",
            "With less carbon dioxide and more oxygen, rubisco binds oxygen more often.",
            "ch3",
            "tips the balance",
        ),
        _mcq(
            "q19",
            C4CAM,
            "Which enzyme first fixes carbon dioxide in C4 plants?",
            ("Rubisco", "PEP carboxylase", "ATP synthase", "Catalase"),
            1,
            "PEP carboxylase in the mesophyll fixes carbon dioxide into oxaloacetate.",
            "ch3",
            "PEP carboxylase fixes",
        ),
        _mcq(
            "q20",
            C4CAM,
            "Where does rubisco work in C4 plants?",
            ("Guard cells", "Bundle-sheath cells", "Epidermal cells", "Root cells"),
            1,
            "Carbon dioxide is released around rubisco inside the bundle-sheath cells.",
            "ch3",
            "bundle-sheath cells, where",
        ),
        _tf(
            "q21",
            C4CAM,
            "CAM plants open their stomata at night.",
            True,
            "They fix carbon dioxide into organic acids at night and keep stomata closed by day.",
            "ch3",
            "open their stomata at night",
        ),
        _mcq(
            "q22",
            C4CAM,
            "Which of these is a C4 plant?",
            ("Rice", "Wheat", "Maize", "Soybean"),
            2,
            "Maize and sugarcane are C4 plants. Rice, wheat and soybeans are C3.",
            "ch3",
            "Maize and sugarcane",
        ),
        _sa(
            "q23",
            C4CAM,
            "What is the cost of the C4 pathway?",
            "Extra ATP for every carbon dioxide molecule delivered",
            "Delivering carbon dioxide to the bundle-sheath cells takes extra ATP.",
            "ch3",
            "extra ATP",
        ),
        _mcq(
            "q24",
            GLYCOLYSIS,
            "Where does glycolysis occur?",
            ("Mitochondrial matrix", "Cytosol", "Thylakoid", "Nucleus"),
            1,
            "Glycolysis takes place in the cytosol.",
            "respiration",
            "cytosol",
        ),
        _tf(
            "q25",
            GLYCOLYSIS,
            "Glycolysis requires oxygen.",
            False,
            "Glycolysis does not need oxygen.",
            "respiration",
            "does not need oxygen",
        ),
        _mcq(
            "q26",
            GLYCOLYSIS,
            "What is the net ATP gain from glycolysis per glucose?",
            ("0", "2", "4", "36"),
            1,
            "Glycolysis nets 2 ATP and 2 NADH.",
            "respiration",
            "net gain",
        ),
        _sa(
            "q27",
            GLYCOLYSIS,
            "What does fermentation regenerate so that glycolysis can continue?",
            "NAD+",
            "Fermentation regenerates NAD+.",
            "respiration",
            "regenerate NAD+",
        ),
        _mcq(
            "q28",
            GLYCOLYSIS,
            "Which process makes most of the ATP in respiration?",
            ("Glycolysis", "The citric acid cycle", "Oxidative phosphorylation", "Fermentation"),
            2,
            "Oxidative phosphorylation makes roughly 26 to 28 ATP per glucose.",
            "respiration",
            "most of the cell's ATP",
        ),
        _tf(
            "q29",
            GLYCOLYSIS,
            "Fermentation yields only the ATP made in glycolysis.",
            True,
            "Fermentation adds no further ATP.",
            "respiration",
            "only the 2 ATP",
        ),
        _mcq(
            "q30",
            GLYCOLYSIS,
            "Which molecule is the final electron acceptor in the electron transport chain?",
            ("NADH", "Oxygen", "Pyruvate", "FADH2"),
            1,
            "Oxygen accepts the electrons and forms water.",
            "respiration",
            "final electron acceptor",
        ),
    )
}


@dataclass(frozen=True)
class QuizSpec:
    title: str
    kind: str  # quiz | exam
    questions: tuple[str, ...]
    time_limit_s: int | None = None


QUIZZES = (
    QuizSpec(
        "Photosynthesis basics",
        "quiz",
        ("q1", "q2", "q3", "q7", "q8", "q12", "q15", "q19", "q22", "q21"),
    ),
    QuizSpec("Calvin cycle", "quiz", ("q7", "q8", "q9", "q10", "q11", "q12", "q13", "q14")),
    QuizSpec(
        "Chapter 3 practice",
        "quiz",
        (
            "q1",
            "q2",
            "q4",
            "q5",
            "q8",
            "q9",
            "q10",
            "q11",
            "q15",
            "q16",
            "q18",
            "q19",
            "q20",
            "q23",
        ),
    ),
    QuizSpec(
        "Midterm mock exam",
        "exam",
        (
            "q1",
            "q5",
            "q8",
            "q10",
            "q13",
            "q16",
            "q18",
            "q20",
            "q23",
            "q24",
            "q26",
            "q27",
            "q28",
            "q30",
        ),
        1800,
    ),
)


@dataclass(frozen=True)
class AttemptSpec:
    quiz: str  # quiz title
    days_ago: float
    minutes: int  # how long it took
    wrong: tuple[str, ...]  # question keys answered wrongly


# Days avoid 11 on purpose: that is the one day without activity, so the study streak is 11 days.
ATTEMPTS = (
    AttemptSpec("Photosynthesis basics", 16, 9, ("q8", "q12", "q15", "q22")),
    AttemptSpec("Calvin cycle", 13, 7, ("q8", "q9", "q10", "q13")),
    AttemptSpec("Photosynthesis basics", 9, 6, ("q8",)),
    AttemptSpec("Midterm mock exam", 6, 24, ("q10", "q16", "q27")),
    AttemptSpec("Calvin cycle", 4, 6, ("q10", "q13")),
    AttemptSpec("Chapter 3 practice", 1, 12, ("q4", "q5", "q9", "q10", "q18", "q23")),
)
