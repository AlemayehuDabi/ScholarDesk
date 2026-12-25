import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppRoutes } from "@/app/App";
import { initI18n } from "@/lib/i18n";
import { DOC, MODEL, mockApi, type Mock } from "@/test/mockApi";
import { useTurns } from "./turns";

const NO_MODEL = { "GET /api/v1/models/engine": { found: true, path: "/x", running: false, model_id: null, loading: null, log_tail: "", backends: [] } };
const CITE = { n: 1, chunkId: "k1", docId: "d1", title: "Biology", label: "p. 2", page: 2, pageEnd: 2, slide: null, heading: "", boxes: [], quote: "RuBisCO binds carbon dioxide." };
const broken = (detail: string, status = 500) => new Response(JSON.stringify({ detail }), { status, headers: { "content-type": "application/json" } });
const Where = () => { const { pathname, search } = useLocation(); return <output data-testid="where">{pathname + search}</output>; };
const where = () => screen.getByTestId("where").textContent;
const box = () => screen.findByLabelText<HTMLTextAreaElement>("Your message");
const sent = (mock: Mock) => mock.calls.filter((c) => c.method === "POST" && c.path.endsWith("/messages")).map((c) => (c.body as { text: string }).text);

function open(path: string, routes: Record<string, unknown> = {}) {
  const mock = mockApi(routes), qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={qc}><MemoryRouter initialEntries={["/before", path]} initialIndex={1} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><AppRoutes /><Where /></MemoryRouter></QueryClientProvider>);
  return { mock, user: userEvent.setup({ delay: null }) };
}
/** An answer that comes piece by piece, as the test says. */
function writing() {
  let to!: ReadableStreamDefaultController<Uint8Array>;
  const body = new ReadableStream<Uint8Array>({ start: (c) => { to = c; } });
  return {
    answer: () => new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } }),
    say: (event: string, data: unknown) => act(async () => { to.enqueue(new TextEncoder().encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)); }),
    end: () => act(async () => { to.close(); }),
  };
}
/** A stored chat, with the routes that read it and send to it. */
const chat = (id: string, messages: object[] = [], over: object = {}) => {
  const kept = { id, title: `Chat ${id}`, mode: "qa", scope: {}, messages, ...over };
  return { kept, routes: { [`GET /api/v1/chats/${id}`]: () => kept, [`POST /api/v1/chats/${id}/messages`]: ({ body }: { body: unknown }) => { kept.messages.push({ id: `u${kept.messages.length}`, role: "user", content: (body as { text: string }).text }); return { jobId: `job-${id}` }; } } };
};
const ASKED = [{ id: "u", role: "user", content: "Which enzyme?" }, { id: "a", role: "assistant", content: "RuBisCO [1].", citations: [CITE] }];

beforeEach(async () => {
  vi.unstubAllGlobals();
  useTurns.setState({}, true);
  await initI18n("en");
});

