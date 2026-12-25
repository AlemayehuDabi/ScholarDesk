import { pickOption } from "@/test/select";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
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

const NO_MODEL = { found: true, path: "/x", running: false, model_id: null, loading: null, log_tail: "", backends: [] };

describe("study overview", () => {
  const DECKS = [{ id: "k1", name: "Bio", total: 12, due: 5 }, { id: "k2", name: "Chemistry", total: 8, due: 0 }];

  it("says first what is due and in which decks, and starts the review", async () => {
    mockApi({ "GET /api/v1/study/dashboard": DASH(), "GET /api/v1/decks": DECKS });
    renderAt("/study");
    expect(await screen.findByRole("heading", { name: "5 cards are due for review" })).toBeInTheDocument();
    expect(screen.getByText("You have done 3 reviews today. Your decks hold 12 cards.")).toBeInTheDocument();
    const due = within(screen.getByRole("list", { name: "Decks with cards due" }));
    expect(due.getAllByRole("listitem")).toHaveLength(1); // only what is due
    expect(due.getByRole("link", { name: "Bio" })).toHaveAttribute("href", "/study/review/k1");
    await userEvent.setup().click(screen.getByRole("button", { name: "Start review" }));
    expect(screen.getByTestId("where")).toHaveTextContent("/study/review/k1");
  });

  it("shows the first decks, and all of them when asked", async () => {
    mockApi({ "GET /api/v1/study/dashboard": DASH({ cards_due: 6 }), "GET /api/v1/decks": Array.from({ length: 6 }, (_, i) => ({ id: `k${i}`, name: `Deck ${i}`, total: 9, due: 1 })) });
    renderAt("/study");
    const due = within(await screen.findByRole("list", { name: "Decks with cards due" }));
    expect(due.getAllByRole("listitem")).toHaveLength(4);
    await userEvent.setup().click(screen.getByRole("button", { name: "Show all 6" }));
    expect(due.getAllByRole("listitem")).toHaveLength(6);
  });

  it("shows the reviews of each of the last seven days, and the streak in words", async () => {
    const mock = mockApi({ "GET /api/v1/study/dashboard": DASH(), "GET /api/v1/decks": DECKS });
    const first = renderAt("/study");
    const days = within(await screen.findByRole("region", { name: "Reviews in the last 7 days" })).getAllByRole("listitem");
    expect(days.map((d) => d.textContent)).toHaveLength(7);
    expect(days[6]).toHaveTextContent(/^6.*Monday$/);
    expect(screen.getByText("You have studied 4 days in a row.")).toBeInTheDocument();
    first.unmount();

    mock.routes["GET /api/v1/study/dashboard"] = DASH({ streak_days: 0, week: [{ day: "2026-12-07", reviews: 0 }] });
    renderAt("/study");
    expect(await screen.findByText("No reviews in the last 7 days.")).toBeInTheDocument();
    expect(screen.getByText("Study two days in a row to start a streak.")).toBeInTheDocument();
  });

  it("leads from a weak topic to the quiz that asks about it, and from a result to its answers", async () => {
    const asks = (...topics: string[]) => ({ time_limit_s: null, questions: topics.map((topic, i) => ({ id: `${i}`, type: "mcq", question: "?", topic })) });
    mockApi({
      "GET /api/v1/study/dashboard": DASH({
        weak_topics: [{ topic: "Enzymes", score: 0.4, questions: 5 }, { topic: "Cells", score: 0.55, questions: 3 }, { topic: "Stomata", score: 0.6, questions: 2 }],
        recent_attempts: [{ id: "a1", score: 0.8, finished_at: "2026-12-08T10:00:00", kind: "exam" }, { id: "a2", score: 0.5, finished_at: "2026-12-07T10:00:00", kind: "quiz" }],
      }),
      "GET /api/v1/decks": DECKS,
      "GET /api/v1/attempts": [{ id: "a1", quiz_id: "q1" }, { id: "a2", quiz_id: "q2" }],
      "GET /api/v1/quizzes": [{ id: "q1", kind: "exam", title: "Midterm", questions: 3, attempts: 1 }, { id: "q2", kind: "quiz", title: "Chapter 3", questions: 1, attempts: 1 }],
      "GET /api/v1/quizzes/q1": { id: "q1", kind: "exam", title: "Midterm", ...asks("Enzymes", "Enzymes", "Cells") },
      "GET /api/v1/quizzes/q2": { id: "q2", kind: "quiz", title: "Chapter 3", ...asks("Enzymes") },
    });
    renderAt("/study");
    const topics = within(await screen.findByRole("list", { name: "Topics to practise" }));
    expect(await topics.findByRole("link", { name: "Enzymes" })).toHaveAttribute("href", "/study/quiz/q2"); // an exam starts its clock, so a quiz comes first
    expect(topics.getByRole("link", { name: "Cells" })).toHaveAttribute("href", "/study/quiz/q1");
    const rows = topics.getAllByRole("listitem");
    expect(rows[0]).toHaveTextContent("EnzymesTake “Chapter 3” again40%");
    expect(rows[2]).toHaveTextContent(/^Stomata60%$/); // nothing here asks about it
    const recent = within(screen.getByRole("list", { name: "Recent results" }));
    expect(recent.getByRole("link", { name: "Midterm" })).toHaveAttribute("href", "/study/attempt/a1");
    expect(recent.getAllByRole("listitem")[0]).toHaveTextContent(/^MidtermExamDec 8.*80%$/);
  });

  it("says when the next card comes when nothing is due", async () => {
    const at = (days: number) => ({ due_at: new Date(Date.now() + days * 86_400_000).toISOString() });
    mockApi({
      "GET /api/v1/study/dashboard": DASH({ cards_due: 0 }), "GET /api/v1/decks": DECKS.map((d) => ({ ...d, due: 0 })),
      "GET /api/v1/decks/k1": { id: "k1", cards: [at(-3), at(5)] }, "GET /api/v1/decks/k2": { id: "k2", cards: [at(1)] },
    });
    renderAt("/study");
    expect(await screen.findByRole("heading", { name: "Nothing is due right now" })).toBeInTheDocument();
    expect(await screen.findByText(/Next card: tomorrow\./)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Start review" })).not.toBeInTheDocument();
  });

  it("starts with what is missing: a document, one that is ready, the first cards", async () => {
    const nothing = { "GET /api/v1/study/dashboard": DASH({ cards_total: 0, cards_due: 0 }), "GET /api/v1/decks": [] };
    const user = userEvent.setup();
    mockApi(nothing);
    const empty = renderAt("/study");
    await user.click(await screen.findByRole("button", { name: "Open the Library" }));
    expect(screen.getByTestId("where")).toHaveTextContent("/library");
    empty.unmount();

    mockApi({ ...nothing, "GET /api/v1/library": [DOC({ status: "indexing" })] });
    const busy = renderAt("/study");
    expect(await screen.findByText(/Your documents are still being prepared/)).toBeInTheDocument();
    busy.unmount();

    mockApi({ ...nothing, "GET /api/v1/library": [DOC()] });
    renderAt("/study");
    await user.click(await screen.findByRole("button", { name: "Make flashcards" }));
    expect(screen.getByTestId("where")).toHaveTextContent("/study/flashcards");
    expect(await screen.findByRole("dialog", { name: "New flashcards" })).toBeInTheDocument(); // asks at once
  });

  it("offers to try again when it cannot be loaded", async () => {
    const mock = mockApi({ "GET /api/v1/study/dashboard": failing, "GET /api/v1/decks": DECKS });
    renderAt("/study");
    const again = await screen.findByRole("button", { name: "Try again" });
    mock.routes["GET /api/v1/study/dashboard"] = DASH();
    await userEvent.setup().click(again);
    expect(await screen.findByRole("heading", { name: "5 cards are due for review" })).toBeInTheDocument();
  });
});

describe("flashcards", () => {
  const DECKS = [{ id: "k1", name: "Biology", total: 12, due: 5 }, { id: "k2", name: "Chemistry", total: 1, due: 0 }];
  const ALL = { "GET /api/v1/library": [DOC()], "GET /api/v1/decks": DECKS as unknown, "POST /api/v1/study/flashcards": { jobId: "g" } };
  const rows = async () => within(await screen.findByRole("list", { name: "Your decks" })).getAllByRole("listitem");
  const window_ = async (user: UserEvent) => { await user.click(await screen.findByRole("button", { name: "New cards" })); return within(await screen.findByRole("dialog", { name: "New flashcards" })); };
  const remove = async (user: UserEvent, deck: string) => {
    await user.click(await screen.findByRole("button", { name: `More actions for ${deck}` }));
    await user.click(await screen.findByRole("menuitem", { name: "Delete deck" }));
    return within(await screen.findByRole("dialog", { name: `Delete “\u2068${deck}\u2069”?` })); // the name keeps its own direction
  };
  /** A job whose news is sent by the test. */
  const job = () => {
    let out!: ReadableStreamDefaultController<Uint8Array>;
    const news = new Response(new ReadableStream<Uint8Array>({ start: (c) => { out = c; } }), { status: 200, headers: { "content-type": "text/event-stream" } });
    return { news, send: (event: "progress" | "done" | "error", data: unknown) => act(async () => { out.enqueue(new TextEncoder().encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)); if (event !== "progress") out.close(); await Promise.resolve(); }) };
  };

  it("makes cards from the chosen document and opens the review", async () => {
    const mock = mockApi({
      ...ALL, "GET /api/v1/decks/k9/due": [],
      "GET /api/v1/jobs/g/events": sseResponse([["progress", { progress: 0.5, message: "Writing flashcards (1 of 2)" }], ["done", { result: { deckId: "k9", cards: 8 } }]]),
    });
    renderAt("/study/flashcards");
    const user = userEvent.setup(), form = await window_(user);
    await pickOption(user, form.getByLabelText("Study material"), "doc:d1");
    await user.clear(form.getByLabelText("How many cards"));
    await user.type(form.getByLabelText("How many cards"), "12");
    await user.click(form.getByRole("button", { name: "Make 12 cards" }));
    await waitFor(() => expect(mock.calls.find((c) => c.path === "/api/v1/study/flashcards")?.body).toMatchObject({ doc_ids: ["d1"], count: 12, name: null }));
    await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent("/study/review/k9"));
  });

  it("lists the decks with what is due, and opens any of them", async () => {
    mockApi(ALL);
    renderAt("/study/flashcards");
    const [bio, chemistry] = await rows();
    expect(bio).toHaveTextContent("Biology12 cards5 due");
    expect(chemistry).toHaveTextContent("Chemistry1 cardNothing due");
    await userEvent.setup().click(within(chemistry!).getByRole("button", { name: "Review: Chemistry" }));
    expect(screen.getByTestId("where")).toHaveTextContent("/study/review/k2");
  });

  it("asks before it deletes a deck, and keeps it when that fails", async () => {
    const mock = mockApi({ ...ALL, "DELETE /api/v1/decks/k1": failing });
    renderAt("/study/flashcards");
    const user = userEvent.setup();
    let asked = await remove(user, "Biology");
    expect(asked.getByText("Its 12 cards and their review history will be deleted. This cannot be undone.")).toBeInTheDocument();
    await user.click(asked.getByRole("button", { name: "Cancel" }));
    expect(mock.calls.some((c) => c.method === "DELETE")).toBe(false);

    asked = await remove(user, "Biology");
    await user.click(asked.getByRole("button", { name: "Delete deck" }));
    expect(await screen.findByText("“\u2068Biology\u2069” could not be deleted.")).toBeInTheDocument();
    expect(await rows()).toHaveLength(2);

    mock.routes["DELETE /api/v1/decks/k1"] = { ok: true };
    mock.routes["GET /api/v1/decks"] = [DECKS[1]];
    await user.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(async () => expect(await rows()).toHaveLength(1));
    expect(screen.queryByText("“\u2068Biology\u2069” could not be deleted.")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Review: Chemistry" })).toHaveFocus(); // the keyboard goes on from the next row
  });

  it("shows how far the writing is, and can be stopped", async () => {
    const { news, send } = job();
    const mock = mockApi({ ...ALL, "GET /api/v1/jobs/g/events": news, "POST /api/v1/jobs/g/cancel": { ok: true } });
    renderAt("/study/flashcards");
    const user = userEvent.setup();
    await user.click((await window_(user)).getByRole("button", { name: "Make 20 cards" }));
    await send("progress", { progress: 0.3, message: "Writing flashcards (2 of 6)" });
    expect(await screen.findByText("Writing flashcards, part 2 of 6")).toBeInTheDocument();
    expect(await rows()).toHaveLength(2); // the decks stay in use
    expect(screen.getByRole("button", { name: "New cards" })).toBeDisabled(); // one at a time
    await user.click(screen.getByRole("button", { name: "Stop" }));
    expect(mock.calls.some((c) => c.path === "/api/v1/jobs/g/cancel")).toBe(true);
    expect(screen.getByText("Stopping…")).toBeInTheDocument();
    await send("error", { error: "cancelled", cancelled: true });
    expect(await screen.findByText("Stopped. No cards were made.")).toBeInTheDocument();
  });

  it("goes on while the person is somewhere else, and does not call them back", async () => {
    const { news, send } = job();
    const mock = mockApi({ ...ALL, "GET /api/v1/jobs/g/events": news });
    renderAt("/study/flashcards");
    const user = userEvent.setup();
    await user.click((await window_(user)).getByRole("button", { name: "Make 20 cards" }));
    await screen.findByText("Writing flashcards…");
    await user.click(screen.getByRole("link", { name: "Tutor" }));
    mock.routes["GET /api/v1/decks"] = [{ id: "k9", name: "Fresh deck", total: 20, due: 20 }, ...DECKS];
    await send("done", { result: { deckId: "k9", cards: 20 } });
    expect(screen.getByTestId("where")).toHaveTextContent("/study/tutor");
    await user.click(screen.getByRole("link", { name: "Flashcards" }));
    await waitFor(async () => expect((await rows())[0]).toHaveTextContent("Fresh deck"));
    expect(screen.queryByText("Writing flashcards…")).not.toBeInTheDocument();
    expect(screen.getByTestId("where")).toHaveTextContent("/study/flashcards");
  });

  it("says why the cards could not be made, and tries the same again", async () => {
    let tries = 0;
    const mock = mockApi({ ...ALL, "GET /api/v1/decks/k9/due": [], "GET /api/v1/jobs/g/events": () => sseResponse([++tries === 1 ? ["error", { error: "The model ran out of memory.", cancelled: false }] : ["done", { result: { deckId: "k9", cards: 7 } }]]) });
    renderAt("/study/flashcards");
    const user = userEvent.setup(), form = await window_(user);
    await user.clear(form.getByLabelText("How many cards"));
    await user.type(form.getByLabelText("How many cards"), "7");
    await user.click(form.getByRole("button", { name: "Make 7 cards" }));
    expect(await screen.findByText("The cards could not be made. The model ran out of memory.")).toBeInTheDocument();
    const again = await window_(user);
    expect(again.getByRole("button", { name: "Make 7 cards" })).toBeInTheDocument(); // the window is as it was left
    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent("/study/review/k9"));
    const [first, second] = mock.calls.filter((c) => c.path === "/api/v1/study/flashcards").map((c) => c.body);
    expect(first).toMatchObject({ count: 7 });
    expect(second).toEqual(first);
  });

  it("makes as many as can be made when Enter is pressed on a larger number", async () => {
    const mock = mockApi({ ...ALL, "GET /api/v1/jobs/g/events": sseResponse([["error", { error: "cancelled", cancelled: true }]]) });
    renderAt("/study/flashcards");
    const user = userEvent.setup(), form = await window_(user);
    await user.clear(form.getByLabelText("How many cards"));
    await user.type(form.getByLabelText("How many cards"), "200{Enter}");
    await waitFor(() => expect(mock.calls.find((c) => c.path === "/api/v1/study/flashcards")?.body).toMatchObject({ count: 80 }));
  });

  it("says what is missing: a deck, a document, a model", async () => {
    const none = { ...ALL, "GET /api/v1/decks": [] };
    const user = userEvent.setup();
    mockApi(none);
    const { unmount } = renderAt("/study/flashcards");
    expect(await screen.findByText(/Make cards from a document in your library/)).toBeInTheDocument();
    unmount();

    mockApi({ ...none, "GET /api/v1/library": [] });
    const second = renderAt("/study/flashcards");
    await user.click(await screen.findByRole("button", { name: "Open the Library" }));
    expect(screen.getByTestId("where")).toHaveTextContent("/library");
    second.unmount();

    mockApi({ ...ALL, "GET /api/v1/models/engine": NO_MODEL });
    renderAt("/study/flashcards");
    const form = await window_(user);
    expect(await form.findByText("Choose a model to write the cards.")).toBeInTheDocument();
    expect(form.queryByRole("button", { name: /^Make/ })).not.toBeInTheDocument();
    expect(form.getByRole("button", { name: "Choose a model" })).toBeInTheDocument();
  });

  it("offers to try again when the decks cannot be loaded", async () => {
    const mock = mockApi({ ...ALL, "GET /api/v1/decks": failing });
    renderAt("/study/flashcards");
    const again = await screen.findByRole("button", { name: "Try again" });
    mock.routes["GET /api/v1/decks"] = DECKS;
    await userEvent.setup().click(again);
    expect(await rows()).toHaveLength(2);
  });
});

