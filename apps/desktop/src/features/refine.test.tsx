import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Editor } from "@tiptap/core";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppRoutes } from "@/app/App";
import { docToContent } from "@/editor/convert";
import { DOCUMENT_EXTENSIONS } from "@/editor/extensions";
import { initI18n } from "@/lib/i18n";
import type { Block, Document, Section } from "@/lib/document";
import { useDocumentPanel } from "@/features/create/document/panel";
import { targetFromSelection } from "@/features/refine/target";
import { useUi } from "@/stores/ui";
import { mockApi, sseResponse, type Mock } from "@/test/mockApi";

function renderAt(path: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><AppRoutes /></MemoryRouter>
    </QueryClientProvider>,
  );
}
// a presentation with its assistant open and a document with no panel open, in a window wide enough for the list next to the page
beforeEach(async () => { vi.unstubAllGlobals(); window.innerWidth = 1280; useUi.setState({ slidePanel: "assistant" }); useDocumentPanel.setState({ panel: null }); await initI18n("en"); });
afterEach(() => { vi.useRealTimers(); });

const sec = (id: string, title: string, blocks: Block[], over: Partial<Section> = {}): Section => ({ id, title, level: 1, layout: null, blocks, notes: null, status: "done", intent: "", ...over });
const para = (id: string, text: string): Block => ({ id, type: "paragraph", text });
const doc = (over: Partial<Document> = {}): Document => ({
  id: "doc1", kind: "report", title: "Report", subtitle: null, authors: null, language: "en", themeId: "academic", settings: {},
  sections: [
    sec("s1", "Intro", [para("a1", "Plants make **sugar** from light."), para("a2", "The Calvin cycle fixes carbon."), { id: "a3", type: "bullets", ordered: false, items: ["light", "water"] }]),
    sec("s2", "Method", [para("b1", "We measured oxygen.")]),
  ], bibliography: [], version: 3, updatedAt: "2026-12-09T10:00:00Z", ...over,
});
const deck = (): Document => doc({ kind: "slides", themeId: "bold-pitch", sections: [sec("p1", "Photosynthesis", [para("p1a", "A long introduction to the topic.")], { layout: "title" }), sec("p2", "Cycle", [para("p2a", "Fixes carbon.")], { layout: "title_bullets" })] });
const VERSIONS = [{ version: 3, author: "ai:refine", created_at: "2026-12-09T10:05:00Z", kind: "edit", branch: "main", parent: 2, summary: {}, label: "" }, { version: 2, author: "user", created_at: "2026-12-09T10:02:00Z", kind: "edit", branch: "main", parent: 1, summary: {}, label: "" }];
const ACTIONS = [
  { key: "shorten", label: "Shorten", needs: [], types: [] }, { key: "expand", label: "Expand", needs: [], types: [] },
  { key: "formalize", label: "Make it formal", needs: [], types: [] }, { key: "translate", label: "Translate", needs: ["language"], types: [] },
  { key: "fix_grammar", label: "Fix grammar", needs: [], types: [] },
];
const base = (d: Document, extra: Record<string, unknown> = {}) => ({
  "GET /api/v1/documents/doc1": d, "GET /api/v1/documents": [], "GET /api/v1/documents/doc1/versions": VERSIONS, "GET /api/v1/refine/actions": ACTIONS, "GET /api/v1/documents/doc1/branches": [], ...extra,
});
const calls = (m: Mock, path: string) => m.calls.filter((c) => c.method === "POST" && c.path === path);
const proposal = (sel: object, over: object = {}) => ({
  baseVersion: 3, selection: sel, instruction: "Shorten",
  changes: [{ blockId: "p1a", before: para("p1a", "A long introduction to the topic."), after: [para("p1a", "A short introduction to the topic.")], droppedCitations: [], inline: [{ op: "equal", text: "A" }, { op: "delete", text: "long" }, { op: "equal", text: "introduction" }, { op: "insert", text: "short" }] }],
  skipped: [], ...over,
});
const SEL = { sectionId: "p1", blockIds: ["p1a"], snippet: null };

async function openRefine(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole("button", { name: "Refine" }));
  return await screen.findByRole("complementary", { name: "Refine" });
}