describe("an answer being written", () => {
  it("stays in its own chat, and is found again as it is after looking elsewhere", async () => {
    const a = chat("a1", [...ASKED]), b = chat("b1", [{ id: "x", role: "user", content: "Other" }, { id: "y", role: "assistant", content: "Another answer." }]), pen = writing();
    const { user } = open("/chat/a1", { ...a.routes, ...b.routes, "GET /api/v1/chats": [{ id: "a1", title: "Chat a1" }, { id: "b1", title: "Chat b1" }], "GET /api/v1/jobs/job-a1/events": pen.answer });
    await user.type(await box(), "Why?{Enter}");
    await pen.say("progress", { progress: 0.1, message: "Searching your documents" });
    expect(await screen.findByText("Searching your documents…")).toBeInTheDocument();
    await pen.say("token", { text: "Because it " });
    expect(await screen.findByText("Because it")).toBeInTheDocument();
    await user.click(screen.getAllByRole("link", { name: "Chat b1" })[0]!);
    expect(await screen.findByText("Another answer.")).toBeInTheDocument();
    expect(screen.queryByText("Because it")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Send" })).toBeInTheDocument(); // nothing is being written here
    await pen.say("token", { text: "binds oxygen." });
    await user.click(screen.getAllByRole("link", { name: "Chat a1" })[0]!);
    expect(await screen.findByText("Because it binds oxygen.")).toBeInTheDocument();
    a.kept.messages.push({ id: "z", role: "assistant", content: "Because it binds oxygen." });
    await pen.say("done", { result: {} });
    await pen.end();
    expect(await screen.findByRole("button", { name: "Send" })).toBeInTheDocument();
    expect(screen.getAllByText("Because it binds oxygen.")).toHaveLength(1);
  });

  it("can be stopped, says so and can be asked again, and writing goes on in the box", async () => {
    const a = chat("a2"), pen = writing();
    const { mock, user } = open("/chat/a2", { ...a.routes, "GET /api/v1/jobs/job-a2/events": pen.answer, "POST /api/v1/jobs/job-a2/cancel": {} });
    await user.type(await box(), "Why?{Enter}");
    await user.click(await screen.findByRole("button", { name: "Stop" }));
    await waitFor(() => expect(mock.calls.some((c) => c.path === "/api/v1/jobs/job-a2/cancel")).toBe(true));
    expect(screen.getByRole("button", { name: "Stop" })).toBeDisabled();
    expect(await box()).toHaveFocus();
    await pen.say("error", { error: "cancelled", cancelled: true });
    await pen.end();
    expect(await screen.findByText("You stopped this answer.")).toBeInTheDocument();
    mock.routes["GET /api/v1/jobs/job-a2/events"] = writing().answer;
    await user.click(screen.getByRole("button", { name: "Ask again" }));
    await waitFor(() => expect(sent(mock)).toEqual(["Why?", "Why?"]));
    expect(screen.getAllByRole("heading", { name: "Why?" }).filter((h) => h.tagName === "H2")).toHaveLength(1); // one question, asked twice
  });

  it("says what went wrong when it breaks off, and sends the question again", async () => {
    const a = chat("a3"), pen = writing();
    const { mock, user } = open("/chat/a3", { ...a.routes, "GET /api/v1/jobs/job-a3/events": pen.answer });
    await user.type(await box(), "Why?{Enter}");
    await pen.say("token", { text: "Beca" });
    await pen.end(); // without "done"
    expect(await screen.findByText(/^The reply failed:/)).toBeInTheDocument();
    expect(screen.getByText("Beca")).toBeInTheDocument(); // what was written stays
    await user.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(sent(mock)).toEqual(["Why?", "Why?"]));
  });

  it("keeps the view at the end until the reader scrolls up, and offers a way back down", async () => {
    const a = chat("a4", [...ASKED]);
    const { user } = open("/chat/a4", a.routes);
    const view = await screen.findByRole("region", { name: "Chat a4" });
    Object.defineProperties(view, { scrollHeight: { value: 2000 }, clientHeight: { value: 500 } });
    const to = vi.fn();
    view.scrollTo = to as never;
    view.scrollTop = 1500;
    fireEvent.scroll(view);
    expect(screen.queryByRole("button", { name: "Scroll to the latest message" })).not.toBeInTheDocument();
    view.scrollTop = 900;
    fireEvent.scroll(view);
    await user.click(screen.getByRole("button", { name: "Scroll to the latest message" }));
    expect(to).toHaveBeenCalledWith(expect.objectContaining({ top: 2000 }));
    expect(view).toHaveFocus(); // the button is about to go
  });

  it("does not slide away from a long question that is opened at the end", async () => {
    const long = "A pasted abstract. ".repeat(40).trim(), a = chat("a6", [{ id: "u", role: "user", content: long }, ASKED[1]!]);
    const { user } = open("/chat/a6", a.routes);
    const view = await screen.findByRole("region", { name: "Chat a6" });
    let tall = 900;
    Object.defineProperties(view, { scrollHeight: { get: () => tall }, clientHeight: { value: 500 } });
    view.scrollTop = 400;
    fireEvent.scroll(view);
    await user.click(screen.getByRole("button", { name: "Show all" }));
    tall = 1700; // the question grows where the reader is looking
    fireEvent.scroll(view);
    expect(view.scrollTop).toBe(400);
    expect(screen.getByRole("button", { name: "Scroll to the latest message" })).toBeInTheDocument();
  });
});

