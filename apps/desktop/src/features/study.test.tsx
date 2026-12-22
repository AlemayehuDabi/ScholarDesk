import { pickOption } from "@/test/select";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppRoutes } from "@/app/App";
import { initI18n } from "@/lib/i18n";
import { DASH, DOC, mockApi, sseResponse } from "@/test/mockApi";

function Where() { const l = useLocation(); return <div data-testid="where">{l.pathname + l.search}</div>; }
function renderAt(path: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><AppRoutes /><Where /></MemoryRouter>
    </QueryClientProvider>,
  );
}
beforeEach(async () => { vi.unstubAllGlobals(); await initI18n("en"); });
afterEach(() => { vi.useRealTimers(); });

const SRC = { chunkId: "c1", docId: "d1", title: "Biology", page: 2, label: "p. 2" };
const card = (id: string, front: string, back: string, over: Record<string, unknown> = {}) =>
  ({ id, deck_id: "k1", front, back, source: SRC, due_at: "x", tags: "t", next_days: { "1": 0.0007, "2": 0.004, "3": 0.007, "4": 8 }, ...over });
const QTYPES = [{ key: "mcq", label: "Multiple choice" }, { key: "true_false", label: "True / false" }, { key: "short_answer", label: "Short answer" }];

describe("study overview", () => {
  it("shows the dashboard: due cards, streak, weak topics and recent attempts", async () => {
    mockApi({
      "GET /api/v1/study/dashboard": DASH({ weak_topics: [{ topic: "Enzymes", score: 0.4, questions: 5 }], recent_attempts: [{ id: "a1", score: 0.8, finished_at: "2026-12-08T10:00:00", kind: "exam" }] }),
      "GET /api/v1/decks": [{ id: "k1", name: "Bio", total: 12, due: 5 }],
    });
    renderAt("/study");
    expect(await screen.findByText("Cards due")).toBeInTheDocument();
    expect(screen.getByText("5")).toBeInTheDocument();
    expect(screen.getByText("Day streak")).toBeInTheDocument();
    expect(screen.getByRole("progressbar", { name: "Enzymes" })).toHaveAttribute("aria-valuenow", "40");
    expect(screen.getByRole("link", { name: /Exam · 80%/ })).toHaveAttribute("href", "/study/attempt/a1");
    expect(screen.getByRole("link", { name: "Review due cards" })).toHaveAttribute("href", "/study/review/k1");
  });

  it("explains how to get started when there is nothing yet", async () => {
    mockApi({ "GET /api/v1/study/dashboard": DASH({ cards_total: 0, cards_due: 0 }), "GET /api/v1/decks": [] });
    renderAt("/study");
    expect(await screen.findByText(/Start by adding a document/)).toBeInTheDocument();
  });
});

describe("flashcards", () => {
  it("generates a deck from the chosen document and opens the review", async () => {
    const mock = mockApi({
      "GET /api/v1/library": [DOC()], "GET /api/v1/decks": [],
      "POST /api/v1/study/flashcards": { jobId: "g" },
      "GET /api/v1/jobs/g/events": sseResponse([["progress", { progress: 0.5, message: "Writing flashcards (1 of 2)" }], ["done", { result: { deckId: "k9", cards: 8 } }]]),
      "GET /api/v1/decks/k9/due": [],
    });
    renderAt("/study/flashcards");
    const user = userEvent.setup();
    await pickOption(user, screen.getByLabelText("Study material"), "doc:d1");
    await user.clear(screen.getByLabelText("How many cards"));
    await user.type(screen.getByLabelText("How many cards"), "12");
    await user.click(screen.getByRole("button", { name: "Generate" }));
    await waitFor(() => expect(mock.calls.find((c) => c.path === "/api/v1/study/flashcards")?.body).toMatchObject({ doc_ids: ["d1"], count: 12 }));
    await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent("/study/review/k9"));
  });

  it("lists decks with due counts and deletes after confirmation", async () => {
    const mock = mockApi({ "GET /api/v1/library": [DOC()], "GET /api/v1/decks": [{ id: "k1", name: "Biology · flashcards", total: 12, due: 5 }], "DELETE /api/v1/decks/k1": { ok: true } });
    vi.spyOn(window, "confirm").mockReturnValue(true);
    renderAt("/study/flashcards");
    expect(await screen.findByText("5 due")).toBeInTheDocument();
    expect(screen.getByText("12 cards")).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole("button", { name: "Delete deck: Biology · flashcards" }));
    await waitFor(() => expect(mock.calls.some((c) => c.method === "DELETE" && c.path === "/api/v1/decks/k1")).toBe(true));
  });

  it("asks for a document first when the library is empty", async () => {
    mockApi({ "GET /api/v1/library": [], "GET /api/v1/decks": [] });
    renderAt("/study/flashcards");
    expect(await screen.findByText(/Add a document to the Library first/)).toBeInTheDocument();
  });
});