// -- what the selection means ---------------------------------------------------------------------------
describe("selection target", () => {
  const make = () => {
    const d = doc();
    const editor = new Editor({ extensions: DOCUMENT_EXTENSIONS, content: docToContent(d) });
    const pos = (needle: string) => { let at = -1; editor.state.doc.descendants((n, p) => { if (at < 0 && n.isText && n.text?.includes(needle)) at = p + (n.text?.indexOf(needle) ?? 0); }); return at; };
    return { d, editor, pos, target: (from: number, to: number) => targetFromSelection(editor.state.doc, from, to, d.sections) };
  };

  it("a cursor means the block it is in", () => {
    const { target, pos } = make();
    expect(target(pos("Calvin") + 2, pos("Calvin") + 2)).toEqual({ sectionId: "s1", blockIds: ["a2"], snippet: null, sectionTitle: "Intro" });
  });
  it("a selection across blocks means those blocks, never another section's", () => {
    const { target, pos } = make();
    expect(target(pos("Calvin"), pos("oxygen") + 3)?.blockIds).toEqual(["a2", "a3", ]);
    expect(target(pos("Calvin"), pos("oxygen") + 3)?.sectionId).toBe("s1");
  });
  it("selected words inside one paragraph are the snippet, with their formatting", () => {
    const { target, pos } = make();
    const t = target(pos("sugar") - 0, pos("from light") + 4);
    expect(t?.blockIds).toEqual(["a1"]);
    expect(t?.snippet).toBe("**sugar** from");
  });
  it("selecting a whole paragraph is just refining the paragraph", () => {
    const { target, pos } = make();
    const from = pos("The Calvin"), to = pos("The Calvin") + "The Calvin cycle fixes carbon.".length;
    expect(target(from, to)).toMatchObject({ blockIds: ["a2"], snippet: null });
  });
  it("lists never get a snippet, and a cursor in a section title means the whole section", () => {
    const { target, pos } = make();
    expect(target(pos("light", ) + 0, pos("light") + 1)).toBeTruthy();
    const list = pos("water");
    expect(target(list, list + 3)).toMatchObject({ blockIds: ["a3"], snippet: null });
    expect(target(pos("Intro") + 1, pos("Intro") + 1)).toMatchObject({ sectionId: "s1", blockIds: ["a1", "a2", "a3"], snippet: null });
  });
});