describe("a message that did not get through", () => {
  it("is back in the box with the reason, before what was written since", async () => {
    const a = chat("a5", [...ASKED]);
    let fail!: (r: Response) => void;
    const { user } = open("/chat/a5", { ...a.routes, "POST /api/v1/chats/a5/messages": () => new Promise<Response>((r) => { fail = r; }) });
    await user.type(await box(), "Why?{Enter}");
    await user.type(await box(), "And then?");
    await act(async () => fail(broken("The disk is full.")));
    expect(await screen.findByRole("alert")).toHaveTextContent("Your message could not be sent and is back in the box. \u2068The disk is full.\u2069");
    expect(await box()).toHaveValue("Why?\n\nAnd then?");
  });
  it("is back in the box when the new chat could not be made", async () => {
    let fail!: (r: Response) => void;
    const { user } = open("/chat", { "POST /api/v1/chats": () => new Promise<Response>((r) => { fail = r; }) });
    await user.type(await box(), "Why?{Enter}");
    await user.type(await box(), "And then?");
    await act(async () => fail(broken("The disk is full.")));
    expect(await screen.findByRole("alert")).toHaveTextContent("The disk is full.");
    expect(await box()).toHaveValue("Why?\n\nAnd then?");
    expect(where()).toBe("/chat");
  });
});