describe("review", () => {
  it("reveals with Space, rates with the number keys, shows next intervals and a source link", async () => {
    const mock = mockApi({
      "GET /api/v1/decks/k1/due": [card("a", "What is osmosis?", "Diffusion of water."), card("b", "Define enzyme", "A catalyst.")],
      "POST /api/v1/cards/a/review": { due_at: "x", interval_days: 2.3, remaining_due: 1 },
      "POST /api/v1/cards/b/review": { due_at: "x", interval_days: 8, remaining_due: 0 },
    });
    renderAt("/study/review/k1");
    expect(await screen.findByText("What is osmosis?")).toBeInTheDocument();
    expect(screen.queryByTestId("answer")).not.toBeInTheDocument();
    expect(screen.getByText("2 left")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Open source · Biology · p\. 2/ })).toHaveAttribute("href", "/reader/d1?page=2&hl=c1");
    const user = userEvent.setup();
    await user.keyboard(" ");
    expect(await screen.findByTestId("answer")).toHaveTextContent("Diffusion of water.");
    expect(screen.getByRole("button", { name: /Good/ })).toHaveTextContent("10 min");
    expect(screen.getByRole("button", { name: /Easy/ })).toHaveTextContent("8 days");
    await user.keyboard("3");
    expect(await screen.findByText("Define enzyme")).toBeInTheDocument();
    expect(mock.calls.find((c) => c.path === "/api/v1/cards/a/review")?.body).toEqual({ rating: 3 });
    await user.keyboard(" ");
    await user.click(await screen.findByRole("button", { name: /Easy/ }));
    expect(await screen.findByText("All caught up!")).toBeInTheDocument();
  });

  it("keys do nothing before the answer is shown, and Again brings the card back this session", async () => {
    const mock = mockApi({
      "GET /api/v1/decks/k1/due": [card("a", "Q one?", "A one")],
      "POST /api/v1/cards/a/review": { due_at: "x", interval_days: 0.0007, remaining_due: 1 },
    });
    renderAt("/study/review/k1");
    await screen.findByText("Q one?");
    const user = userEvent.setup();
    await user.keyboard("3");
    expect(mock.calls.some((c) => c.method === "POST")).toBe(false);
    await user.keyboard(" ");
    await user.keyboard("1");
    await waitFor(() => expect(mock.calls.filter((c) => c.method === "POST")).toHaveLength(1));
    expect(await screen.findByText("Q one?")).toBeInTheDocument(); // requeued: due again within minutes
    expect(screen.queryByText("All caught up!")).not.toBeInTheDocument();
  });

  it("edits a card in place", async () => {
    const mock = mockApi({ "GET /api/v1/decks/k1/due": [card("a", "Old?", "Old answer")], "PUT /api/v1/cards/a": { id: "a" } });
    renderAt("/study/review/k1");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Edit card" }));
    const front = screen.getByLabelText("Front");
    await user.clear(front);
    await user.type(front, "New question?");
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(mock.calls.find((c) => c.method === "PUT")?.body).toEqual({ front: "New question?", back: "Old answer" }));
    expect(await screen.findByText("New question?")).toBeInTheDocument();
  });

  it("shows the finished state when nothing is due", async () => {
    mockApi({ "GET /api/v1/decks/k1/due": [] });
    renderAt("/study/review/k1");
    expect(await screen.findByText("All caught up!")).toBeInTheDocument();
  });
});