// -- refine flow --------------------------------------------------------------------------------------------
describe("refine panel", () => {
  it("tells you to select something when nothing is selected, and refines a whole slide without selecting", async () => {
    mockApi(base(doc()));
    renderAt("/create/doc1");
    const user = userEvent.setup();
    const panel = await openRefine(user);
    expect(within(panel).getByRole("status")).toHaveTextContent("Click in a paragraph or select some text");
    expect(within(panel).getByRole("button", { name: "Send" })).toBeDisabled();
    expect(await within(panel).findByRole("button", { name: "Shorten" })).toBeDisabled();
  });

  it("tells what it is doing in one small line, with no progress bar, and Stop cancels the job", async () => {
    let finish: () => void = () => undefined;
    const events = new ReadableStream<Uint8Array>({ start(c) { finish = () => { c.enqueue(new TextEncoder().encode(`event: error\ndata: ${JSON.stringify({ error: "cancelled", cancelled: true })}\n\n`)); c.close(); }; } });
    const mock = mockApi(base(deck(), {
      "POST /api/v1/documents/doc1/refine": { jobId: "rf1" },
      "GET /api/v1/jobs/rf1/events": () => new Response(events, { status: 200, headers: { "content-type": "text/event-stream" } }),
      "POST /api/v1/jobs/rf1/cancel": () => { finish(); return { ok: true }; },
    }));
    renderAt("/create/doc1");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Shorten" }));
    expect(await screen.findByText("Rewriting Slide 1 · Photosynthesis")).toBeInTheDocument();
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
    expect(screen.getByText("on Slide 1 · Photosynthesis")).toBeInTheDocument(); // the request remembers what it was about
    // Stop is in the bar above the slide too, so it is there when this panel is closed
    expect(within(screen.getByRole("region", { name: "Canvas" })).getByRole("button", { name: "Stop" })).toBeEnabled();
    await user.click(within(screen.getByRole("complementary", { name: "Assistant" })).getByRole("button", { name: /stop/i }));
    await waitFor(() => expect(calls(mock, "/api/v1/jobs/rf1/cancel").length).toBe(1));
  });

  it("a quick action proposes a diff in the chat; accepting applies it and can be undone from the message", async () => {
    const mock = mockApi(base(deck(), {
      "POST /api/v1/documents/doc1/refine": { jobId: "rf1" },
      "GET /api/v1/jobs/rf1/events": sseResponse([["progress", { progress: 0.5, message: "Refining 1 of 1" }], ["done", { result: proposal(SEL) }]]),
      "POST /api/v1/documents/doc1/refine/apply": { ...deck(), version: 4 },
      "POST /api/v1/documents/doc1/revert": { ...deck(), version: 5 },
    }));
    renderAt("/create/doc1");
    const user = userEvent.setup();
    expect(await screen.findByText("Slide 1 · Photosynthesis")).toBeInTheDocument(); // the slide is the context, inside the input
    await user.click(await screen.findByRole("button", { name: "Shorten" }));
    expect(await screen.findByText(/Here is the new version/)).toBeInTheDocument();
    expect(calls(mock, "/api/v1/documents/doc1/refine")[0]!.body).toMatchObject({ selection: SEL, action: "shorten", controls: { formality: 0, length: 0, level: null }, branch: "main" });
    expect(screen.getByText("long").closest("del")).not.toBeNull();
    expect(screen.getByText("short").closest("ins")).not.toBeNull();
    expect(calls(mock, "/api/v1/documents/doc1/refine/apply").length).toBe(0); // nothing is written by a proposal
    await user.click(screen.getByRole("button", { name: "Accept" }));
    await waitFor(() => expect(calls(mock, "/api/v1/documents/doc1/refine/apply").length).toBe(1));
    expect(calls(mock, "/api/v1/documents/doc1/refine/apply")[0]!.body).toMatchObject({ selection: SEL, base_version: 3, changes: [{ blockId: "p1a", after: [{ id: "p1a", type: "paragraph", text: "A short introduction to the topic." }] }] });
    const applied = await screen.findByText("Applied. You can undo it.");
    expect(screen.queryByText(/Here is the new version/)).not.toBeInTheDocument();
    const undo = screen.getAllByRole("button", { name: "Undo" }).find((b) => b.compareDocumentPosition(applied) & Node.DOCUMENT_POSITION_PRECEDING);
    await user.click(undo!);
    await waitFor(() => expect(calls(mock, "/api/v1/documents/doc1/revert")[0]?.body).toEqual({ version: 3 }));
  });

  it("discard writes nothing", async () => {
    const mock = mockApi(base(deck(), { "POST /api/v1/documents/doc1/refine": { jobId: "rf1" }, "GET /api/v1/jobs/rf1/events": sseResponse([["done", { result: proposal(SEL) }]]) }));
    renderAt("/create/doc1");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Shorten" }));
    await user.click(await screen.findByRole("button", { name: "Discard" }));
    expect(await screen.findByText("Discarded. Nothing was changed.")).toBeInTheDocument();
    expect(calls(mock, "/api/v1/documents/doc1/refine/apply").length + calls(mock, "/api/v1/documents/doc1/ops").length).toBe(0);
  });

  it("a typed request refines the current slide, and translate sends its language", async () => {
    const mock = mockApi(base(deck(), { "POST /api/v1/documents/doc1/refine": { jobId: "rf1" }, "GET /api/v1/jobs/rf1/events": () => sseResponse([["done", { result: proposal(SEL) }]]) }));
    renderAt("/create/doc1");
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText("Ask for a change to this slide"), "Make it punchier{Enter}");
    await waitFor(() => expect(calls(mock, "/api/v1/documents/doc1/refine").length).toBe(1));
    expect(calls(mock, "/api/v1/documents/doc1/refine")[0]!.body).toMatchObject({ selection: SEL, instruction: "Make it punchier", action: null });
    expect(screen.getByText("Make it punchier")).toBeInTheDocument();
    await user.click(await screen.findByRole("button", { name: "Discard" }));
    await user.click(screen.getByRole("button", { name: "Translate" }));
    await user.click(await screen.findByRole("menuitem", { name: "العربية" }));
    await waitFor(() => expect(calls(mock, "/api/v1/documents/doc1/refine").length).toBe(2));
    expect(calls(mock, "/api/v1/documents/doc1/refine")[1]!.body).toMatchObject({ action: "translate", params: { language: "ar" } });
  });

  it("warns about dropped citations and drift, and says when nothing changed", async () => {
    const dropped = proposal(SEL, { changes: [{ ...proposal(SEL).changes[0], droppedCitations: ["r1"], drift: true }] });
    const mock = mockApi(base(deck(), { "POST /api/v1/documents/doc1/refine": { jobId: "rf1" }, "GET /api/v1/jobs/rf1/events": sseResponse([["done", { result: dropped }]]) }));
    renderAt("/create/doc1");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Shorten" }));
    expect(await screen.findByText("Citations this change removes: 1")).toBeInTheDocument();
    expect(screen.getByText(/drifted from the original meaning/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Discard" }));
    mock.routes["GET /api/v1/jobs/rf1/events"] = sseResponse([["done", { result: proposal(SEL, { changes: [], skipped: [{ blockId: "p1a", reason: "unchanged" }] }) }]]);
    await user.click(screen.getByRole("button", { name: "Shorten" }));
    expect(await screen.findByText("The AI did not change anything.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Accept" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Close" })).toBeInTheDocument();
  });

  it("a document that changed since the proposal asks to refine again instead of overwriting", async () => {
    const mock = mockApi(base(deck(), { "POST /api/v1/documents/doc1/refine": { jobId: "rf1" }, "GET /api/v1/jobs/rf1/events": () => sseResponse([["done", { result: proposal(SEL) }]]),
      "POST /api/v1/documents/doc1/refine/apply": () => new Response(JSON.stringify({ detail: "This document changed." }), { status: 409, headers: { "content-type": "application/json" } }) }));
    renderAt("/create/doc1");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Shorten" }));
    await user.click(await screen.findByRole("button", { name: "Accept" }));
    expect(await screen.findByText(/changed since this was proposed/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Accept" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Refine again" }));
    await waitFor(() => expect(calls(mock, "/api/v1/documents/doc1/refine").length).toBe(2));
  });

  it("shows a readable error when the model is unavailable", async () => {
    mockApi(base(deck(), { "POST /api/v1/documents/doc1/refine": { jobId: "rf1" }, "GET /api/v1/jobs/rf1/events": sseResponse([["error", { error: "No model is active. Open Models and choose one first." }]]) }));
    renderAt("/create/doc1");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Shorten" }));
    expect(await screen.findByText(/Could not refine: No model is active/)).toBeInTheDocument();
  });

  it("checks spelling from the chat and fixes one suggestion or all of them", async () => {
    const found = { baseVersion: 3, checked: 2, failed: 0, truncated: false, suggestions: [
      { id: "x1", sectionId: "p1", blockId: "p1a", index: null, original: "introdution", suggestion: "introduction", reason: "Spelling.", kind: "spelling" },
      { id: "x2", sectionId: "p2", blockId: "p2a", index: null, original: "Fixs", suggestion: "Fixes", reason: "Spelling.", kind: "spelling" },
      { id: "x3", sectionId: "p2", blockId: "p2a", index: null, original: "the the", suggestion: "the", reason: "Repeated word.", kind: "repetition" },
    ] };
    const mock = mockApi(base(deck(), {
      "POST /api/v1/documents/doc1/proofread": { jobId: "pf1" }, "GET /api/v1/jobs/pf1/events": sseResponse([["done", { result: found }]]),
      "POST /api/v1/documents/doc1/proofread/apply": { document: { ...deck(), version: 4 }, applied: 1, skipped: [] },
    }));
    renderAt("/create/doc1");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Check spelling" }));
    expect(await screen.findByText("Suggestions found: 3")).toBeInTheDocument();
    await user.click(screen.getAllByRole("button", { name: "Fix" })[0]!);
    await waitFor(() => expect(calls(mock, "/api/v1/documents/doc1/proofread/apply").length).toBe(1));
    expect(calls(mock, "/api/v1/documents/doc1/proofread/apply")[0]!.body).toEqual({ accept: [{ blockId: "p1a", index: null, original: "introdution", suggestion: "introduction" }], base_version: 3, branch: "main" });
    expect(await screen.findByText("Suggestions found: 2")).toBeInTheDocument();
    // mistakes come first, wording ideas after them; the next fix builds on the version the first one made
    expect(within(screen.getByRole("region", { name: "Wording ideas" })).getByRole("button", { name: "Slide 2, show “the the”" })).toBeInTheDocument();
    await user.click(within(screen.getByRole("region", { name: "Spelling and grammar" })).getByRole("button", { name: "Fix" }));
    await waitFor(() => expect(calls(mock, "/api/v1/documents/doc1/proofread/apply").length).toBe(2));
    expect(calls(mock, "/api/v1/documents/doc1/proofread/apply")[1]!.body).toMatchObject({ accept: [{ blockId: "p2a" }], base_version: 4 });
    await user.click(await screen.findByRole("button", { name: "Skip" }));
    expect(await screen.findByText("No problems found.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Fix all/ })).not.toBeInTheDocument();
  });

  it("refines the selected words in a report and can widen the scope to the whole section", async () => {
    const mock = mockApi(base(doc(), { "POST /api/v1/documents/doc1/refine": { jobId: "rf1" }, "GET /api/v1/jobs/rf1/events": sseResponse([["done", { result: proposal({ sectionId: "s1", blockIds: ["a1"], snippet: "**sugar** from" }) }]]) }));
    renderAt("/create/doc1");
    const user = userEvent.setup();
    await waitFor(() => expect(document.querySelector(".tiptap")).toBeTruthy());
    const ed = (document.querySelector(".tiptap") as unknown as { editor: Editor }).editor;
    let from = -1;
    ed.state.doc.descendants((n, p) => { if (from < 0 && n.isText && n.text?.startsWith("sugar")) from = p; });
    act(() => { ed.commands.setTextSelection({ from, to: from + "sugar from".length }); });
    const panel = await openRefine(user);
    await waitFor(() => expect(within(panel).getByRole("status")).toHaveTextContent("The selected words in “Intro”"));
    await user.click(within(panel).getByRole("radio", { name: "Whole section" }));
    expect(within(panel).getByRole("status")).toHaveTextContent("The whole section “Intro”");
    await user.click(within(panel).getByRole("radio", { name: "Selection" }));
    await user.click(within(panel).getByRole("button", { name: "Formalize".replace("Formalize", "Make it formal") }));
    await waitFor(() => expect(calls(mock, "/api/v1/documents/doc1/refine").length).toBe(1));
    expect(calls(mock, "/api/v1/documents/doc1/refine")[0]!.body).toMatchObject({ selection: { sectionId: "s1", blockIds: ["a1"], snippet: "**sugar** from" }, action: "formalize" });
  });

  it("shows a suggestion on the page of a report, keeps the old words one click away, and writes only when accepted", async () => {
    const before = para("a2", "The Calvin cycle fixes carbon."), after = para("a2", "The cycle fixes carbon.");
    const found = proposal({ sectionId: "s1", blockIds: ["a2"], snippet: null }, { changes: [{ blockId: "a2", before, after: [after], droppedCitations: [], inline: [] }] });
    const mock = mockApi(base(doc(), {
      "POST /api/v1/documents/doc1/refine": { jobId: "rf1" }, "GET /api/v1/jobs/rf1/events": sseResponse([["done", { result: found }]]),
      "POST /api/v1/documents/doc1/refine/apply": { ...doc(), version: 4 },
    }));
    renderAt("/create/doc1");
    const user = userEvent.setup();
    await waitFor(() => expect(document.querySelector(".tiptap")).toBeTruthy());
    const page = document.querySelector<HTMLElement>(".tiptap")!, ed = (page as unknown as { editor: Editor }).editor;
    let at = -1;
    ed.state.doc.descendants((n, p) => { if (at < 0 && n.isText && n.text?.startsWith("The Calvin")) at = p; });
    act(() => { ed.commands.setTextSelection(at + 2); });
    const panel = await openRefine(user);
    await user.click(await within(panel).findByRole("button", { name: "Shorten" }));
    await waitFor(() => expect(page).toHaveTextContent("The cycle fixes carbon."));
    expect(page).toHaveAttribute("contenteditable", "false"); // decided on first
    expect(within(panel).getByText(/Always read the changes/)).toBeInTheDocument();
    await user.click(screen.getByRole("radio", { name: "Before" }));
    await waitFor(() => expect(page).toHaveTextContent("The Calvin cycle fixes carbon."));
    expect(calls(mock, "/api/v1/documents/doc1/refine/apply").length + calls(mock, "/api/v1/documents/doc1/ops").length).toBe(0);
    await user.click(within(panel).getByRole("button", { name: "Accept" }));
    await waitFor(() => expect(calls(mock, "/api/v1/documents/doc1/refine/apply")[0]?.body).toMatchObject({ base_version: 3, changes: [{ blockId: "a2", after: [after] }] }));
  });

  it("shows the floating AI toolbar over selected text and starts a quick action from it", async () => {
    const mock = mockApi(base(doc(), { "POST /api/v1/documents/doc1/refine": { jobId: "rf1" }, "GET /api/v1/jobs/rf1/events": sseResponse([["done", { result: proposal({ sectionId: "s1", blockIds: ["a2"], snippet: null }) }]]) }));
    renderAt("/create/doc1");
    await waitFor(() => expect(document.querySelector(".tiptap")).toBeTruthy());
    const ed = (document.querySelector(".tiptap") as unknown as { editor: Editor }).editor;
    let from = -1;
    ed.state.doc.descendants((n, p) => { if (from < 0 && n.isText && n.text?.startsWith("The Calvin")) from = p; });
    act(() => { ed.commands.focus(); ed.commands.setTextSelection({ from, to: from + 10 }); });
    const bar = await screen.findByRole("toolbar", { name: "Text tools" });
    await userEvent.setup().click(within(bar).getByRole("button", { name: "Shorten" }));
    await waitFor(() => expect(calls(mock, "/api/v1/documents/doc1/refine").length).toBe(1));
    expect(calls(mock, "/api/v1/documents/doc1/refine")[0]!.body).toMatchObject({ action: "shorten", selection: { sectionId: "s1", blockIds: ["a2"], snippet: "The Calvin" } });
  });
});

// -- proofread -------------------------------------------------------------------------------------------------
describe("proofread", () => {
  const RESULT = { baseVersion: 3, checked: 2, failed: 0, truncated: false, suggestions: [
    { id: "a1:null:7", sectionId: "s1", blockId: "a1", index: null, original: "maek", suggestion: "make", reason: "Spelling.", kind: "spelling" },
    { id: "a3:0:0", sectionId: "s1", blockId: "a3", index: 0, original: "lite", suggestion: "light", reason: "Spelling.", kind: "spelling" },
    { id: "a2:null:4", sectionId: "s1", blockId: "a2", index: null, original: "The the", suggestion: "The", reason: "Repeated word.", kind: "repetition" },
  ] };

  const check = async (user: ReturnType<typeof userEvent.setup>) => {
    const panel = await openRefine(user);
    await user.click(within(panel).getByRole("button", { name: "Check spelling" }));
    return panel;
  };

  it("lists suggestions, lets you skip some, and applies the rest in one go", async () => {
    const mock = mockApi(base(doc(), {
      "POST /api/v1/documents/doc1/proofread": { jobId: "pf1" }, "GET /api/v1/jobs/pf1/events": sseResponse([["progress", { progress: 0.5, message: "Checking 1 of 2" }], ["done", { result: RESULT }]]),
      "POST /api/v1/documents/doc1/proofread/apply": { document: { ...doc(), version: 4 }, applied: 2, skipped: [] },
    }));
    renderAt("/create/doc1");
    const user = userEvent.setup();
    const panel = await check(user);
    expect(await within(panel).findByText("Suggestions found: 3")).toBeInTheDocument();
    expect(within(panel).getAllByText("Spelling").length).toBe(2);
    await user.click(within(within(panel).getByRole("region", { name: "Spelling and grammar" })).getByRole("button", { name: "Fix all 2" }));
    await waitFor(() => expect(calls(mock, "/api/v1/documents/doc1/proofread/apply").length).toBe(1));
    expect(calls(mock, "/api/v1/documents/doc1/proofread/apply")[0]!.body).toEqual({ accept: [{ blockId: "a1", index: null, original: "maek", suggestion: "make" }, { blockId: "a3", index: 0, original: "lite", suggestion: "light" }], base_version: 3, branch: "main" });
    expect(await within(panel).findByText("Suggestions found: 1")).toBeInTheDocument(); // the accepted ones are gone, the other one stays
    await user.click(within(panel).getByRole("button", { name: "Skip" }));
    expect(within(panel).getByText("No problems found.")).toBeInTheDocument();
    expect(calls(mock, "/api/v1/documents/doc1/proofread/apply").length).toBe(1); // skipping writes nothing
  });

  it("says when there is nothing to fix, and shows errors", async () => {
    mockApi(base(doc(), { "POST /api/v1/documents/doc1/proofread": { jobId: "pf1" }, "GET /api/v1/jobs/pf1/events": sseResponse([["done", { result: { ...RESULT, suggestions: [] } }]]) }));
    renderAt("/create/doc1");
    await check(userEvent.setup());
    expect(await screen.findByText("No problems found.")).toBeInTheDocument();
  });

  it("shows a readable error", async () => {
    mockApi(base(doc(), { "POST /api/v1/documents/doc1/proofread": { jobId: "pf1" }, "GET /api/v1/jobs/pf1/events": sseResponse([["error", { error: "There is no text to check yet." }]]) }));
    renderAt("/create/doc1");
    const user = userEvent.setup();
    const panel = await check(user);
    expect(await screen.findByText("The text could not be checked: There is no text to check yet.")).toBeInTheDocument();
    await user.click(within(screen.getByRole("alert")).getByRole("button", { name: "Close" })); // the way back to the other actions
    expect(within(panel).getByRole("button", { name: "Check spelling" })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

// -- compare -----------------------------------------------------------------------------------------------------
describe("compare versions", () => {
  const before = () => doc({ version: 2 });
  const after = () => doc({ sections: [sec("s1", "Intro", [para("a1", "Plants make glucose."), ...doc().sections[0]!.blocks.slice(1), para("n1", "A brand new paragraph.")]), doc().sections[1]!] });
  const versions = () => ({ "GET /api/v1/documents/doc1": ({ url }: { url: URL }) => (url.searchParams.get("version") === "2" ? before() : after()) });

  it("compares the previous version with the current one by default and shows what changed", async () => {
    mockApi(base(after(), versions()));
    renderAt("/create/doc1");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Compare versions" }));
    const dlg = await screen.findByRole("dialog", { name: "Compare versions" });
    expect(await within(dlg).findByText("Sections that differ: 1")).toBeInTheDocument();
    expect(within(dlg).getByText("glucose").closest("ins")).not.toBeNull();
    expect(within(dlg).getByText("sugar from light").closest("del")).not.toBeNull();
    expect(within(dlg).getByText("A brand new paragraph.")).toBeInTheDocument();
    expect(within(dlg).queryByRole("region", { name: "Method" })).not.toBeInTheDocument(); // unchanged sections are not listed
    await user.click(within(dlg).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog", { name: "Compare versions" })).not.toBeInTheDocument();
  });

  it("can be opened from a version in the history, comparing that version with the current one", async () => {
    mockApi(base(after(), versions()));
    renderAt("/create/doc1");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "History" }));
    const panel = await screen.findByRole("complementary", { name: "History" });
    await user.click((await within(panel).findAllByRole("button", { pressed: false }))[0]!); // the version before this one
    const bar = await screen.findByRole("toolbar", { name: "Older version" });
    await user.click(within(bar).getByRole("button", { name: "Compare" }));
    const dlg = await screen.findByRole("dialog", { name: "Compare versions" });
    expect(await within(dlg).findByText("Sections that differ: 1")).toBeInTheDocument();
  });

  it("says when two versions are the same", async () => {
    mockApi(base(doc()));
    renderAt("/create/doc1");
    await userEvent.setup().click(await screen.findByRole("button", { name: "Compare versions" }));
    expect(await screen.findByText(/These two versions are the same/)).toBeInTheDocument();
  });
});