describe("review", () => {
  const DECKS = [{ id: "k1", name: "Biology basics", total: 12, due: 2 }, { id: "k2", name: "Chemistry", total: 8, due: 3 }];
  const open = (over: Record<string, unknown>) => { const mock = mockApi({ "GET /api/v1/decks": DECKS, ...over }); return { mock, page: renderAt("/study/review/k1") }; };
  const rated = (interval_days: number, remaining_due = 0) => ({ due_at: "x", interval_days, remaining_due });
  const posts = (mock: ReturnType<typeof mockApi>) => mock.calls.filter((c) => c.method === "POST");

  it("shows the answer with Space, rates with the number keys, and says when the card returns and where it is from", async () => {
    const { mock } = open({
      "GET /api/v1/decks/k1/due": [card("a", "What is osmosis?", "Diffusion of water."), card("b", "Define enzyme", "A catalyst.")],
      "POST /api/v1/cards/a/review": rated(2.3, 1), "POST /api/v1/cards/b/review": rated(8),
    });
    expect(await screen.findByText("What is osmosis?")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Biology basics" })).toBeInTheDocument();
    expect(screen.queryByTestId("answer")).not.toBeInTheDocument();
    expect(screen.getByText("2 left")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Biology\s*p\. 2/ })).toHaveAttribute("href", "/reader/d1?page=2&hl=c1");
    const user = userEvent.setup();
    await user.keyboard(" ");
    expect(await screen.findByTestId("answer")).toHaveTextContent("Diffusion of water.");
    expect(screen.getByRole("button", { name: /Good/ })).toHaveTextContent("in 10 min.");
    expect(screen.getByRole("button", { name: /Easy/ })).toHaveTextContent("in 8 days");
    await user.keyboard("3");
    expect(await screen.findByText("Define enzyme")).toBeInTheDocument();
    expect(screen.queryByTestId("answer")).not.toBeInTheDocument();
    expect(mock.calls.find((c) => c.path === "/api/v1/cards/a/review")?.body).toEqual({ rating: 3 });
    expect(screen.getByRole("progressbar", { name: "Progress of this review" })).toHaveAttribute("aria-valuenow", "50");
    await user.click(screen.getByRole("button", { name: /Show answer/ }));
    await user.click(await screen.findByRole("button", { name: /Easy/ }));
    expect(await screen.findByRole("heading", { name: "2 cards reviewed" })).toBeInTheDocument();
  });

  it("keys do nothing before the answer is shown, and Again brings the card back this session", async () => {
    const { mock } = open({ "GET /api/v1/decks/k1/due": [card("a", "Q one?", "A one")], "POST /api/v1/cards/a/review": rated(0.0007, 1) });
    await screen.findByText("Q one?");
    const user = userEvent.setup();
    await user.keyboard("3");
    expect(posts(mock)).toHaveLength(0);
    await user.keyboard(" ");
    await user.keyboard("1");
    await waitFor(() => expect(posts(mock)).toHaveLength(1));
    await waitFor(() => expect(screen.queryByTestId("answer")).not.toBeInTheDocument());
    expect(screen.getByText("Q one?")).toBeInTheDocument(); // requeued: due again within minutes
    expect(screen.queryByText(/reviewed/)).not.toBeInTheDocument();
    await user.keyboard(" ");
    expect(screen.getByRole("button", { name: /Again/ })).toHaveTextContent("in 1 min.");
    expect(screen.getByRole("button", { name: /Easy/ })).not.toHaveTextContent("in 8 days"); // was true before the first answer, not now
  });

  it("leaves the keys to what they are meant for", async () => {
    const { mock } = open({ "GET /api/v1/decks/k1/due": [card("a", "Q one?", "A one")] });
    await screen.findByText("Q one?");
    const user = userEvent.setup();
    screen.getByRole("button", { name: "Edit card" }).focus();
    await user.keyboard(" "); // presses the button in focus
    const edit = within(await screen.findByRole("dialog", { name: "Edit card" }));
    expect(screen.queryByTestId("answer")).not.toBeInTheDocument();
    await user.type(edit.getByLabelText("Question"), " 1 2");
    expect(edit.getByLabelText("Question")).toHaveValue("Q one? 1 2");
    await user.keyboard("{Escape}");
    await user.keyboard(" ");
    expect(await screen.findByTestId("answer")).toBeInTheDocument();
    await user.keyboard("{Control>}3{/Control}");
    expect(posts(mock)).toHaveLength(0);
  });

  it("takes one answer for a card, however fast the keys are", async () => {
    let answer!: (r: unknown) => void;
    const { mock } = open({ "GET /api/v1/decks/k1/due": [card("a", "Q one?", "A one"), card("b", "Q two?", "A two")], "POST /api/v1/cards/a/review": () => new Promise((r) => { answer = r; }) });
    await screen.findByText("Q one?");
    const user = userEvent.setup();
    await user.keyboard(" ");
    await user.keyboard("33");
    await waitFor(() => expect(posts(mock)).toHaveLength(1));
    act(() => answer(rated(8, 1)));
    expect(await screen.findByText("Q two?")).toBeInTheDocument();
    expect(posts(mock)).toHaveLength(1);
  });

  it("keeps the card when its rating could not be saved, and sends it again", async () => {
    const { mock } = open({ "GET /api/v1/decks/k1/due": [card("a", "Q one?", "A one"), card("b", "Q two?", "A two")], "POST /api/v1/cards/a/review": failing });
    await screen.findByText("Q one?");
    const user = userEvent.setup();
    await user.keyboard(" ");
    await user.keyboard("2");
    expect(await screen.findByText("Your rating could not be saved.")).toBeInTheDocument();
    expect(screen.getByTestId("answer")).toHaveTextContent("A one");
    mock.routes["POST /api/v1/cards/a/review"] = rated(8, 1);
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Q two?")).toBeInTheDocument();
    expect(posts(mock).map((c) => c.body)).toEqual([{ rating: 2 }, { rating: 2 }]);
    expect(screen.queryByText("Your rating could not be saved.")).not.toBeInTheDocument();
  });

  it("edits a card in a window, and keeps the text when it could not be saved", async () => {
    const { mock } = open({ "GET /api/v1/decks/k1/due": [card("a", "Old?", "Old answer")], "PUT /api/v1/cards/a": failing });
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Edit card" }));
    const front = screen.getByLabelText("Question");
    await user.clear(front);
    expect(screen.getByText("Write a question.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    await user.type(front, "New question?");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("The card could not be saved.")).toBeInTheDocument();
    expect(front).toHaveValue("New question?");
    mock.routes["PUT /api/v1/cards/a"] = { id: "a" };
    await user.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(mock.calls.findLast((c) => c.method === "PUT")?.body).toEqual({ front: "New question?", back: "Old answer" });
    expect(screen.getByText("New question?")).toBeInTheDocument();
    await user.keyboard(" "); // the keyboard is back on the card
    expect(await screen.findByTestId("answer")).toHaveTextContent("Old answer");
  });

  it("ends with what was done and what is next", async () => {
    open({
      "GET /api/v1/decks/k1/due": [card("a", "Q one?", "A one")], "POST /api/v1/cards/a/review": rated(8), "GET /api/v1/decks/k2/due": [card("c", "What is a mole?", "An amount.")],
      "GET /api/v1/decks/k1": { id: "k1", cards: [{ due_at: new Date(Date.now() + 86_400_000).toISOString() }] },
    });
    await screen.findByText("Q one?");
    const user = userEvent.setup();
    await user.keyboard(" ");
    await user.keyboard("4");
    expect(await screen.findByRole("heading", { name: "1 card reviewed" })).toBeInTheDocument();
    expect(await screen.findByText("Next card: tomorrow. “\u2068Chemistry\u2069” has 3 cards due.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "1 card reviewed" }).closest("[role=status]")).toHaveFocus(); // the card that had the keyboard is gone
    await user.click(screen.getByRole("button", { name: "Review Chemistry" }));
    expect(await screen.findByText("What is a mole?")).toBeInTheDocument();
  });

  it("goes on when more cards are due than were in the pile", async () => {
    const { mock } = open({ "GET /api/v1/decks/k1/due": [card("a", "Q one?", "A one")], "POST /api/v1/cards/a/review": rated(8, 3) });
    await screen.findByText("Q one?");
    const user = userEvent.setup();
    await user.keyboard(" ");
    await user.keyboard("4");
    expect(await screen.findByText("3 more cards in this deck are due.")).toBeInTheDocument();
    mock.routes["GET /api/v1/decks/k1/due"] = [card("b", "Q two?", "A two")];
    await user.click(screen.getByRole("button", { name: "Keep reviewing" }));
    expect(await screen.findByText("Q two?")).toBeInTheDocument();
  });

  it("asks for the cards again on every visit, and starts another deck with its question", async () => {
    const { mock } = open({ "GET /api/v1/decks/k1/due": [card("a", "Q one?", "A one")], "GET /api/v1/decks/k2/due": [card("c", "What is a mole?", "An amount.")] });
    await screen.findByText("Q one?");
    const user = userEvent.setup();
    await user.keyboard(" ");
    await user.click(screen.getByRole("link", { name: "Chemistry (Flashcards)" })); // in the app's menu
    expect(await screen.findByText("What is a mole?")).toBeInTheDocument();
    expect(screen.queryByTestId("answer")).not.toBeInTheDocument();
    mock.routes["GET /api/v1/decks/k1/due"] = [card("b", "Q two?", "A two")];
    await user.click(screen.getByRole("link", { name: /^Biology basics/ }));
    expect(await screen.findByText("Q two?")).toBeInTheDocument();
  });

  it("says when nothing is due, when the deck is gone, and when the cards could not be loaded", async () => {
    const { mock, page } = open({ "GET /api/v1/decks/k1/due": [] });
    expect(await screen.findByRole("heading", { name: "Nothing is due in this deck" })).toBeInTheDocument();
    page.unmount();

    mock.routes["GET /api/v1/decks/k7/due"] = [];
    const gone = renderAt("/study/review/k7");
    expect(await screen.findByRole("heading", { name: "This deck no longer exists" })).toBeInTheDocument();
    gone.unmount();

    mock.routes["GET /api/v1/decks/k1/due"] = failing;
    renderAt("/study/review/k1");
    const again = await screen.findByRole("button", { name: "Try again" });
    mock.routes["GET /api/v1/decks/k1/due"] = [card("a", "Q one?", "A one")];
    await userEvent.setup().click(again);
    expect(await screen.findByText("Q one?")).toBeInTheDocument();
  });
});

const QUIZ = {
  id: "q1", kind: "quiz", title: "Biology quiz", time_limit_s: null as number | null,
  questions: [
    { id: "m1", type: "mcq", question: "Which organelle makes ATP?", options: ["Nucleus", "Mitochondria", "Ribosome", "Golgi"], topic: "Mitochondria" },
    { id: "t1", type: "true_false", question: "Osmosis moves water.", topic: "Osmosis" },
    { id: "s1", type: "short_answer", question: "Define enzyme.", topic: "Enzymes" },
  ],
};
const QUIZZES = [
  { id: "q1", kind: "exam", title: "Biology", questions: 20, time_limit_s: 1200, attempts: 2, best_score: 0.85 },
  { id: "q2", kind: "quiz", title: "Enzymes", questions: 1, time_limit_s: null, attempts: 0, best_score: null },
];
const failing = () => new Response('{"detail":"disk full"}', { status: 500, headers: { "content-type": "application/json" } });

describe("quizzes and exams", () => {
  const ALL = {
    "GET /api/v1/library": [DOC()], "GET /api/v1/study/question-types": QTYPES, "GET /api/v1/quizzes": QUIZZES as unknown,
    "GET /api/v1/attempts": [{ id: "a2", quiz_id: "q1", score: 0.85, finished_at: "2026-12-08T10:00:00" }, { id: "a1", quiz_id: "q1", score: 0.6, finished_at: "2026-12-02T10:00:00" }],
    "GET /api/v1/study/topics": [{ topic: "Photosynthesis", chunks: 2 }, { topic: "Osmosis", chunks: 1 }],
    "POST /api/v1/study/quiz": { jobId: "x" }, "POST /api/v1/study/exam": { jobId: "x" },
  };
  const list = async () => within(await screen.findByRole("list", { name: "Your quizzes and exams" }));
  const more = async (user: UserEvent, quiz: string, item: string) => { await list(); await user.click(screen.getByRole("button", { name: `More: ${quiz}` })); await user.click(await screen.findByRole("menuitem", { name: item })); };
  const window_ = async (user: UserEvent) => { await user.click(await screen.findByRole("button", { name: "New quiz" })); return within(await screen.findByRole("dialog", { name: "New quiz" })); };
  /** A job whose news is sent by the test. */
  const job = () => {
    let out!: ReadableStreamDefaultController<Uint8Array>;
    const news = new Response(new ReadableStream<Uint8Array>({ start: (c) => { out = c; } }), { status: 200, headers: { "content-type": "text/event-stream" } });
    return { news, send: (event: "progress" | "done" | "error", data: unknown) => act(async () => { out.enqueue(new TextEncoder().encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)); if (event !== "progress") out.close(); await Promise.resolve(); }) };
  };

  it("lists quizzes with their length, best score, attempts and the last time", async () => {
    mockApi(ALL);
    renderAt("/study/quizzes");
    const rows = (await list()).getAllByRole("listitem");
    await waitFor(() => expect(rows[0]).toHaveTextContent(/Exam.*20 min.*20 questions.*Best 85%.*Attempts 2.*Last taken Dec 8/));
    expect(within(rows[0]!).getByRole("link", { name: "Biology" })).toHaveAttribute("href", "/study/quiz/q1");
    expect(rows[1]).toHaveTextContent(/Quiz.*1 question.*Not taken yet/);
  });

  it("opens the last result from the menu of a quiz that was taken", async () => {
    mockApi(ALL);
    renderAt("/study/quizzes");
    const user = userEvent.setup();
    await waitFor(async () => expect((await list()).getAllByRole("listitem")[0]).toHaveTextContent("Dec 8"));
    await more(user, "Biology", "Show the last result");
    expect(screen.getByTestId("where")).toHaveTextContent("/study/attempt/a2");
  });

  it("asks before it deletes, and keeps the quiz when that fails", async () => {
    const mock = mockApi({ ...ALL, "DELETE /api/v1/quizzes/q1": failing });
    renderAt("/study/quizzes");
    const user = userEvent.setup();
    await more(user, "Biology", "Delete");
    let asked = within(await screen.findByRole("dialog", { name: "Delete “Biology”?" }));
    expect(asked.getByText("Its results are deleted too.")).toBeInTheDocument();
    await user.click(asked.getByRole("button", { name: "Cancel" }));
    expect(mock.calls.some((c) => c.method === "DELETE")).toBe(false);

    await more(user, "Biology", "Delete");
    asked = within(await screen.findByRole("dialog", { name: "Delete “Biology”?" }));
    await user.click(asked.getByRole("button", { name: "Delete" }));
    expect(await screen.findByText("“Biology” could not be deleted.")).toBeInTheDocument();
    expect((await list()).getByRole("link", { name: "Biology" })).toBeInTheDocument();

    mock.routes["DELETE /api/v1/quizzes/q1"] = { ok: true };
    mock.routes["GET /api/v1/quizzes"] = [QUIZZES[1]];
    await user.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(async () => expect((await list()).queryByRole("link", { name: "Biology" })).not.toBeInTheDocument());
    expect((await list()).getByRole("link", { name: "Enzymes" })).toHaveFocus(); // the keyboard goes on from the next row
  });

  it("makes an exam with a time limit and chosen chapters, opens it, and says when it is shorter than asked", async () => {
    const mock = mockApi({ ...ALL, "GET /api/v1/jobs/x/events": sseResponse([["done", { result: { quizId: "q9", questions: 3 } }]]), "GET /api/v1/quizzes/q9": { ...QUIZ, id: "q9", kind: "exam", time_limit_s: 600 } });
    renderAt("/study/quizzes");
    const user = userEvent.setup(), form = await window_(user);
    expect(form.queryByLabelText("Time limit (minutes)")).not.toBeInTheDocument();
    await user.click(form.getByRole("radio", { name: "Timed exam" }));
    await user.clear(form.getByLabelText("Time limit (minutes)"));
    await user.type(form.getByLabelText("Time limit (minutes)"), "10");
    await user.click(await form.findByRole("checkbox", { name: "Osmosis" }));
    expect(form.getByRole("checkbox", { name: "All chapters" })).not.toBeChecked();
    expect(form.getByText("1 of 2 chosen")).toBeInTheDocument();
    await user.click(form.getByRole("checkbox", { name: "Short answer" })); // untick one type
    await user.click(form.getByRole("button", { name: "Make 10 questions" }));
    await waitFor(() => expect(mock.calls.find((c) => c.path === "/api/v1/study/exam")?.body).toMatchObject({ count: 10, minutes: 10, topics: ["Osmosis"], types: ["mcq", "true_false"] }));
    await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent("/study/quiz/q9"));
    expect(await screen.findByText("The model made 3 of the 10 questions you asked for.")).toBeInTheDocument();
  });

  it("asks about all chapters until some are chosen, and finds one by a part of its name", async () => {
    const mock = mockApi({ ...ALL, "GET /api/v1/jobs/x/events": sseResponse([["done", { result: { quizId: "q1", questions: 10 } }]]) });
    renderAt("/study/quizzes");
    const user = userEvent.setup(), form = await window_(user);
    expect(await form.findByRole("checkbox", { name: "All chapters" })).toBeChecked();
    await user.type(form.getByRole("searchbox", { name: "Find a chapter" }), "osm");
    expect(form.getByRole("checkbox", { name: "Osmosis" })).toBeInTheDocument();
    expect(form.queryByRole("checkbox", { name: "Photosynthesis" })).not.toBeInTheDocument();
    await user.keyboard("{Escape}"); // empties the search, the window stays
    expect(form.getByRole("checkbox", { name: "Photosynthesis" })).toBeInTheDocument();
    await user.click(form.getByRole("button", { name: "Make 10 questions" }));
    await waitFor(() => expect(mock.calls.find((c) => c.path === "/api/v1/study/quiz")?.body).toMatchObject({ topics: null, types: ["mcq", "true_false", "short_answer"] })); // the typed answers last
  });

  it("needs at least one kind of question", async () => {
    mockApi(ALL);
    renderAt("/study/quizzes");
    const user = userEvent.setup(), form = await window_(user);
    for (const name of ["Multiple choice", "Short answer", "True / false"]) await user.click(form.getByRole("checkbox", { name }));
    expect(form.getByRole("alert")).toHaveTextContent("Choose at least one.");
    expect(form.getByRole("button", { name: "Make 10 questions" })).toBeDisabled();
  });

  it("shows what is being written and can be stopped", async () => {
    const { news, send } = job();
    const mock = mockApi({ ...ALL, "GET /api/v1/jobs/x/events": news, "POST /api/v1/jobs/x/cancel": { ok: true } });
    renderAt("/study/quizzes");
    const user = userEvent.setup(), form = await window_(user);
    await user.click(form.getByRole("button", { name: "Make 10 questions" }));
    await send("progress", { progress: 0.4, message: "Writing multiple choice questions" });
    expect(await screen.findByText("Writing multiple choice questions…")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "New quiz" })).toBeDisabled(); // one at a time
    await user.click(screen.getByRole("button", { name: "Stop" }));
    expect(mock.calls.some((c) => c.path === "/api/v1/jobs/x/cancel")).toBe(true);
    expect(screen.getByText("Stopping…")).toBeInTheDocument();
    await send("error", { error: "cancelled", cancelled: true });
    expect(await screen.findByText("Stopped. No quiz was made.")).toBeInTheDocument();
    expect(screen.getByTestId("where")).toHaveTextContent("/study/quizzes");
  });

  it("goes on while the person is somewhere else, and does not call them back", async () => {
    const { news, send } = job();
    mockApi({ ...ALL, "GET /api/v1/jobs/x/events": news });
    renderAt("/study/quizzes");
    const user = userEvent.setup(), form = await window_(user);
    await user.click(form.getByRole("button", { name: "Make 10 questions" }));
    await screen.findByText("Writing questions…");
    await user.click(screen.getByRole("link", { name: "Tutor" }));
    await user.click(await screen.findByRole("link", { name: "Quizzes & exams" }));
    expect(await screen.findByText("Writing questions…")).toBeInTheDocument();
    await user.click(screen.getByRole("link", { name: "Tutor" }));
    await send("done", { result: { quizId: "q9", questions: 10 } });
    expect(screen.getByTestId("where")).toHaveTextContent("/study/tutor");
    await user.click(screen.getByRole("link", { name: "Quizzes & exams" }));
    await list();
    await waitFor(() => expect(screen.queryByText("Writing questions…")).not.toBeInTheDocument());
    expect(screen.getByTestId("where")).toHaveTextContent("/study/quizzes");
  });

  it("says why a quiz could not be made, and tries the same again", async () => {
    let tries = 0;
    const mock = mockApi({ ...ALL, "GET /api/v1/jobs/x/events": () => sseResponse([++tries === 1 ? ["error", { error: "The model did not produce usable questions.", cancelled: false }] : ["done", { result: { quizId: "q1", questions: 12 } }]]) });
    renderAt("/study/quizzes");
    const user = userEvent.setup(), form = await window_(user);
    await user.clear(form.getByLabelText("Number of questions"));
    await user.type(form.getByLabelText("Number of questions"), "12");
    await user.click(form.getByRole("button", { name: "Make 12 questions" }));
    expect(await screen.findByText(/The quiz could not be made. The model did not produce usable questions./)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent("/study/quiz/q1"));
    const [first, second] = mock.calls.filter((c) => c.path === "/api/v1/study/quiz").map((c) => c.body);
    expect(first).toMatchObject({ count: 12 });
    expect(second).toEqual(first);
  });

  it("says what is missing: a quiz, a document, a model", async () => {
    const none = { ...ALL, "GET /api/v1/quizzes": [] };
    mockApi(none);
    const { unmount } = renderAt("/study/quizzes");
    expect(await screen.findByText(/Make a practice quiz or a timed exam from your documents/)).toBeInTheDocument();
    unmount();

    mockApi({ ...none, "GET /api/v1/library": [] });
    const user = userEvent.setup(), second = renderAt("/study/quizzes");
    await user.click(await screen.findByRole("button", { name: "Open the Library" }));
    expect(screen.getByTestId("where")).toHaveTextContent("/library");
    second.unmount();

    mockApi({ ...ALL, "GET /api/v1/models/engine": { found: true, path: "/x", running: false, model_id: null, loading: null, log_tail: "", backends: [] } });
    renderAt("/study/quizzes");
    const form = await window_(user);
    expect(await form.findByText("No model is running to write the questions.")).toBeInTheDocument();
    expect(form.queryByRole("button", { name: /^Make/ })).not.toBeInTheDocument();
  });

  it("offers to try again when the list cannot be loaded", async () => {
    const mock = mockApi({ ...ALL, "GET /api/v1/quizzes": failing });
    renderAt("/study/quizzes");
    const again = await screen.findByRole("button", { name: "Try again" });
    mock.routes["GET /api/v1/quizzes"] = QUIZZES;
    await userEvent.setup().click(again);
    expect((await list()).getAllByRole("listitem")).toHaveLength(2);
  });
});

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
  const take = async (routes: Record<string, unknown> = {}) => {
    const mock = mockApi({ "GET /api/v1/quizzes/q1": QUIZ, "POST /api/v1/attempts": RESULT, "GET /api/v1/attempts/att1": RESULT, ...routes });
    renderAt("/study/quiz/q1");
    await screen.findByRole("radio", { name: "Mitochondria" });
    return { handedIn: () => mock.calls.filter((c) => c.method === "POST" && c.path === "/api/v1/attempts").map((c) => c.body as { answers: unknown; started_at: string; finished_at: string }), mock, user: userEvent.setup() };
  };
  const finish = (user: UserEvent) => user.click(screen.getAllByRole("button", { name: "Finish" })[0]!);
  const part = (name: string) => within(screen.getByRole("region", { name }));

  it("collects answers, asks about the open ones, hands in and shows the result with its sources", async () => {
    const { handedIn, user } = await take({ "GET /api/v1/quizzes": QUIZZES });
    await user.click(screen.getByRole("radio", { name: "Mitochondria" }));
    await user.click(screen.getByRole("radio", { name: "False" }));
    expect(screen.getByText("2 of 3 answered")).toBeInTheDocument();
    await finish(user);
    await user.click(within(await screen.findByRole("dialog", { name: "1 question is still open" })).getByRole("button", { name: "Finish anyway" }));

    expect(await screen.findByRole("heading", { name: "Results 50%" })).toHaveFocus();
    expect(screen.getByTestId("where")).toHaveTextContent("/study/attempt/att1"); // so the way back from a source leads here
    expect(handedIn()).toEqual([expect.objectContaining({ quiz_id: "q1", answers: { m1: 1, t1: false } })]);
    expect(screen.getByText("1 of 3 correct")).toBeInTheDocument();
    expect(screen.getByText("1 partly correct")).toBeInTheDocument();
    expect(screen.getAllByRole("meter").map((m) => [m.getAttribute("aria-label"), m.getAttribute("aria-valuenow")])).toEqual([["Osmosis", "0"], ["Enzymes", "50"], ["Mitochondria", "100"]]); // the one that needs work first

    const [wrong, partly] = part("Look at these again").getAllByRole("listitem");
    expect(wrong).toHaveTextContent(/Osmosis moves water\..*Your answer.*False.*Correct answer.*True.*Why.*It is diffusion of water\./);
    expect(within(wrong!).getByRole("img", { name: "Wrong" })).toBeInTheDocument();
    expect(within(wrong!).getByRole("link", { name: "Biology, p. 2" })).toHaveAttribute("href", "/reader/d1?page=2&hl=c1");
    expect(partly).toHaveTextContent(/a protein.*Partly correct.*Partly right\..*A biological catalyst/);
    expect(part("Correct").getByRole("listitem")).toHaveTextContent(/Which organelle makes ATP\?.*Mitochondria.*ATP is made there\./);
    expect(part("Correct").queryByText("Correct answer")).not.toBeInTheDocument(); // it says so already
  });

  it("does not hand in when the person wants to go on with the open questions", async () => {
    const { handedIn, user } = await take();
    await user.click(screen.getByRole("radio", { name: "Nucleus" }));
    await finish(user);
    await user.click(within(await screen.findByRole("dialog", { name: "2 questions are still open" })).getByRole("button", { name: "Cancel" }));
    expect(handedIn()).toEqual([]);
    expect(screen.getByRole("radio", { name: "Nucleus" })).toBeChecked();
  });

  it("counts a few spaces as open, and does not send them", async () => {
    const { handedIn, user } = await take();
    await user.type(screen.getByRole("textbox", { name: "Define enzyme." }), "   ");
    expect(screen.getByText("0 of 3 answered")).toBeInTheDocument();
    await finish(user);
    await user.click(await screen.findByRole("button", { name: "Finish anyway" }));
    await waitFor(() => expect(handedIn()[0]).toMatchObject({ answers: {} }));
  });

  it("keeps the answers when they could not be handed in, and sends them again", async () => {
    const { handedIn, mock, user } = await take({ "POST /api/v1/attempts": failing });
    await user.click(screen.getByRole("radio", { name: "Mitochondria" }));
    await user.click(screen.getByRole("radio", { name: "True" }));
    await user.type(screen.getByRole("textbox", { name: "Define enzyme." }), "a protein");
    await finish(user);
    expect(await screen.findByText("Your answers could not be handed in. They are still here.")).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Mitochondria" })).toBeChecked();
    mock.routes["POST /api/v1/attempts"] = RESULT;
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("1 of 3 correct")).toBeInTheDocument();
    expect(handedIn().map((b) => b.answers)).toEqual(Array(2).fill({ m1: 1, t1: true, s1: "a protein" }));
  });

  it("says how written answers are marked when no model runs", async () => {
    const note = "No model is running, so written answers are marked by their key words.";
    const { user } = await take({ "GET /api/v1/models/engine": { found: true, path: "/x", running: false, model_id: null, loading: null, log_tail: "", backends: [] }, "POST /api/v1/attempts": () => new Promise(() => undefined) });
    expect(await screen.findByText(note)).toBeInTheDocument();
    await user.type(screen.getByRole("textbox", { name: "Define enzyme." }), "a protein");
    await finish(user);
    await user.click(await screen.findByRole("button", { name: "Finish anyway" }));
    expect(await screen.findByText("Marking your answers…")).toBeInTheDocument(); // no model reads them, so it will not take long
  });

  it("shows that answers are being marked, and holds the questions still", async () => {
    let answer!: (r: unknown) => void;
    const { user } = await take({ "POST /api/v1/attempts": () => new Promise((r) => { answer = r; }) });
    await user.type(screen.getByRole("textbox", { name: "Define enzyme." }), "a protein");
    await finish(user);
    await user.click(await screen.findByRole("button", { name: "Finish anyway" }));
    expect(await screen.findByText("Marking your answers… Short answers are read one by one. This can take a minute.")).toBeInTheDocument();
    expect(screen.queryByText(/marked by their key words/)).not.toBeInTheDocument(); // a model is here
    expect(screen.getByRole("textbox", { name: "Define enzyme." })).toBeDisabled();
    await act(async () => { answer(RESULT); await Promise.resolve(); });
    expect(await screen.findByText("1 of 3 correct")).toBeInTheDocument();
  });

  it("counts an exam down and hands it in by itself, once, when the time is up", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { handedIn } = await take({ "GET /api/v1/quizzes/q1": { ...QUIZ, kind: "exam", time_limit_s: 3 } });
    expect(screen.getByRole("timer", { name: "Time left" })).toHaveTextContent("0:0");
    await act(async () => { await vi.advanceTimersByTimeAsync(3600); });
    await screen.findByRole("heading", { name: "Results 50%" });
    expect(screen.getByText("Time is up. Your answers were handed in.")).toBeInTheDocument();
    expect(handedIn()).toHaveLength(1);
    expect(Date.parse(handedIn()[0]!.finished_at)).toBeGreaterThan(Date.parse(handedIn()[0]!.started_at));
  });

  it("waits for the person when an exam could not be handed in at its end, and keeps the time it ended", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { handedIn, mock, user } = await take({ "GET /api/v1/quizzes/q1": { ...QUIZ, kind: "exam", time_limit_s: 3 }, "POST /api/v1/attempts": failing });
    await user.click(screen.getByRole("radio", { name: "Mitochondria" }));
    await act(async () => { await vi.advanceTimersByTimeAsync(3600); });
    expect(await screen.findByText("Your answers could not be handed in. They are still here.")).toBeInTheDocument();
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
    expect(handedIn()).toHaveLength(1); // not again and again by itself
    await user.click(screen.getByRole("link", { name: "Back to quizzes" })); // the answers would be lost, so this asks too
    await user.click(within(await screen.findByRole("dialog", { name: "Leave without finishing?" })).getByRole("button", { name: "Cancel" }));
    mock.routes["POST /api/v1/attempts"] = RESULT;
    await user.click(screen.getByRole("button", { name: "Try again" }));
    await screen.findByRole("heading", { name: "Results 50%" });
    expect(screen.getByText("Time is up. Your answers were handed in.")).toBeInTheDocument();
    expect(handedIn()[1]!.finished_at).toBe(handedIn()[0]!.finished_at);
  });

  it("follows the clock on the wall and says when the end comes near", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await take({ "GET /api/v1/quizzes/q1": { ...QUIZ, kind: "exam", time_limit_s: 5400 } });
    expect(screen.getByRole("timer")).toHaveTextContent(/^1:(30:00|29:5\d)$/);
    vi.setSystemTime(Date.now() + 81 * 60_000 + 5_000); // the laptop slept
    await act(async () => { await vi.advanceTimersByTimeAsync(600); });
    expect(screen.getByRole("timer")).toHaveTextContent(/^8:5\d$/);
    expect(screen.getByText("10 minutes left")).toBeInTheDocument();
  });

  it("asks before a link leaves answers that were not handed in", async () => {
    const { user } = await take();
    await user.click(screen.getByRole("radio", { name: "Ribosome" }));
    await user.click(screen.getByRole("link", { name: "Back to quizzes" }));
    await user.click(within(await screen.findByRole("dialog", { name: "Leave without finishing?" })).getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("radio", { name: "Ribosome" })).toBeChecked();
    await user.click(screen.getByRole("link", { name: "Back to quizzes" }));
    await user.click(within(await screen.findByRole("dialog", { name: "Leave without finishing?" })).getByRole("button", { name: "Leave" }));
    await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent("/study/quizzes"));
  });

  it("leaves at once when nothing was answered", async () => {
    const { user } = await take();
    await user.click(screen.getByRole("link", { name: "Back to quizzes" }));
    expect(screen.getByTestId("where")).toHaveTextContent("/study/quizzes");
  });

  it("shows which questions are open and moves between them with the keyboard", async () => {
    const { user } = await take();
    const numbers = within(screen.getByRole("toolbar", { name: "Questions" }));
    await user.click(screen.getByRole("radio", { name: "Mitochondria" }));
    expect(numbers.getByRole("button", { name: "Question 1, answered" })).toHaveAttribute("aria-current", "step");
    numbers.getByRole("button", { name: "Question 1, answered" }).focus();
    await user.keyboard("{ArrowRight}{ArrowRight}");
    expect(numbers.getByRole("button", { name: "Question 3, still open" })).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(screen.getByRole("textbox", { name: "Define enzyme." })).toHaveFocus();
    expect(numbers.getByRole("button", { name: "Question 3, still open" })).toHaveAttribute("aria-current", "step");
  });

  it("starts afresh from the result", async () => {
    const { user } = await take();
    await user.click(screen.getByRole("radio", { name: "Mitochondria" }));
    await finish(user);
    await user.click(await screen.findByRole("button", { name: "Finish anyway" }));
    await user.click(await screen.findByRole("button", { name: "Try again" }));
    expect(await screen.findByText("0 of 3 answered")).toBeInTheDocument();
  });

  it("shows a past attempt in the language of the app, and lets it be tried again", async () => {
    await initI18n("fr");
    mockApi({ "GET /api/v1/attempts/att1": { ...RESULT, finished_at: "2026-12-08T10:00:00" }, "GET /api/v1/quizzes": QUIZZES, "GET /api/v1/quizzes/q1": QUIZ });
    renderAt("/study/attempt/att1");
    expect(await screen.findByRole("heading", { name: "Biology" })).toBeInTheDocument();
    expect(screen.getByText(/8 déc\./)).toBeInTheDocument();
    const wrong = screen.getAllByRole("listitem").find((li) => li.textContent?.includes("Osmosis moves water."));
    expect(wrong).toHaveTextContent(/Faux.*Vrai/); // the quiz itself keeps "True" and "False"
    await userEvent.setup().click(screen.getByRole("button", { name: "Réessayer" }));
    expect(screen.getByTestId("where")).toHaveTextContent("/study/quiz/q1");
  });

  it("says when a quiz or a result is not there any more, and tries again when it could not be loaded", async () => {
    const mock = mockApi();
    const gone = renderAt("/study/attempt/att9");
    expect(await screen.findByRole("heading", { name: "This result is not here any more" })).toBeInTheDocument();
    gone.unmount();

    const quiz = renderAt("/study/quiz/q9");
    const user = userEvent.setup();
    expect(await screen.findByRole("heading", { name: "This quiz is not here any more" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Back to quizzes" }));
    expect(screen.getByTestId("where")).toHaveTextContent("/study/quizzes");
    quiz.unmount();

    mock.routes["GET /api/v1/quizzes/q1"] = failing;
    renderAt("/study/quiz/q1");
    const again = await screen.findByRole("button", { name: "Try again" });
    mock.routes["GET /api/v1/quizzes/q1"] = QUIZ;
    await user.click(again);
    expect(await screen.findByText("0 of 3 answered")).toBeInTheDocument();
  });
});

describe("tutor", () => {
  const ALL = { "GET /api/v1/library": [DOC()], "GET /api/v1/chats": [], "GET /api/v1/models/installed": [] };

  it("starts a Socratic chat scoped to the chosen document", async () => {
    mockApi(ALL);
    renderAt("/study/tutor");
    const user = userEvent.setup();
    await pickOption(user, screen.getByLabelText("Study material"), "doc:d1");
    await user.click(screen.getByRole("button", { name: "Start a tutor session" }));
    expect(screen.getByTestId("where")).toHaveTextContent("/chat?mode=tutor&doc=d1");
    expect(await screen.findByRole("radio", { name: /Tutor \(Socratic\)/ })).toBeChecked();
    expect(screen.getAllByRole("radio")).toHaveLength(3);
  });

  it("says when the library could not be read, and tries again", async () => {
    const mock = mockApi({ ...ALL, "GET /api/v1/library": failing });
    renderAt("/study/tutor");
    const again = await screen.findByRole("button", { name: "Try again" });
    mock.routes["GET /api/v1/library"] = [DOC()];
    await userEvent.setup().click(again);
    await waitFor(() => expect(screen.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument());
  });

  it("asks for a model first when none runs, and says when the library is empty", async () => {
    mockApi({ ...ALL, "GET /api/v1/library": [], "GET /api/v1/models/engine": NO_MODEL });
    renderAt("/study/tutor");
    expect(await screen.findByText("Choose a model to study with the tutor.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Start a tutor session" })).not.toBeInTheDocument();
    expect(await screen.findByText("The tutor works from your documents, and your library is empty.")).toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Open the Library" }));
    expect(screen.getByTestId("where")).toHaveTextContent("/library");
  });

  it("waits for a document that is still being prepared, and still lets a session start", async () => {
    mockApi({ ...ALL, "GET /api/v1/library": [DOC({ status: "indexing" })] });
    renderAt("/study/tutor");
    expect(await screen.findByText(/Your documents are still being prepared/)).toBeInTheDocument();
    expect(screen.queryByLabelText("Study material")).not.toBeInTheDocument(); // nothing to choose from yet
    await userEvent.setup().click(screen.getByRole("button", { name: "Start a tutor session" }));
    expect(screen.getByTestId("where")).toHaveTextContent("/chat?mode=tutor");
  });
});