describe("quizzes and exams", () => {
  it("generates an exam with a time limit and chosen chapters", async () => {
    const mock = mockApi({
      "GET /api/v1/library": [DOC()], "GET /api/v1/quizzes": [], "GET /api/v1/study/question-types": QTYPES,
      "GET /api/v1/study/topics": [{ topic: "Photosynthesis", chunks: 2 }, { topic: "Osmosis", chunks: 1 }],
      "POST /api/v1/study/exam": { jobId: "x" },
      "GET /api/v1/jobs/x/events": sseResponse([["done", { result: { quizId: "q9", questions: 10 } }]]),
      "GET /api/v1/quizzes/q9": { id: "q9", kind: "exam", title: "Biology", time_limit_s: 600, questions: [] },
    });
    renderAt("/study/quizzes");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("radio", { name: "Timed exam" }));
    await user.clear(screen.getByLabelText("Time limit (minutes)"));
    await user.type(screen.getByLabelText("Time limit (minutes)"), "10");
    await user.click(await screen.findByRole("button", { name: "Osmosis" }));
    await user.click(screen.getByRole("checkbox", { name: "Short answer" })); // untick one type
    await user.click(screen.getByRole("button", { name: "Generate" }));
    await waitFor(() => expect(mock.calls.find((c) => c.path === "/api/v1/study/exam")?.body).toMatchObject({ minutes: 10, topics: ["Osmosis"], types: ["mcq", "true_false"] }));
    await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent("/study/quiz/q9"));
  });

  it("lists quizzes with best score and attempts", async () => {
    mockApi({ "GET /api/v1/library": [DOC()], "GET /api/v1/study/question-types": QTYPES,
      "GET /api/v1/quizzes": [{ id: "q1", kind: "exam", title: "Biology", questions: 20, time_limit_s: 1200, attempts: 2, best_score: 0.85 }] });
    renderAt("/study/quizzes");
    expect(await screen.findByText(/20 questions/)).toBeInTheDocument();
    expect(screen.getByText(/20 min/)).toBeInTheDocument();
    expect(screen.getByText(/Best: 85%/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Start" })).toHaveAttribute("href", "/study/quiz/q1");
  });
});

const QUIZ = {
  id: "q1", kind: "quiz", title: "Biology quiz", time_limit_s: null,
  questions: [
    { id: "m1", type: "mcq", question: "Which organelle makes ATP?", options: ["Nucleus", "Mitochondria", "Ribosome", "Golgi"], topic: "Mitochondria" },
    { id: "t1", type: "true_false", question: "Osmosis moves water.", topic: "Osmosis" },
    { id: "s1", type: "short_answer", question: "Define enzyme.", topic: "Enzymes" },
  ],
};
const RESULT = {
  attempt_id: "att1", quiz_id: "q1", score: 0.5, correct: 1, total: 3, overtime: false,
  topic_scores: { Mitochondria: { score: 1, n: 1 }, Osmosis: { score: 0, n: 1 }, Enzymes: { score: 0.5, n: 1 } },
  results: [
    { id: "m1", type: "mcq", question: "Which organelle makes ATP?", options: ["Nucleus", "Mitochondria", "Ribosome", "Golgi"], your_answer: 1, correct_answer: "Mitochondria", correct: true, score: 1, feedback: "", explanation: "ATP is made there.", source: SRC, topic: "Mitochondria" },
    { id: "t1", type: "true_false", question: "Osmosis moves water.", options: null, your_answer: false, correct_answer: "True", correct: false, score: 0, feedback: "", explanation: "It is diffusion of water.", source: SRC, topic: "Osmosis" },
    { id: "s1", type: "short_answer", question: "Define enzyme.", options: null, your_answer: "a protein", correct_answer: "A biological catalyst", correct: false, score: 0.5, feedback: "Partly right.", explanation: "", source: null, topic: "Enzymes" },
  ],
};

