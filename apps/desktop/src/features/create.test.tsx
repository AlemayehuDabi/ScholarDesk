import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pickOption } from "@/test/select";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppRoutes } from "@/app/App";
import { initI18n } from "@/lib/i18n";
import type { Block, Document, Section } from "@/lib/document";
import { DOC, mockApi, sseResponse, type Mock } from "@/test/mockApi";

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

const TEMPLATES = [
  { id: "essay", label: "Essay", kind: "essay", description: "Introduction, argued body and conclusion.", theme: "minimal", settings: { targetWords: 1200, tone: "neutral" }, sections: [] },
  { id: "lab_report", label: "Lab report", kind: "report", description: "Aim, method, results and discussion.", theme: "academic", settings: { targetWords: 1500, tone: "formal" }, sections: [] },
  { id: "lecture_slides", label: "Lecture slides", kind: "slides", description: "A teaching deck.", theme: "bold-pitch", settings: { slideCount: 6 }, collection: "core", audience: "teaching", example: "", sections: [{ title: "Title", intent: "x", layout: "title", pictures: 0 }] },
];
const sec = (id: string, title: string, over: Partial<Section> = {}): Section => ({ id, title, level: 1, layout: null, blocks: [], notes: null, status: "outline", intent: `About ${title}`, ...over });
const para = (id: string, text: string): Block => ({ id, type: "paragraph", text });
const document = (over: Partial<Document> = {}): Document => ({
  id: "doc1", kind: "report", title: "My report", subtitle: null, authors: null, language: "en", themeId: "academic", settings: { tone: "neutral" },
  sections: [sec("s1", "Introduction"), sec("s2", "Method")], bibliography: [], version: 1, updatedAt: "2026-12-09T10:00:00Z", ...over,
});
const written = (): Document => document({
  version: 3,
  sections: [sec("s1", "Introduction", { status: "done", blocks: [para("b1", "Plants make **sugar** from light.")] }), sec("s2", "Method", { status: "done", blocks: [para("b2", "We measured oxygen.")] })],
});
const opsCalls = (m: Mock) => m.calls.filter((c) => c.method === "POST" && c.path === "/api/v1/documents/doc1/ops");
const VERSIONS = [{ version: 3, author: "ai:write", created_at: "2026-12-09T10:05:00Z", kind: "edit", branch: "main", parent: 2, summary: {}, label: "" }, { version: 1, author: "user", created_at: "2026-12-09T10:00:00Z", kind: "create", branch: "main", parent: null, summary: {}, label: "" }];
const base = (doc: Document, extra: Record<string, unknown> = {}) => ({
  "GET /api/v1/documents/doc1": doc, "GET /api/v1/documents": [], "GET /api/v1/templates": TEMPLATES, "GET /api/v1/documents/doc1/versions": VERSIONS, ...extra,
});

const SLIDE_THEMES = [
  { id: "bold-pitch", name: "Bold pitch", description: "", bestFor: "", kinds: ["slides"], colors: { bg: "#fff", text: "#111", accent: "#c4451a", heading: "#111", chart: ["#c4451a"] }, slides: { bg: "#fff", text: "#222", title: "#fff", accent: "#c4451a", titleBlock: true }, fonts: { body: "Noto Sans", heading: "Noto Sans" } },
  { id: "dark-slides", name: "Dark slides", description: "", bestFor: "", kinds: ["slides"], colors: { bg: "#0f172a", text: "#e2e8f0", accent: "#38bdf8", heading: "#f8fafc", chart: ["#38bdf8"] }, slides: { bg: "#0f172a", text: "#e2e8f0", title: "#f8fafc", accent: "#38bdf8", titleBlock: false }, fonts: { body: "Noto Sans", heading: "Noto Sans" } },
  { id: "academic", name: "Academic", description: "", bestFor: "", kinds: ["report"], colors: { bg: "#fff", text: "#111", accent: "#1d4ed8", heading: "#111", chart: ["#1d4ed8"] }, slides: { bg: "#fff", text: "#111", title: "#111", accent: "#1d4ed8", titleBlock: false }, fonts: { body: "Noto Serif", heading: "Noto Serif" } },
];
const created = (m: Mock) => m.calls.find((c) => c.method === "POST" && c.path === "/api/v1/documents")?.body;

describe("create hub", () => {
  it("offers the two kinds of work, each opening its own workspace", async () => {
    mockApi(base(document(), { "GET /api/v1/themes": SLIDE_THEMES }));
    renderAt("/create");
    const user = userEvent.setup();
    expect(await screen.findByRole("heading", { name: "What are you making?" })).toBeInTheDocument();
    const carousel = screen.getByRole("region", { name: "Kinds of work" });
    expect((await within(carousel).findAllByText("2 themes"))[0]).toBeInTheDocument(); // the slide themes only (the second is the hidden copy)
    expect(within(carousel).getAllByText("2 templates")[0]).toBeInTheDocument(); // the document templates only
    await user.click(within(carousel).getByRole("button", { name: "New presentation" }));
    expect(screen.getByTestId("where")).toHaveTextContent("/create/new/presentation");
  });

  it("keeps the copies used for the endless slide out of reach, and opens Document too", async () => {
    mockApi(base(document()));
    renderAt("/create");
    const user = userEvent.setup();
    expect(await screen.findAllByRole("button", { name: "New document" })).toHaveLength(1); // the copy is hidden and inert
    await user.click(screen.getByRole("button", { name: "New document" }));
    expect(screen.getByTestId("where")).toHaveTextContent("/create/new/document");
  });

  it("lists your documents, opens one and deletes one after confirmation", async () => {
    const mock = mockApi(base(document(), { "GET /api/v1/documents": [{ id: "doc1", project_id: null, kind: "report", title: "My report", head_version: 2, updated_at: "2026-12-09T10:00:00Z" }], "DELETE /api/v1/documents/doc1": { ok: true } }));
    vi.spyOn(window, "confirm").mockReturnValue(true);
    renderAt("/create");
    const user = userEvent.setup();
    const page = await screen.findByRole("main");
    expect(await within(page).findByText(/^Report, edited /)).toBeInTheDocument();
    await user.click(within(page).getByRole("button", { name: "More actions for My report" }));
    await user.click(screen.getByRole("menuitem", { name: "Delete" }));
    await waitFor(() => expect(mock.calls.some((c) => c.method === "DELETE" && c.path === "/api/v1/documents/doc1")).toBe(true));
    await user.click(within(page).getByRole("button", { name: "My report" }));
    expect(screen.getByTestId("where")).toHaveTextContent("/create/doc1");
  });
});