describe("a new chat", () => {
  it("lets the next message be written while the first one starts the chat", async () => {
    const a = chat("n2");
    let made!: (r: object) => void;
    const { mock, user } = open("/chat", { ...a.routes, "POST /api/v1/chats": () => new Promise((r) => { made = r; }), "GET /api/v1/jobs/job-n2/events": writing().answer });
    await user.type(await box(), "One{Enter}");
    await user.type(await box(), "Tw");
    await act(async () => made(a.kept));
    await waitFor(() => expect(sent(mock)).toEqual(["One"]));
    await waitFor(() => expect(where()).toBe("/chat/n2")); // the box is another one now
    await user.keyboard("o");
    expect(await box()).toHaveValue("Two");
  });
  it("sends a question from Home at once, and going back does not ask it again", async () => {
    const a = chat("n1");
    const { mock } = open("/chat?mode=qa&q=What%20is%20rubisco%3F", { ...a.routes, "POST /api/v1/chats": a.kept, "GET /api/v1/jobs/job-n1/events": writing().answer });
    await waitFor(() => expect(sent(mock)).toEqual(["What is rubisco?"]));
    await waitFor(() => expect(where()).toBe("/chat/n1")); // in place of the address with the question
    expect(mock.calls.find((c) => c.method === "POST" && c.path === "/api/v1/chats")?.body).toMatchObject({ mode: "qa", scope: {} });
  });
  it("keeps that question in the box while there is no model, and an example too", async () => {
    const { mock, user } = open("/chat?mode=qa&q=What%20is%20rubisco%3F", { ...NO_MODEL, "GET /api/v1/library": [DOC()] });
    await waitFor(async () => expect(await box()).toHaveValue("What is rubisco?"));
    await waitFor(() => expect(where()).toBe("/chat?mode=qa")); // the address no longer holds the question, so coming back does not ask it
    await user.click(await screen.findByRole("button", { name: "Compare the methods in my documents" }));
    expect(await box()).toHaveValue("What is rubisco?\n\nCompare the methods in my documents"); // the question is not lost
    expect(await box()).toHaveFocus();
    expect(mock.calls.some((c) => c.method === "POST")).toBe(false);
  });
  it("lets an example take the place of an example, never of what was written", async () => {
    const { user } = open("/chat", NO_MODEL);
    await screen.findByText("No model is active.");
    await user.click(screen.getByRole("button", { name: "Explain photosynthesis simply" }));
    await user.click(screen.getByRole("button", { name: "Quiz me on the French Revolution" }));
    expect(await box()).toHaveValue("Quiz me on the French Revolution");
    await user.type(await box(), ", in French");
    await user.click(screen.getByRole("button", { name: "Explain photosynthesis simply" }));
    expect(await box()).toHaveValue("Quiz me on the French Revolution, in French\n\nExplain photosynthesis simply");
  });
  it("shows the three kinds with what each does, and examples that fit the chosen one", async () => {
    const { user } = open("/chat");
    const kinds = within(await screen.findByRole("radiogroup", { name: "Chat mode" }));
    expect(kinds.getByRole("radio", { name: "Free chat" })).toBeChecked();
    expect(screen.queryByRole("button", { name: /^Search in/ })).not.toBeInTheDocument(); // a free chat reads nothing
    await user.click(kinds.getByRole("radio", { name: "Tutor (Socratic)" }));
    expect(kinds.getByRole("radio", { name: "Tutor (Socratic)" })).toHaveAccessibleDescription("Guides you with questions instead of handing over the answer.");
    expect(screen.getByRole("button", { name: "Teach me the Krebs cycle" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Search in: Whole library" })).toBeInTheDocument();
  });
  it("reads the collection the address names, and tells the engine so", async () => {
    const a = chat("n3", [], { mode: "tutor" });
    const { mock, user } = open("/chat?mode=tutor&collection=c1", { ...a.routes, "GET /api/v1/collections": [{ id: "c1", name: "Week 3", project_id: null, doc_count: 1 }], "POST /api/v1/chats": a.kept, "GET /api/v1/jobs/job-n3/events": writing().answer });
    expect(await screen.findByRole("button", { name: "Search in: Week 3" })).toBeInTheDocument();
    await user.type(await box(), "Where do we start?{Enter}");
    await waitFor(() => expect(sent(mock)).toEqual(["Where do we start?"]));
    expect(mock.calls.find((c) => c.method === "POST" && c.path === "/api/v1/chats")?.body).toMatchObject({ mode: "tutor", scope: { collection_id: "c1" } });
  });
  it("says when there is nothing to answer from, or not yet", async () => {
    const { user } = open("/chat?mode=qa");
    expect(await screen.findByText(/^There are no documents to answer from yet/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Open the Library" }));
    expect(where()).toBe("/library");
  });
  it("names a document that is still being prepared as the one it will read", async () => {
    open("/chat?mode=qa&doc=d1", { "GET /api/v1/library": [DOC({ status: "embedding" })] });
    expect(await screen.findByText(/^Your documents are still being prepared/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Search in: Biology" })).toBeInTheDocument();
  });
});

describe("the bar and its panels", () => {
  it("shows the passages behind the answer, and Escape goes back to the opener", async () => {
    const { user } = open("/chat/p1", chat("p1", [...ASKED]).routes);
    await user.click(await screen.findByRole("button", { name: "Sources" }));
    const panel = within(await screen.findByRole("complementary", { name: "Sources" }));
    expect(panel.getByText("Passages behind the answer to “\u2068Which enzyme?\u2069”")).toBeInTheDocument();
    const passage = panel.getByRole("link", { name: "Open p. 2 in Biology" });
    expect(passage).toHaveTextContent("RuBisCO binds carbon dioxide.");
    expect(passage).toHaveAttribute("href", "/reader/d1?page=2&hl=k1");
    await waitFor(() => expect(passage).toHaveFocus());
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("complementary", { name: "Sources" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sources" })).toHaveFocus();
  });
  it("shows the passage at a number that is reached with the keyboard", async () => {
    open("/chat/p2", chat("p2", [...ASKED]).routes);
    const number = await screen.findByRole("link", { name: "Open p. 2 in Biology" });
    act(() => number.focus());
    expect((await screen.findAllByText("RuBisCO binds carbon dioxide.")).length).toBeGreaterThan(0);
  });
  it("marks a passage that the answer did not name itself", async () => {
    open("/chat/p3", chat("p3", [ASKED[0]!, { id: "a", role: "assistant", content: "An enzyme.", citations: [{ ...CITE, inferred: true }] }]).routes);
    expect(await screen.findByText("This answer does not name its source. The passage that fits it best:")).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Sources" })).toHaveTextContent(/^Biology p\. 2$/); // no number: the text has none
  });
  it("finds a chat in the list, and opens it", async () => {
    const { user } = open("/chat", { ...chat("l2").routes, "GET /api/v1/chats": [{ id: "l1", title: "Osmosis", mode: "tutor", created_at: new Date().toISOString() }, { id: "l2", title: "Krebs cycle", mode: "qa", created_at: "2020-01-01T10:00:00Z" }] });
    await user.click(await screen.findByRole("button", { name: "All chats" }));
    const panel = within(await screen.findByRole("complementary", { name: "All chats" }));
    expect(within(await panel.findByRole("region", { name: "Today" })).getByRole("listitem")).toHaveTextContent("Tutor (Socratic)");
    await waitFor(() => expect(panel.getByRole("searchbox", { name: "Search chats" })).toHaveFocus());
    await user.keyboard("zzz");
    expect(panel.getByText("No chats match.")).toBeInTheDocument();
    await user.clear(panel.getByRole("searchbox"));
    await user.keyboard("KREBS");
    expect(panel.queryByRole("link", { name: "Osmosis" })).not.toBeInTheDocument();
    await user.click(panel.getByRole("link", { name: "Krebs cycle" }));
    expect(where()).toBe("/chat/l2");
    await user.click(screen.getByRole("button", { name: "All chats" })); // closes it again
    expect(screen.queryByRole("complementary", { name: "All chats" })).not.toBeInTheDocument();
  });
  it("asks before it deletes a chat", async () => {
    const { mock, user } = open("/chat/d1", { ...chat("d1", [...ASKED]).routes, "DELETE /api/v1/chats/d1": { ok: true } });
    const ask = async () => { await user.click(await screen.findByRole("button", { name: "More" })); await user.click(await screen.findByRole("menuitem", { name: "Delete chat" })); return within(await screen.findByRole("dialog")); };
    const deleted = () => mock.calls.filter((c) => c.method === "DELETE").length;
    let window = await ask();
    expect(window.getByText("Delete “\u2068Chat d1\u2069”?")).toBeInTheDocument();
    await user.click(window.getByRole("button", { name: "Cancel" }));
    expect(deleted()).toBe(0);
    window = await ask();
    await user.click(window.getByRole("button", { name: "Delete chat" }));
    await waitFor(() => expect(where()).toBe("/chat"));
    expect(deleted()).toBe(1);
  });
  it("says so when a chat could not be deleted, until that is closed", async () => {
    const { user } = open("/chat/d2", { ...chat("d2", [...ASKED]).routes, "DELETE /api/v1/chats/d2": () => broken("The disk is full.") });
    await user.click(await screen.findByRole("button", { name: "More" }));
    await user.click(await screen.findByRole("menuitem", { name: "Delete chat" }));
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Delete chat" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("The chat could not be deleted. \u2068The disk is full.\u2069");
    expect(where()).toBe("/chat/d2");
    expect(await box()).toHaveFocus(); // not the More button, whose tip would cover the notice
    await user.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(await box()).toHaveFocus();
  });
  it("says so when a chat is gone, and when it could not be loaded", async () => {
    const { mock, user } = open("/chat/none", { "GET /api/v1/chats/none": () => broken("disk", 500) });
    await user.click(await screen.findByRole("button", { name: "Try again" }));
    mock.routes["GET /api/v1/chats/none"] = () => broken("not found", 404);
    await user.click(await screen.findByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("heading", { name: "This chat no longer exists" })).toBeInTheDocument();
    expect(screen.queryByLabelText("Your message")).not.toBeInTheDocument();
  });
  it("starts a new chat of another kind that reads the same", async () => {
    const { user } = open("/chat/k1", { ...chat("k1", [...ASKED], { scope: { doc_id: "d1" } }).routes, "GET /api/v1/library": [DOC()] });
    await user.click(await screen.findByRole("button", { name: "Ask your documents" }));
    expect(screen.getByText("Search in: Biology")).toBeInTheDocument(); // what it reads, named for screen readers
    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("button", { name: "Ask your documents" }));
    await user.click(await screen.findByRole("menuitemradio", { name: /^Tutor/ }));
    expect(where()).toBe("/chat");
    expect(await screen.findByRole("radio", { name: "Tutor (Socratic)" })).toBeChecked();
    expect(screen.getByRole("button", { name: "Search in: Biology" })).toBeInTheDocument();
  });
});

describe("a model picked in the box", () => {
  const model = (id: string, name: string, active: boolean) => ({ ...MODEL, id, name, active });
  it("is said to be starting, and why it did not, while the one before it stays", async () => {
    const pen = writing();
    const { mock, user } = open("/chat/m1", { ...chat("m1", [...ASKED]).routes, "GET /api/v1/models/installed": [model("a", "Alpha", true), model("b", "Beta", false)], "POST /api/v1/models/activate": { jobId: "act" }, "GET /api/v1/jobs/act/events": pen.answer });
    await user.click(await screen.findByRole("button", { name: "Model: Alpha" }));
    await user.click(await screen.findByRole("menuitem", { name: "Beta" }));
    expect(await screen.findByText("Your model is loading. You can start as soon as it is ready.")).toBeInTheDocument();
    expect(mock.calls.find((c) => c.path === "/api/v1/models/activate")?.body).toEqual({ id: "b" });
    await user.type(await box(), "Why?");
    expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Model: Alpha" })).toBeDisabled();
    await pen.say("error", { error: "Not enough free memory." });
    await pen.end();
    expect(await screen.findByText("The model did not start: \u2068Not enough free memory.\u2069")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Send" })).toBeEnabled(); // the model before it still answers
    await user.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByText(/did not start/)).not.toBeInTheDocument();
    expect(await box()).toHaveFocus();
  });
});