describe("taking a quiz", () => {
  it("collects answers, confirms unanswered questions, submits and shows a review with sources", async () => {
    const mock = mockApi({ "GET /api/v1/quizzes/q1": QUIZ, "POST /api/v1/attempts": RESULT });
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    renderAt("/study/quiz/q1");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("radio", { name: "Mitochondria" }));
    await user.click(screen.getByRole("radio", { name: "False" }));
    expect(screen.getByText("2 of 3 answered")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Submit" }));
    expect(confirm).toHaveBeenCalled(); // one question left blank
    await waitFor(() => expect(mock.calls.find((c) => c.path === "/api/v1/attempts")?.body).toMatchObject({ quiz_id: "q1", answers: { m1: 1, t1: false } }));
    expect(await screen.findByLabelText("50%")).toBeInTheDocument();
    expect(screen.getByText("1 of 3 correct")).toBeInTheDocument();
    expect(screen.getByRole("progressbar", { name: "Osmosis" })).toHaveAttribute("aria-valuenow", "0");
    const rows = screen.getAllByRole("listitem").filter((li) => li.textContent?.includes("Why:") || li.textContent?.includes("Correct answer"));
    expect(rows.length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText(/^Correct answer:/).length).toBe(2); // only for the wrong ones
    expect(screen.getByText("Partly right.")).toBeInTheDocument();
    expect(screen.getByText("Partly correct")).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: "Biology · p. 2" })[0]).toHaveAttribute("href", "/reader/d1?page=2&hl=c1");
  });

  it("does not submit when the student cancels the unanswered-questions prompt", async () => {
    const mock = mockApi({ "GET /api/v1/quizzes/q1": QUIZ, "POST /api/v1/attempts": RESULT });
    vi.spyOn(window, "confirm").mockReturnValue(false);
    renderAt("/study/quiz/q1");
    await userEvent.setup().click(await screen.findByRole("button", { name: "Submit" }));
    expect(mock.calls.some((c) => c.method === "POST")).toBe(false);
  });

  it("runs a countdown for exams and submits automatically at zero", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const mock = mockApi({ "GET /api/v1/quizzes/q1": { ...QUIZ, kind: "exam", time_limit_s: 3 }, "POST /api/v1/attempts": { ...RESULT, overtime: false } });
    renderAt("/study/quiz/q1");
    const timer = await screen.findByRole("timer", { name: "Time left" });
    expect(timer).toHaveTextContent("0:0");
    await act(async () => { await vi.advanceTimersByTimeAsync(3600); });
    await waitFor(() => expect(mock.calls.some((c) => c.method === "POST" && c.path === "/api/v1/attempts")).toBe(true));
    expect(await screen.findByText(/Time is up/)).toBeInTheDocument();
    const body = mock.calls.find((c) => c.path === "/api/v1/attempts")?.body as { started_at: string; finished_at: string };
    expect(new Date(body.finished_at).getTime()).toBeGreaterThan(new Date(body.started_at).getTime());
  });

  it("lets the student retry after seeing the results", async () => {
    mockApi({ "GET /api/v1/quizzes/q1": QUIZ, "POST /api/v1/attempts": RESULT });
    vi.spyOn(window, "confirm").mockReturnValue(true);
    renderAt("/study/quiz/q1");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Submit" }));
    await user.click(await screen.findByRole("button", { name: "Try again" }));
    expect(await screen.findByText("0 of 3 answered")).toBeInTheDocument();
  });

  it("shows a past attempt", async () => {
    mockApi({ "GET /api/v1/attempts/att1": RESULT });
    renderAt("/study/attempt/att1");
    expect(await screen.findByText("1 of 3 correct")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();
  });
});

describe("tutor", () => {
  it("starts a Socratic chat scoped to the chosen document", async () => {
    mockApi({ "GET /api/v1/library": [DOC()], "GET /api/v1/chats": [], "GET /api/v1/models/installed": [] });
    renderAt("/study/tutor");
    const user = userEvent.setup();
    await pickOption(user, screen.getByLabelText("Study material"), "doc:d1");
    await user.click(screen.getByRole("button", { name: "Start a tutor session" }));
    expect(screen.getByTestId("where")).toHaveTextContent("/chat?mode=tutor&doc=d1");
    await user.click(await screen.findByRole("button", { name: "Tutor (Socratic)" })); // the mode menu shows the chosen mode
    expect(await screen.findByRole("menuitemradio", { name: /Tutor \(Socratic\)/, checked: true })).toBeInTheDocument();
    expect(within(screen.getByRole("group", { name: "Chat mode" })).getAllByRole("menuitemradio")).toHaveLength(3);
  });
});