describe("new workspace", () => {
  it("creates a document from a template with its defaults, the prompt and the chosen sources, then opens it", async () => {
    const mock = mockApi(base(document(), { "GET /api/v1/library": [DOC()], "POST /api/v1/documents": { ...document(), id: "new1" } }));
    renderAt("/create/new/document");
    const user = userEvent.setup();
    expect(await screen.findByRole("heading", { name: "What do you need to write?" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Chalkboard lecture/ })).not.toBeInTheDocument(); // slide templates belong to presentations
    await user.click(await screen.findByRole("button", { name: "Lab report" }));
    expect(screen.getByLabelText("Length (words)")).toHaveTextContent("About 1500 words"); // the template's default
    expect(screen.getByRole("button", { name: "Remove: Lab report" })).toBeInTheDocument();
    await user.type(screen.getByLabelText("Describe what you want"), "Osmosis in potato cells");
    await user.click(screen.getByRole("button", { name: "Use my documents as sources" }));
    await user.click(await screen.findByRole("checkbox", { name: "Biology" }));
    await user.click(screen.getByRole("button", { name: "Draft the outline" }));
    await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent("/create/new1?request=Osmosis+in+potato+cells&src=d1"));
    expect(created(mock)).toMatchObject({ template_id: "lab_report", kind: "report", settings: { targetWords: 1500, tone: "formal" } });
  });

  it("creates a presentation with the chosen theme and slide count when Enter is pressed", async () => {
    const mock = mockApi(base(document(), { "GET /api/v1/themes": SLIDE_THEMES, "POST /api/v1/documents": { ...document({ kind: "slides" }), id: "s9" } }));
    renderAt("/create/new/presentation");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("tab", { name: "Design" }));
    await user.click(await screen.findByRole("radio", { name: "Dark slides" }));
    await user.click(screen.getByRole("tab", { name: "Assistant" }));
    await pickOption(user, screen.getByLabelText("Number of slides"), "16");
    await user.type(screen.getByLabelText("Describe what you want"), "Photosynthesis{Enter}");
    await waitFor(() => expect(created(mock)).toMatchObject({ kind: "slides", template_id: null, theme_id: "dark-slides", settings: { slideCount: 16 } }));
    await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent("/create/s9?request=Photosynthesis"));
  });

  it("can start blank, with no request for the AI", async () => {
    const mock = mockApi(base(document(), { "POST /api/v1/documents": { ...document({ kind: "slides" }), id: "s3" } }));
    renderAt("/create/new/presentation");
    await userEvent.setup().click(await screen.findByRole("button", { name: "Or start blank and write it yourself" }));
    await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent(/^\/create\/s3$/));
    expect(created(mock)).toMatchObject({ kind: "slides" });
  });

  it("shows every theme and the slide templates in the Design tab, and saves nothing until sent", async () => {
    const mock = mockApi(base(document(), { "GET /api/v1/themes": SLIDE_THEMES }));
    renderAt("/create/new/presentation");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("tab", { name: "Design" }));
    const gallery = await screen.findByRole("radiogroup", { name: "Theme" });
    expect(within(gallery).getAllByRole("radio")).toHaveLength(2);
    await user.click(within(gallery).getByRole("radio", { name: "Bold pitch" }));
    expect(within(gallery).getByRole("radio", { name: "Bold pitch" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("button", { name: /Chalkboard lecture/ })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Core" })).toBeInTheDocument(); // templates are grouped by collection
    expect(created(mock)).toBeUndefined();
  });

  it("a template picked from the start strip brings its own look, structure and settings", async () => {
    const mock = mockApi(base(document(), { "GET /api/v1/themes": SLIDE_THEMES, "POST /api/v1/documents": { ...document({ kind: "slides" }), id: "s4" } }));
    renderAt("/create/new/presentation");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: /Chalkboard lecture/ }));
    expect(screen.getAllByRole("button", { name: /Chalkboard lecture/ })[0]).toHaveAttribute("aria-pressed", "true"); // and a chip to take it off again
    await user.type(screen.getByLabelText("Describe what you want"), "Enzymes{Enter}");
    await waitFor(() => expect(created(mock)).toMatchObject({ kind: "slides", template_id: "lecture_slides", theme_id: null, settings: { slideCount: 6 } }));
  });

  it("folds the sidebar to named icons inside a workspace", async () => {
    mockApi(base(document()));
    renderAt("/create/new/presentation");
    const nav = await screen.findByRole("navigation", { name: "Main" });
    expect(within(nav).getByRole("link", { name: "Create" })).toHaveAttribute("title", "Create");
    expect(within(nav).queryByText("Create")).not.toBeInTheDocument(); // icon only; the name is its label
  });
});

describe("outline stage", () => {
  it("shows the planned sections for editing and saves changes as operations after a pause", async () => {
    const mock = mockApi(base(document(), { "POST /api/v1/documents/doc1/ops": ({ body }: { body: { ops: unknown[] } }) => ({ ...document(), version: 2, title: "My report", sections: [sec("s1", "Intro renamed"), sec("s2", "Method")], _ops: body.ops }) }));
    renderAt("/create/doc1");
    const title = (await screen.findAllByLabelText("Section title"))[0]!;
    expect(title).toHaveValue("Introduction");
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await act(async () => { const u = userEvent.setup({ advanceTimers: vi.advanceTimersByTime }); await u.clear(title); await u.type(title, "Intro renamed"); });
    expect(screen.getByText("Saving…")).toBeInTheDocument();
    expect(opsCalls(mock)).toHaveLength(0); // debounced: not saved on every keystroke
    await act(async () => { await vi.advanceTimersByTimeAsync(1500); });
    await waitFor(() => expect(opsCalls(mock)).toHaveLength(1));
    const sent = opsCalls(mock)[0]!.body as { ops: { op: string; section: { title: string } }[]; base_version: number; coalesce: boolean };
    expect(sent.base_version).toBe(1);
    expect(sent.coalesce).toBe(true);
    expect(sent.ops).toHaveLength(1);
    expect(sent.ops[0]).toMatchObject({ op: "replace_section", section: { id: "s1", title: "Intro renamed" } });
    expect(await screen.findByText("All changes saved")).toBeInTheDocument();
  });

  it("reorders, adds and removes sections", async () => {
    const mock = mockApi(base(document(), { "POST /api/v1/documents/doc1/ops": document({ version: 2 }) }));
    renderAt("/create/doc1");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Move down: Introduction" }));
    await user.click(screen.getByRole("button", { name: "Add section" }));
    await user.click(screen.getByRole("button", { name: "Remove: Method" }));
    await waitFor(() => expect(opsCalls(mock).length).toBeGreaterThan(0), { timeout: 4000 });
    const ops = (opsCalls(mock).at(-1)!.body as { ops: { op: string }[] }).ops.map((o) => o.op);
    expect(ops).toEqual(expect.arrayContaining(["delete_section", "insert_section"]));
    expect(screen.getAllByLabelText("Section title")).toHaveLength(2);
  });

  it("disables writing until every section has a title", async () => {
    mockApi(base(document({ sections: [sec("s1", "Introduction"), sec("s2", "")] })));
    renderAt("/create/doc1");
    expect(await screen.findByRole("button", { name: "Write the document" })).toBeDisabled();
  });

  it("plans the document at once when opened from the gallery with a request", async () => {
    const mock = mockApi(base(document({ sections: [] }), {
      "POST /api/v1/documents/doc1/outline": { jobId: "o1" },
      "GET /api/v1/jobs/o1/events": sseResponse([["progress", { progress: 0.3, message: "Planning the structure" }], ["done", { result: { version: 2, sections: 2 } }]]),
    }));
    renderAt("/create/doc1?request=Osmosis+essay&src=d1,d2");
    await waitFor(() => expect(mock.calls.find((c) => c.path === "/api/v1/documents/doc1/outline")?.body).toEqual({ request: "Osmosis essay", doc_ids: ["d1", "d2"], collection_id: null }));
    await waitFor(() => expect(screen.getByTestId("where")).not.toHaveTextContent("request="));
  });
});

describe("writing", () => {
  it("writes the sections, streams each into the editor as it completes, and finishes by reloading", async () => {
    let finished = false;
    const result = written();
    const mock = mockApi(base(document(), {
      "GET /api/v1/documents/doc1": () => (finished ? result : document()),
      "POST /api/v1/documents/doc1/generate": { jobId: "g1" },
      "GET /api/v1/jobs/g1/events": () => {
        finished = true;
        return sseResponse([
          ["progress", { progress: 0.1, message: "Writing “Introduction” (1 of 2)" }],
          ["op", { op: "replace_section", section: result.sections[0], version: 2 }],
          ["op", { op: "replace_section", section: result.sections[1], version: 3 }],
          ["done", { result: { written: 2, failed: [], version: 3 } }],
        ]);
      },
    }));
    renderAt("/create/doc1?src=d1");
    await userEvent.setup().click(await screen.findByRole("button", { name: "Write the document" }));
    expect(await screen.findByText(/Plants make/, {}, { timeout: 4000 })).toBeInTheDocument();
    expect(screen.getByText("We measured oxygen.")).toBeInTheDocument();
    expect(mock.calls.find((c) => c.path === "/api/v1/documents/doc1/generate")?.body).toEqual({ section_ids: null, doc_ids: ["d1"], collection_id: null });
    expect(screen.getByText("Introduction", { selector: "[data-section-title]" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Write the document" })).not.toBeInTheDocument(); // everything is written
  });

  it("reports sections that could not be written", async () => {
    mockApi(base(document(), {
      "POST /api/v1/documents/doc1/generate": { jobId: "g2" },
      "GET /api/v1/jobs/g2/events": sseResponse([["done", { result: { written: 1, failed: [{ sectionId: "s2", error: "x" }], version: 2 } }]]),
    }));
    renderAt("/create/doc1");
    await userEvent.setup().click(await screen.findByRole("button", { name: "Write the document" }));
    expect(await screen.findByText("1 part(s) could not be written. Try again.")).toBeInTheDocument();
  });

  it("shows a readable error when generation fails (for example no model)", async () => {
    mockApi(base(document(), {
      "POST /api/v1/documents/doc1/generate": { jobId: "g3" },
      "GET /api/v1/jobs/g3/events": sseResponse([["error", { error: "No model is active. Open Models and choose one first." }]]),
    }));
    renderAt("/create/doc1");
    await userEvent.setup().click(await screen.findByRole("button", { name: "Write the document" }));
    expect(await screen.findByText(/No model is active/)).toBeInTheDocument();
  });

  it("can be stopped", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => { release = r; });
    const mock = mockApi(base(document(), {
      "POST /api/v1/documents/doc1/generate": { jobId: "g4" },
      "POST /api/v1/jobs/g4/cancel": { id: "g4", status: "cancelled" },
      "GET /api/v1/jobs/g4/events": () => new Response(new ReadableStream({ async start(c) { c.enqueue(new TextEncoder().encode('event: progress\ndata: {"progress":0.2,"message":"Writing “Introduction” (1 of 2)"}\n\n')); await gate; c.close(); } }), { status: 200, headers: { "content-type": "text/event-stream" } }),
    }));
    renderAt("/create/doc1");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Write the document" }));
    await user.click(await screen.findByRole("button", { name: "Stop" }));
    await waitFor(() => expect(mock.calls.some((c) => c.path === "/api/v1/jobs/g4/cancel")).toBe(true));
    release();
    await waitFor(() => expect(screen.queryByRole("button", { name: "Stop" })).not.toBeInTheDocument());
  });
});

describe("editing a written document", () => {
  it("renders sections and formatted blocks, and the toolbar reflects the document", async () => {
    mockApi(base(written()));
    renderAt("/create/doc1");
    expect(await screen.findByText("Plants make", { exact: false })).toBeInTheDocument();
    expect(screen.getByText("sugar").tagName).toBe("STRONG");
    expect(screen.getAllByText(/Introduction|Method/, { selector: "[data-section-title]" })).toHaveLength(2);
    expect(screen.getByText("8 words")).toBeInTheDocument();
    expect(screen.getByText("All changes saved")).toBeInTheDocument();
  });

  it("autosaves an edit as a minimal replace_block operation and treats the response as the new base", async () => {
    let doc = written();
    const mock = mockApi(base(doc, { "POST /api/v1/documents/doc1/ops": ({ body }: { body: { ops: { block: { text: string } }[] } }) => { doc = { ...doc, version: 4, sections: [{ ...doc.sections[0]!, blocks: [para("b1", body.ops[0]!.block.text)] }, doc.sections[1]!] }; return doc; } }));
    let editor: import("@tiptap/core").Editor | null = null;
    vi.doMock("@/editor/DocumentEditor", async (orig) => orig());
    renderAt("/create/doc1");
    await screen.findByText("We measured oxygen.");
    const pm = document_().querySelector(".ProseMirror") as HTMLElement & { editor?: import("@tiptap/core").Editor };
    editor = pm.editor ?? null;
    expect(editor).not.toBeNull();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await act(async () => { editor!.chain().focus("end").insertContent(" More text.").run(); });
    await act(async () => { await vi.advanceTimersByTimeAsync(1500); });
    await waitFor(() => expect(opsCalls(mock)).toHaveLength(1));
    const sent = opsCalls(mock)[0]!.body as { ops: { op: string; blockId: string; block: { text: string } }[]; base_version: number };
    expect(sent.base_version).toBe(3);
    expect(sent.ops).toHaveLength(1);
    expect(sent.ops[0]).toMatchObject({ op: "replace_block", blockId: "b2" });
    expect(sent.ops[0]!.block.text).toContain("More text.");
    vi.useRealTimers();
    expect(await screen.findByText("All changes saved")).toBeInTheDocument();
    await act(async () => { await new Promise((r) => setTimeout(r, 1600)); });
    expect(opsCalls(mock)).toHaveLength(1); // saving again would mean the saved copy differs from the editor: an echo loop
  });

  it("shows a conflict when the document changed elsewhere, and reloads on request", async () => {
    let doc = written();
    const mock = mockApi(base(doc, {
      "GET /api/v1/documents/doc1": () => doc,
      "POST /api/v1/documents/doc1/ops": () => new Response(JSON.stringify({ detail: "This document changed (now version 9). Reload and try again." }), { status: 409, headers: { "content-type": "application/json" } }),
    }));
    renderAt("/create/doc1");
    const title = await screen.findByLabelText("Title");
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await act(async () => { const u = userEvent.setup({ advanceTimers: vi.advanceTimersByTime }); await u.type(title, "!"); await vi.advanceTimersByTimeAsync(1500); });
    vi.useRealTimers();
    expect(await screen.findByText("This document was changed elsewhere. Reload to continue.")).toBeInTheDocument();
    doc = { ...doc, title: "Changed elsewhere", version: 9 };
    await userEvent.setup().click(screen.getByRole("button", { name: "Reload" }));
    await waitFor(() => expect(screen.getByLabelText("Title")).toHaveValue("Changed elsewhere"));
    expect(mock.calls.filter((c) => c.method === "GET" && c.path === "/api/v1/documents/doc1").length).toBeGreaterThan(1);
  });

  it("undo flushes pending changes first, then replaces the document with the result", async () => {
    const earlier = document({ title: "Earlier title", version: 4, sections: written().sections });
    const mock = mockApi(base(written(), { "POST /api/v1/documents/doc1/undo": { changed: true, document: earlier } }));
    renderAt("/create/doc1");
    await userEvent.setup().click(await screen.findByRole("button", { name: "Undo" }));
    await waitFor(() => expect(screen.getByLabelText("Title")).toHaveValue("Earlier title"));
    expect(mock.calls.some((c) => c.path === "/api/v1/documents/doc1/undo")).toBe(true);
  });

  it("lists the version history with who made each change and restores a version", async () => {
    const restored = document({ title: "Version one", version: 4 });
    const mock = mockApi(base(written(), { "POST /api/v1/documents/doc1/revert": restored }));
    renderAt("/create/doc1");
    const list = await screen.findByRole("list", { name: "History" });
    expect(within(list).getByText("Version 3")).toBeInTheDocument();
    expect(within(list).getByText("Current")).toBeInTheDocument();
    expect(within(list).getByText(/AI writing/)).toBeInTheDocument();
    expect(within(list).getByText(/You · Created/)).toBeInTheDocument();
    await userEvent.setup().click(within(list).getByRole("button", { name: "Restore" }));
    await waitFor(() => expect(mock.calls.find((c) => c.path === "/api/v1/documents/doc1/revert")?.body).toEqual({ version: 1 }));
    await waitFor(() => expect(screen.getByLabelText("Title")).toHaveValue("Version one"));
  });

  it("changes tone and length settings through set_meta", async () => {
    const mock = mockApi(base(written(), { "POST /api/v1/documents/doc1/ops": { ...written(), version: 4, settings: { tone: "friendly" } } }));
    renderAt("/create/doc1");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("tab", { name: "Settings" }));
    await pickOption(user, screen.getByLabelText("Tone"), "friendly");
    await waitFor(() => expect(opsCalls(mock).at(-1)?.body).toMatchObject({ ops: [{ op: "set_meta", patch: { settings: { tone: "friendly" } } }], base_version: 3, coalesce: false }));
  });

  it("inserts a table from pasted data and shows backend validation errors", async () => {
    let call = 0;
    const withTable = document({ ...written(), version: 4, sections: [written().sections[0]!, { ...written().sections[1]!, blocks: [...written().sections[1]!.blocks, { id: "t1", type: "table", caption: null, header: ["A", "B"], rows: [["1", "2"]] } as never] }] });
    const mock = mockApi(base(written(), { "POST /api/v1/documents/doc1/blocks/from-data": () => (++call === 1 ? new Response(JSON.stringify({ detail: "No numeric columns were found to chart." }), { status: 422, headers: { "content-type": "application/json" } }) : withTable) }));
    renderAt("/create/doc1");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Insert from data" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText("Data"), "x,y{Enter}a,b");
    await user.click(within(dialog).getByRole("radio", { name: "Chart" }));
    await user.click(within(dialog).getByRole("button", { name: "Insert" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("No numeric columns");
    await user.click(within(dialog).getByRole("radio", { name: "Table" }));
    await user.click(within(dialog).getByRole("button", { name: "Insert" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(mock.calls.filter((c) => c.path.endsWith("/from-data")).at(-1)?.body).toMatchObject({ section_id: "s2", after_block_id: "b2", kind: "table", base_version: 3 });
    expect(await screen.findByRole("textbox", { name: "Header 1" })).toHaveValue("A");
  });
});

describe("slides", () => {
  const deck = (): Document => document({ kind: "slides", themeId: "bold-pitch", version: 3, sections: [
    sec("p1", "Photosynthesis", { layout: "title", status: "done", blocks: [para("a", "An introduction")], notes: "Welcome everyone." }),
    sec("p2", "The Calvin cycle", { layout: "title_bullets", status: "done", blocks: [{ id: "b", type: "bullets", ordered: false, items: ["Fixes carbon", "Needs ATP"] } as never], notes: "Explain the cycle." }),
  ] as never });

  it("shows a thumbnail strip, the selected slide's editor and speaker notes", async () => {
    mockApi(base(deck()));
    renderAt("/create/doc1");
    expect(await screen.findByRole("button", { name: "Slide 1: Photosynthesis" })).toHaveAttribute("aria-current", "true");
    expect(screen.getByLabelText("Speaker notes")).toHaveValue("Welcome everyone.");
    expect(screen.getAllByText("An introduction").length).toBeGreaterThanOrEqual(2); // thumbnail + the editor
    await userEvent.setup().click(screen.getByRole("button", { name: "Slide 2: The Calvin cycle" }));
    expect(screen.getByLabelText("Speaker notes")).toHaveValue("Explain the cycle.");
    expect((await screen.findAllByText(/Fixes carbon/)).length).toBeGreaterThanOrEqual(1);
    await userEvent.setup().click(screen.getByRole("tab", { name: "Design" }));
    expect(screen.getByLabelText("Layout")).toHaveTextContent("Title and bullets");
  });

  it("saves layout, notes and title edits for the selected slide", async () => {
    const mock = mockApi(base(deck(), { "POST /api/v1/documents/doc1/ops": { ...deck(), version: 4 } }));
    renderAt("/create/doc1");
    const user = userEvent.setup();
    await screen.findByRole("button", { name: "Slide 1: Photosynthesis" });
    await user.click(screen.getByRole("tab", { name: "Design" }));
    await pickOption(user, screen.getByLabelText("Layout"), "quote");
    await waitFor(() => expect(opsCalls(mock).length).toBe(1), { timeout: 4000 });
    expect(opsCalls(mock)[0]!.body).toMatchObject({ ops: [{ op: "replace_section", section: { id: "p1", layout: "quote" } }] });
  });

  it("adds a slide", async () => {
    const mock = mockApi(base(deck(), { "POST /api/v1/documents/doc1/ops": { ...deck(), version: 4 } }));
    renderAt("/create/doc1");
    await userEvent.setup().click(await screen.findByRole("button", { name: "Add slide" }));
    await waitFor(() => expect(opsCalls(mock).length).toBe(1), { timeout: 4000 });
    expect((opsCalls(mock)[0]!.body as { ops: { op: string }[] }).ops[0]!.op).toBe("insert_section");
    expect(await screen.findByRole("button", { name: /Slide 3/ })).toBeInTheDocument();
  });
});

describe("slide studio", () => {
  const deck = (): Document => document({ kind: "slides", themeId: "bold-pitch", version: 3, sections: [
    sec("p1", "Photosynthesis", { layout: "title", status: "done", blocks: [para("a", "An introduction")], notes: "Welcome everyone." }),
    sec("p2", "The Calvin cycle", { layout: "title_bullets", status: "done", blocks: [para("b", "Fixes carbon")], notes: "Explain the cycle." }),
  ] as never });
  const THEMES = [
    { id: "bold-pitch", name: "Bold pitch", description: "", bestFor: "", kinds: ["slides"], colors: { bg: "#fff", text: "#111", accent: "#c4451a", heading: "#111", chart: ["#c4451a"] }, slides: { bg: "#fff", text: "#222", title: "#fff", accent: "#c4451a", titleBlock: true }, fonts: { body: "Noto Sans", heading: "Noto Sans" } },
    { id: "dark-slides", name: "Dark slides", description: "", bestFor: "", kinds: ["slides"], colors: { bg: "#0f172a", text: "#e2e8f0", accent: "#38bdf8", heading: "#f8fafc", chart: ["#38bdf8"] }, slides: { bg: "#0f172a", text: "#e2e8f0", title: "#f8fafc", accent: "#38bdf8", titleBlock: false }, fonts: { body: "Noto Sans", heading: "Noto Sans" } },
    { id: "academic", name: "Academic", description: "", bestFor: "", kinds: ["report"], colors: { bg: "#fff", text: "#111", accent: "#1d4ed8", heading: "#111", chart: ["#1d4ed8"] }, slides: { bg: "#fff", text: "#111", title: "#111", accent: "#1d4ed8", titleBlock: false }, fonts: { body: "Noto Serif", heading: "Noto Serif" } },
  ];
  const open = (extra: Record<string, unknown> = {}) => { const m = mockApi(base(deck(), { "GET /api/v1/themes": THEMES, ...extra })); renderAt("/create/doc1"); return m; };

  it("has Assistant, Outline and Design tabs, slide actions over the canvas and a status line", async () => {
    open();
    const user = userEvent.setup();
    expect(await screen.findByRole("tab", { name: "Assistant" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("heading", { name: "What should change?" })).toBeInTheDocument(); // a written deck is refined in the Assistant's chat
    expect(screen.getByLabelText("Ask for a change to this slide")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "New slide" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Insert from data" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Compare" })).toBeInTheDocument();
    expect(screen.getByText("Slide 1 of 2")).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: "Outline" }));
    await user.click(screen.getByRole("button", { name: "The Calvin cycle" }));
    expect(screen.getByText("Slide 2 of 2")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Slide 1: Photosynthesis" }));
    expect(screen.getByText("Slide 1 of 2")).toBeInTheDocument();
  });

  it("plans first: a planned deck asks for review, then writes the slides", async () => {
    const planned = document({ kind: "slides", sections: [sec("p1", "Photosynthesis", { layout: "title" }), sec("p2", "The Calvin cycle")] as never });
    const mock = mockApi(base(planned, { "GET /api/v1/themes": THEMES, "POST /api/v1/documents/doc1/generate": { jobId: "g9" }, "GET /api/v1/jobs/g9/events": sseResponse([["done", { result: { written: 2, failed: [], version: 2 } }]]) }));
    renderAt("/create/doc1");
    const user = userEvent.setup();
    expect(await screen.findByRole("heading", { name: "Your outline has 2 slides" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Review the outline" }));
    expect(screen.getAllByLabelText("Section title")[0]).toHaveValue("Photosynthesis");
    await user.click(screen.getByRole("tab", { name: "Assistant" }));
    await user.click(screen.getByRole("button", { name: "Write the slides" }));
    await waitFor(() => expect(mock.calls.some((c) => c.path === "/api/v1/documents/doc1/generate")).toBe(true));
    expect(await screen.findByText(/Done in \d+s/)).toBeInTheDocument(); // finished steps fold into one quiet line
    expect(screen.getByText(/Your 2 slides are ready/)).toBeInTheDocument();
  });

  it("plans a gallery request inside the conversation, then offers to write the slides", async () => {
    const empty = document({ kind: "slides", sections: [] as never });
    const outlined = document({ kind: "slides", version: 2, sections: [sec("p1", "Photosynthesis", { layout: "title" }), sec("p2", "The Calvin cycle")] as never });
    const mock = mockApi(base(empty, { "GET /api/v1/themes": THEMES, "POST /api/v1/documents/doc1/outline": { jobId: "o1" }, "GET /api/v1/jobs/o1/events": sseResponse([["progress", { progress: 0.3, message: "Planning the structure" }], ["done", { result: { version: 2 } }]]) }));
    mock.routes["POST /api/v1/documents/doc1/outline"] = () => { mock.routes["GET /api/v1/documents/doc1"] = outlined; return { jobId: "o1" }; };
    renderAt("/create/doc1?request=Photosynthesis%20for%20year%2010");
    expect(await screen.findByText("Photosynthesis for year 10")).toBeInTheDocument();
    expect(await screen.findByText("The outline has 2 slides. Check it, or write the slides now.")).toBeInTheDocument();
    expect(mock.calls.filter((c) => c.method === "POST" && c.path === "/api/v1/documents/doc1/outline")).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Write the slides" })).toBeInTheDocument();
  });

  it("changes the theme from the Design tab (only themes that fit slides) and saves it as set_meta", async () => {
    const mock = open({ "POST /api/v1/documents/doc1/ops": { ...deck(), themeId: "dark-slides", version: 4 } });
    const user = userEvent.setup();
    await user.click(await screen.findByRole("tab", { name: "Design" }));
    const gallery = screen.getByRole("radiogroup", { name: "Theme" });
    expect(within(gallery).getByRole("radio", { name: "Bold pitch" })).toHaveAttribute("aria-checked", "true");
    expect(within(gallery).queryByRole("radio", { name: "Academic" })).not.toBeInTheDocument();
    await user.click(within(gallery).getByRole("radio", { name: "Dark slides" }));
    await waitFor(() => expect(opsCalls(mock).length).toBe(1));
    expect(opsCalls(mock)[0]!.body).toMatchObject({ ops: [{ op: "set_meta", patch: { themeId: "dark-slides" } }] });
    expect(await within(await screen.findByRole("radiogroup", { name: "Theme" })).findByRole("radio", { name: "Dark slides" })).toHaveAttribute("aria-checked", "true");
    expect(mock.calls.some((c) => c.path.endsWith("/generate") || c.path.endsWith("/outline"))).toBe(false); // restyling never calls the AI
  });

  it("duplicates and deletes the selected slide", async () => {
    const mock = open({ "POST /api/v1/documents/doc1/ops": { ...deck(), version: 4 } });
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Duplicate slide" }));
    expect(await screen.findByRole("button", { name: /Slide 2: Photosynthesis/ })).toBeInTheDocument();
    expect(screen.getByText("Slide 2 of 3")).toBeInTheDocument();
    await waitFor(() => expect(opsCalls(mock).length).toBe(1), { timeout: 4000 });
    expect((opsCalls(mock)[0]!.body as { ops: { op: string }[] }).ops[0]!.op).toBe("insert_section");
    await user.click(screen.getByRole("button", { name: "Delete slide" }));
    expect(screen.getByText("Slide 1 of 2")).toBeInTheDocument();
  });
});

describe("the slide canvas always shows the real slide", () => {
  const slide = (text: string, over: Partial<Section> = {}) => sec("p1", "Photosynthesis", { layout: "title_bullets", status: "done", blocks: [para("a", text)], ...over });
  const deck = (sections: Section[], version = 3): Document => document({ kind: "slides", themeId: "bold-pitch", version, sections });
  const canvas = () => globalThis.document.querySelector<HTMLElement & { editor?: import("@tiptap/core").Editor }>(".prose-slide")!;
  const SAVE = { timeout: 4000 };

  it("shows the older text after Undo, and typing then does not bring the undone text back", async () => {
    const mock = mockApi(base(deck([slide("New wording")]), {
      "POST /api/v1/documents/doc1/undo": { changed: true, document: deck([slide("Old wording")], 4) },
      "POST /api/v1/documents/doc1/ops": deck([slide("Old wording!")], 5),
    }));
    renderAt("/create/doc1");
    await waitFor(() => expect(canvas()).toHaveTextContent("New wording"));
    await userEvent.setup().click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(canvas()).toHaveTextContent("Old wording"));
    await act(async () => { canvas().editor!.chain().focus("end").insertContent("!").run(); });
    await waitFor(() => expect(opsCalls(mock)).toHaveLength(1), SAVE);
    expect(opsCalls(mock)[0]!.body).toMatchObject({ base_version: 4, ops: [{ op: "replace_block", block: { text: "Old wording!" } }] });
  });

  it("never brings one slide's text into another with the editor's own undo", async () => {
    mockApi(base(deck([slide("First slide text"), sec("p2", "Cycle", { status: "done", blocks: [para("b", "Second slide text")] })])));
    renderAt("/create/doc1");
    await userEvent.setup().click(await screen.findByRole("button", { name: "Slide 2: Cycle" }));
    await waitFor(() => expect(canvas()).toHaveTextContent("Second slide text"));
    await act(async () => { canvas().editor!.commands.undo(); });
    expect(canvas()).toHaveTextContent("Second slide text");
  });

  it("shows an accepted AI change on the slide, not only in the thumbnail", async () => {
    const change = { blockId: "a", before: para("a", "A long introduction"), after: [para("a", "Short intro")], inline: [{ op: "delete", text: "A long introduction" }, { op: "insert", text: "Short intro" }], droppedCitations: [] };
    mockApi(base(deck([slide("A long introduction")]), {
      "GET /api/v1/refine/actions": [],
      "POST /api/v1/documents/doc1/refine": { jobId: "r1" },
      "GET /api/v1/jobs/r1/events": () => sseResponse([["done", { result: { baseVersion: 3, selection: { sectionId: "p1", blockIds: ["a"], snippet: null }, instruction: "Shorter", changes: [change], skipped: [] } }]]),
      "POST /api/v1/documents/doc1/refine/apply": deck([slide("Short intro")], 4),
    }));
    renderAt("/create/doc1");
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText("Ask for a change to this slide"), "Shorter{Enter}");
    await user.click(await screen.findByRole("button", { name: /^Accept/ }));
    await waitFor(() => expect(canvas()).toHaveTextContent(/^Short intro$/));
  });

  it("fills the open slide as soon as the AI has written it, while the rest is still being written", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => { release = r; });
    const event = { op: "replace_section", section: slide("Plants store light as sugar", { intent: "About it" }), version: 4 };
    mockApi(base(deck([slide("", { status: "outline", blocks: [] }), sec("p2", "Cycle")]), {
      "POST /api/v1/documents/doc1/generate": { jobId: "w1" },
      "GET /api/v1/jobs/w1/events": () => new Response(new ReadableStream({ async start(c) { c.enqueue(new TextEncoder().encode(`event: op\ndata: ${JSON.stringify(event)}\n\n`)); await gate; c.close(); } }), { status: 200, headers: { "content-type": "text/event-stream" } }),
    }));
    renderAt("/create/doc1");
    await userEvent.setup().click(await screen.findByRole("button", { name: "Write the slides" }));
    await waitFor(() => expect(canvas()).toHaveTextContent("Plants store light as sugar"));
    release();
  });

  it("offers Undo after a stop only when something had been written", async () => {
    for (const version of [3, 4]) {
      const planned = deck([sec("p1", "Photosynthesis"), sec("p2", "Cycle")]);
      const mock = mockApi(base(planned, { "GET /api/v1/jobs/w3/events": sseResponse([["error", { error: "cancelled", cancelled: true }]]) }));
      mock.routes["POST /api/v1/documents/doc1/generate"] = () => { mock.routes["GET /api/v1/documents/doc1"] = version === 3 ? planned : deck([slide("Done"), sec("p2", "Cycle")], 4); return { jobId: "w3" }; };
      const view = renderAt("/create/doc1");
      await userEvent.setup().click(await screen.findByRole("button", { name: "Write the slides" }));
      const log = (await screen.findByText(/^Stopped/)).closest("section")!;
      expect(within(log).queryAllByRole("button", { name: "Undo" })).toHaveLength(version - 3);
      view.unmount();
    }
  });

  it("can be written by hand from an empty deck: slide, notes and Export, with no AI", async () => {
    let saved = deck([], 1);
    const mock = mockApi(base(saved, { "POST /api/v1/documents/doc1/ops": () => { saved = { ...saved, version: saved.version + 1 }; return saved; } }));
    renderAt("/create/doc1");
    const user = userEvent.setup();
    const canvasArea = await screen.findByRole("region", { name: "Canvas" });
    expect(screen.getByRole("button", { name: "Export" })).toBeDisabled(); // nothing to export yet
    await user.click(within(canvasArea).getAllByRole("button", { name: "Add slide" })[0]!);
    expect(screen.getByLabelText("Speaker notes")).toBeEnabled();
    expect(canvas()).toHaveAttribute("contenteditable", "true");
    await user.type(within(canvasArea).getByLabelText("Section title"), "Rivers");
    expect(screen.getByRole("button", { name: "Export" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: /^Write/ })).not.toBeInTheDocument();
    await waitFor(() => expect(opsCalls(mock).length).toBeGreaterThan(0), SAVE);
    expect(opsCalls(mock).at(-1)!.body).toMatchObject({ ops: [{ op: "insert_section", section: { title: "Rivers", status: "done" } }] });
  });

  it("offers the AI only the slides that are still unwritten when some were written by hand", async () => {
    const mock = mockApi(base(deck([slide("Mine"), sec("p2", "Cycle"), sec("p3", "", { intent: "" })]), {
      "POST /api/v1/documents/doc1/generate": { jobId: "w2" }, "GET /api/v1/jobs/w2/events": sseResponse([["done", { result: { written: 1, failed: [], version: 4 } }]]),
    }));
    renderAt("/create/doc1");
    await userEvent.setup().click(await screen.findByRole("button", { name: "Write the rest" }));
    await waitFor(() => expect(mock.calls.find((c) => c.path === "/api/v1/documents/doc1/generate")?.body).toMatchObject({ section_ids: ["p2"] }));
  });

  it("takes its text colour from the slide theme, whatever the app's own text colour is", async () => {
    const reset = globalThis.document.createElement("style");
    reset.textContent = `p { color: rgb(1, 2, 3); } ${readFileSync(resolve(process.cwd(), "src/editor/editor.css"), "utf8")}`;
    globalThis.document.head.prepend(reset);
    mockApi(base({ ...deck([slide("Readable")]), themeId: "dark-slides" }, { "GET /api/v1/themes": SLIDE_THEMES }));
    renderAt("/create/doc1");
    await waitFor(() => expect(canvas()).toHaveTextContent("Readable"));
    const sheet = canvas().closest<HTMLElement>(".sd-sheet")!;
    await waitFor(() => expect(sheet.style.getPropertyValue("--text")).toBe("#e2e8f0"));
    expect(sheet.style.getPropertyValue("--accent")).toBe("#e2e8f0"); // links too
    expect(getComputedStyle(canvas().querySelector("p")!).color).not.toBe("rgb(1, 2, 3)");
    reset.remove();
  });
});

describe("slide count", () => {
  const start = () => mockApi(base(document(), { "GET /api/v1/themes": SLIDE_THEMES, "POST /api/v1/documents": { ...document({ kind: "slides" }), id: "s9" } }));

  it("follows a number typed in the prompt, and shows it in the menu before anything is made", async () => {
    const mock = start();
    renderAt("/create/new/presentation");
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText("Describe what you want"), "Water cycle, 7 slides");
    expect(screen.getByLabelText("Number of slides")).toHaveTextContent("7 slides");
    await user.keyboard("{Enter}");
    await waitFor(() => expect(created(mock)).toMatchObject({ settings: { slideCount: 7 } }));
  });

  it("keeps a count picked in the menu over a number in the prompt", async () => {
    const mock = start();
    renderAt("/create/new/presentation");
    const user = userEvent.setup();
    await pickOption(user, await screen.findByLabelText("Number of slides"), "16");
    await user.type(screen.getByLabelText("Describe what you want"), "Water cycle, 7 slides{Enter}");
    await waitFor(() => expect(created(mock)).toMatchObject({ settings: { slideCount: 16 } }));
  });

  it("is saved to an empty deck when the request is typed to the assistant there", async () => {
    const empty = document({ kind: "slides", settings: { tone: "neutral", slideCount: 10 }, sections: [] });
    const mock = mockApi(base(empty, {
      "POST /api/v1/documents/doc1/ops": { ...empty, version: 2, settings: { ...empty.settings, slideCount: 6 } },
      "POST /api/v1/documents/doc1/outline": { jobId: "o1" }, "GET /api/v1/jobs/o1/events": sseResponse([["done", { result: { version: 3 } }]]),
    }));
    renderAt("/create/doc1");
    await userEvent.setup().type(await screen.findByLabelText("Describe your idea"), "Water cycle, 6 slides{Enter}");
    await waitFor(() => expect(mock.calls.some((c) => c.path === "/api/v1/documents/doc1/outline")).toBe(true));
    expect(opsCalls(mock)[0]!.body).toMatchObject({ ops: [{ op: "set_meta", patch: { settings: { slideCount: 6 } } }] });
  });
});

describe("export", () => {
  const THEMES = [
    { id: "academic", name: "Academic", description: "", bestFor: "", kinds: ["report"], colors: { bg: "#ffffff", text: "#111111", accent: "#1d4ed8", heading: "#111111", chart: ["#1d4ed8", "#d97706"] }, slides: { bg: "#fff", text: "#111", title: "#111", accent: "#1d4ed8", titleBlock: false }, fonts: { body: "Noto Serif", heading: "Noto Serif" } },
    { id: "dark-slides", name: "Dark slides", description: "", bestFor: "", kinds: ["slides", "report"], colors: { bg: "#0f172a", text: "#e2e8f0", accent: "#38bdf8", heading: "#f8fafc", chart: ["#38bdf8", "#f59e0b"] }, slides: { bg: "#0f172a", text: "#e2e8f0", title: "#f8fafc", accent: "#38bdf8", titleBlock: false }, fonts: { body: "Noto Sans", heading: "Noto Sans" } },
    { id: "resume", name: "Resume", description: "", bestFor: "", kinds: ["cv"], colors: { bg: "#fff", text: "#111", accent: "#111", heading: "#111", chart: ["#111"] }, slides: { bg: "#fff", text: "#111", title: "#111", accent: "#111", titleBlock: false }, fonts: { body: "Noto Sans", heading: "Noto Sans" } },
  ];
  const FORMATS = [{ key: "md", label: "Markdown", ext: ".md" }, { key: "pdf", label: "PDF", ext: ".pdf" }, { key: "docx", label: "Word", ext: ".docx" }];
  const html = (body: string) => new Response(`<html><body>${body}</body></html>`, { status: 200, headers: { "content-type": "text/html" } });
  const previews = (m: Mock) => m.calls.filter((c) => c.path === "/api/v1/documents/doc1/preview");
  const setup = (extra: Record<string, unknown> = {}) => mockApi(base(written(), {
    "GET /api/v1/themes": THEMES, "GET /api/v1/export/formats": FORMATS,
    "GET /api/v1/documents/doc1/preview": ({ url }: { url: URL }) => html(`theme=${url.searchParams.get("theme_id")}`),
    ...extra,
  }));

  it("suggests Word for a report, offers only the themes that fit the document, and shows a live preview", async () => {
    setup();
    renderAt("/create/doc1");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Export" }));
    const dialog = await screen.findByRole("dialog", { name: "Export" });
    const format = await within(dialog).findByRole("radiogroup", { name: "Format" });
    expect(await within(format).findByRole("radio", { name: /Word \(\.docx\)/ })).toHaveAttribute("aria-checked", "true"); // not simply the first in the list
    expect(within(format).getByRole("radio", { name: /Word.*Suggested/ })).toBeInTheDocument();
    expect(within(format).getByRole("radio", { name: /PDF/ })).toHaveAttribute("aria-checked", "false");
    expect(within(format).getByRole("radio", { name: /Markdown/ })).toBeInTheDocument();
    const themes = within(dialog).getByRole("radiogroup", { name: "Theme" });
    expect(within(themes).getByRole("radio", { name: "Academic" })).toHaveAttribute("aria-checked", "true"); // the document's own theme
    expect(within(themes).getByRole("radio", { name: "Dark slides" })).toBeInTheDocument();
    expect(within(themes).queryByRole("radio", { name: "Résumé" })).not.toBeInTheDocument(); // a cv theme does not fit a report
    expect(within(dialog).getByRole("combobox", { name: /^Citation style/ })).toBeInTheDocument();
    expect(within(dialog).getByText(/Preview shown as a web page/)).toBeInTheDocument();
    await waitFor(() => expect(within(dialog).getByTitle("Preview")).toHaveAttribute("srcdoc", expect.stringContaining("theme=academic")));
    expect(within(dialog).getByTitle("Preview")).toHaveAttribute("sandbox", ""); // exported content can never run scripts
  });

  it("suggests PowerPoint for a slide deck and has no citation style", async () => {
    const SLIDE_FORMATS = [{ key: "html", label: "Web page", ext: ".html" }, { key: "pdf", label: "PDF", ext: ".pdf" }, { key: "pptx", label: "PowerPoint", ext: ".pptx" }];
    const deck = document({ kind: "slides", themeId: "dark-slides", version: 3, sections: [sec("p1", "Photosynthesis", { layout: "title", status: "done", blocks: [para("a", "Intro")] })] as never });
    mockApi(base(deck, { "GET /api/v1/themes": THEMES, "GET /api/v1/export/formats": SLIDE_FORMATS, "GET /api/v1/documents/doc1/preview": html("deck") }));
    renderAt("/create/doc1");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Export" }));
    const dialog = await screen.findByRole("dialog", { name: "Export" });
    expect(await within(dialog).findByRole("radio", { name: /PowerPoint/ })).toHaveAttribute("aria-checked", "true"); // HTML is listed first, but a deck is not a web page
    expect(within(dialog).queryByRole("combobox", { name: /^Citation style/ })).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole("radio", { name: /Web page/ }));
    expect(within(dialog).getByRole("radio", { name: /Web page/ })).toHaveAttribute("aria-checked", "true");
    expect(within(dialog).queryByText(/Preview shown as a web page/)).not.toBeInTheDocument(); // the preview is the file itself
  });

  it("re-renders the preview when the theme changes, without saving or generating anything", async () => {
    const mock = setup();
    renderAt("/create/doc1");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Export" }));
    const dialog = await screen.findByRole("dialog", { name: "Export" });
    await user.click(await within(dialog).findByRole("radio", { name: "Dark slides" }));
    await waitFor(() => expect(within(dialog).getByTitle("Preview")).toHaveAttribute("srcdoc", expect.stringContaining("theme=dark-slides")));
    expect(previews(mock).length).toBe(2);
    expect(opsCalls(mock).length).toBe(0);
    expect(mock.calls.some((c) => c.path.endsWith("/generate") || c.path.endsWith("/outline") || c.path.includes("/chats"))).toBe(false);
  });

  it("exports with the chosen format, theme and citation style, shows warnings, and downloads in a browser", async () => {
    const mock = setup({
      "POST /api/v1/documents/doc1/export": { jobId: "ex1" },
      "GET /api/v1/jobs/ex1/events": sseResponse([["progress", { progress: 0.5, message: "Creating PDF" }], ["done", { result: { file: "My-report-v3-dark-slides.pdf", filename: "My-report.pdf", bytes: 1234, format: "pdf", warnings: ["Arabic text in this PDF may not copy correctly."] } }]]),
      "GET /api/v1/exports/My-report-v3-dark-slides.pdf": new Response("%PDF-1.7", { status: 200, headers: { "content-type": "application/pdf" } }),
    });
    const created = vi.fn(() => "blob:x");
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: created, revokeObjectURL: vi.fn() }));
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    renderAt("/create/doc1");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Export" }));
    const dialog = await screen.findByRole("dialog", { name: "Export" });
    await user.click(await within(dialog).findByRole("radio", { name: /PDF/ }));
    await user.click(within(dialog).getByRole("radio", { name: "Dark slides" }));
    await pickOption(user, within(dialog).getByRole("combobox", { name: /^Citation style/ }), "ieee");
    await user.click(within(dialog).getByRole("button", { name: "Create file" }));
    expect(await within(dialog).findByText("My-report.pdf is ready.")).toBeInTheDocument();
    expect(within(dialog).getByText(/Arabic text in this PDF/)).toBeInTheDocument();
    expect(mock.calls.find((c) => c.method === "POST" && c.path === "/api/v1/documents/doc1/export")?.body).toMatchObject({ format: "pdf", theme_id: "dark-slides", citation_style: "ieee", branch: "main" });
    await user.click(within(dialog).getByRole("button", { name: "Save a copy…" }));
    await waitFor(() => expect(created).toHaveBeenCalledTimes(1));
    expect(click).toHaveBeenCalledTimes(1);
    expect(await within(dialog).findByText("Saved: My-report.pdf")).toBeInTheDocument();
    click.mockRestore();
  });

  it("shows a readable error when the export fails, and can be closed", async () => {
    setup({
      "POST /api/v1/documents/doc1/export": { jobId: "bad" },
      "GET /api/v1/jobs/bad/events": sseResponse([["error", { error: "Typst could not build the PDF." }]]),
    });
    renderAt("/create/doc1");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Export" }));
    const dialog = await screen.findByRole("dialog", { name: "Export" });
    await user.click(await within(dialog).findByRole("button", { name: "Create file" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("Export failed: Typst could not build the PDF.");
    const closers = within(dialog).getAllByRole("button", { name: "Close" }); // the corner X and the footer button
    expect(closers).toHaveLength(2);
    await user.click(closers[1]!);
    expect(screen.queryByRole("dialog", { name: "Export" })).not.toBeInTheDocument();
  });

  it("is not offered until the document has been written", async () => {
    mockApi(base(document()));
    renderAt("/create/doc1");
    expect(await screen.findByRole("button", { name: "Export" })).toBeDisabled();
  });
});

function document_(): globalThis.Document { return globalThis.document; }
