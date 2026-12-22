import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Editor } from "@tiptap/core";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppRoutes } from "@/app/App";
import type { Block, Document, Section } from "@/lib/document";
import { initI18n } from "@/lib/i18n";
import { useUi } from "@/stores/ui";
import { drawSlides, slideText } from "@/test/drawSlides";
import { mockApi, sseResponse, type Mock } from "@/test/mockApi";

function Where() { const l = useLocation(); return <div data-testid="where">{l.pathname + l.search}</div>; }
function renderAt(path: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><AppRoutes /><Where /></MemoryRouter>
    </QueryClientProvider>,
  );
}
const colors = { bg: "#fff", text: "#111", accent: "#c4451a", heading: "#111", chart: ["#c4451a"] }, fonts = { body: "Noto Sans", heading: "Noto Sans" };
const theme = (id: string, name: string, kind: string, bg = "#fff", text = "#222") => ({ id, name, description: "", bestFor: "", kinds: [kind], colors, fonts, slides: { bg, text, title: text, accent: "#c4451a", titleBlock: false } });
const THEMES = [theme("bold-pitch", "Bold pitch", "slides"), theme("dark-slides", "Dark slides", "slides", "#0f172a", "#e2e8f0"), theme("academic", "Academic", "report")];

const para = (id: string, text: string): Block => ({ id, type: "paragraph", text });
const sec = (id: string, title: string, over: Partial<Section> = {}): Section => ({ id, title, level: 1, layout: null, blocks: [], notes: null, status: "outline", intent: `About ${title}`, ...over });
const slide = (text: string, over: Partial<Section> = {}) => sec("p1", "Photosynthesis", { layout: "title_bullets", status: "done", blocks: [para("a", text)], ...over });
const deck = (sections: Section[] = [
  sec("p1", "Photosynthesis", { layout: "title", status: "done", blocks: [para("a", "An introduction")], notes: "Welcome everyone." }),
  sec("p2", "The Calvin cycle", { layout: "title_bullets", status: "done", blocks: [{ id: "b", type: "bullets", ordered: false, items: ["Fixes carbon", "Needs ATP"] }], notes: "Explain the cycle." }),
], version = 3, over: Partial<Document> = {}): Document => ({
  id: "doc1", kind: "slides", title: "Plants", subtitle: null, authors: null, language: "en", themeId: "bold-pitch", settings: { tone: "neutral" }, sections, bibliography: [], version, updatedAt: "2026-12-09T10:00:00Z", ...over,
});

const OPS = "POST /api/v1/documents/doc1/ops";
const SAVE = { timeout: 4000 };
type Ops = { ops: { op: string; [k: string]: unknown }[]; base_version: number; coalesce: boolean };
const saves = (m: Mock) => m.calls.filter((c) => `${c.method} ${c.path}` === OPS).map((c) => c.body as Ops);
const posts = (m: Mock, end: string) => m.calls.filter((c) => c.method === "POST" && c.path.endsWith(end));
/** What the server does with a save: the operations applied, and the next version. */
function saved(doc: Document, { ops, base_version }: Ops): Document {
  let { sections } = doc, meta: Partial<Document> = {};
  for (const op of ops) {
    const at = sections.findIndex((s) => s.id === op.sectionId), blocks = (f: (b: Block[]) => Block[]) => { sections = sections.map((s) => (s.id === op.sectionId ? { ...s, blocks: f(s.blocks) } : s)); };
    if (op.op === "set_meta") meta = { ...meta, ...(op.patch as Partial<Document>) };
    else if (op.op === "insert_section") sections = sections.toSpliced(sections.findIndex((s) => s.id === op.afterSectionId) + 1, 0, op.section as Section);
    else if (op.op === "replace_section") sections = sections.map((s) => (s.id === (op.section as Section).id ? op.section as Section : s));
    else if (op.op === "delete_section") sections = sections.toSpliced(at, 1);
    else if (op.op === "move_section") sections = sections.toSpliced(at, 1).toSpliced(op.toIndex as number, 0, sections[at]!);
    else if (op.op === "replace_block") blocks((b) => b.map((x) => (x.id === (op.block as Block).id ? op.block as Block : x)));
    else if (op.op === "insert_block") blocks((b) => b.toSpliced(b.findIndex((x) => x.id === op.afterBlockId) + 1, 0, op.block as Block));
    else if (op.op === "delete_block") blocks((b) => b.filter((x) => x.id !== op.blockId));
    else throw new Error(`unknown operation ${op.op}`);
  }
  return { ...doc, ...meta, sections, version: base_version + 1 };
}
const open = (doc: Document = deck(), extra: Record<string, unknown> = {}) => {
  let now = doc;
  const m = mockApi({
    "GET /api/v1/documents/doc1": doc, "GET /api/v1/documents": [], "GET /api/v1/templates": [], "GET /api/v1/themes": THEMES, "GET /api/v1/refine/actions": [], "GET /api/v1/documents/doc1/branches": [],
    "GET /api/v1/documents/doc1/versions": [], "POST /api/v1/documents/doc1/slides": drawSlides, [OPS]: ({ body }: { body: unknown }) => (now = saved(now, body as Ops)), ...extra,
  });
  return Object.assign(m, { view: renderAt("/create/doc1") });
};
const thumb = (name: string | RegExp) => screen.findByRole("button", { name });
const live = () => document.querySelector<HTMLElement & { editor?: Editor }>(".sd-live .ProseMirror")!;
const type = (text: string) => act(async () => { live().editor!.chain().focus("end").insertContent(text).run(); });

beforeEach(async () => {
  vi.unstubAllGlobals();
  window.innerWidth = 1280; // jsdom's 1024 folds the slide list while a panel is open
  useUi.setState({ slidePanel: null, notesOpen: false, wide: false, menuOpen: false });
  await initI18n("en");
});

describe("the slide editor", () => {
  it("shows the slides, the open one as it will be exported, and its notes when they are opened", async () => {
    open();
    const user = userEvent.setup();
    expect(await thumb("Slide 1: Photosynthesis")).toHaveAttribute("aria-current", "true");
    await waitFor(() => expect(slideText()).toBe("Photosynthesis | An introduction"));
    expect(screen.queryByLabelText("Speaker notes")).not.toBeInTheDocument();
    expect(screen.getByText("Welcome everyone.")).toBeInTheDocument(); // their first words, while they are folded
    await user.click(screen.getByRole("button", { name: "Notes" }));
    expect(screen.getByLabelText("Speaker notes")).toHaveValue("Welcome everyone.");
    await user.click(screen.getByRole("button", { name: "Slide 2: The Calvin cycle" }));
    expect(screen.getByLabelText("Speaker notes")).toHaveValue("Explain the cycle.");
    await waitFor(() => expect(slideText()).toBe("The Calvin cycle | Fixes carbon | Needs ATP"));
    expect(screen.getByText("Slide 2 of 2")).toBeInTheDocument();
  });

  it("opens one side panel at a time, and the slide list also reads as an outline", async () => {
    open();
    const user = userEvent.setup();
    await thumb("Slide 1: Photosynthesis");
    expect(screen.queryByRole("complementary", { name: /./ })).not.toBeInTheDocument(); // closed until it is asked for
    await user.click(screen.getByRole("button", { name: "Assistant" }));
    expect(screen.getByRole("heading", { name: "What should change?" })).toBeInTheDocument(); // a written deck is refined in the Assistant's chat
    expect(screen.getByLabelText("Ask for a change to this slide")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Design" }));
    expect(screen.getByRole("complementary", { name: "Design" })).toBeInTheDocument();
    expect(within(screen.getByRole("radiogroup", { name: "Layout" })).getByRole("radio", { name: "Title" })).toBeChecked();
    await user.click(screen.getByRole("button", { name: "History" }));
    expect(within(screen.getByRole("complementary", { name: "History" })).getByRole("button", { name: "Compare" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Close panel" }));
    expect(screen.queryByRole("complementary", { name: /./ })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "More" }));
    expect(await screen.findByRole("menuitem", { name: "Insert from data" })).toBeInTheDocument();
    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("radio", { name: "Outline" }));
    await user.click(screen.getByRole("textbox", { name: "Slide 2" }));
    expect(screen.getByRole("textbox", { name: "Slide 2" })).toHaveValue("The Calvin cycle");
    expect(screen.getByText("Slide 2 of 2")).toBeInTheDocument();
  });

  it("changes the layout as one step that one undo takes back", async () => {
    const mock = open();
    const user = userEvent.setup();
    await thumb("Slide 1: Photosynthesis");
    await user.click(screen.getByRole("button", { name: "Design" }));
    await user.click(screen.getByRole("radio", { name: "Quote" }));
    await waitFor(() => expect(saves(mock)).toHaveLength(1));
    expect(saves(mock)[0]).toMatchObject({ coalesce: false, ops: [{ op: "replace_section", section: { id: "p1", layout: "quote" } }] });
  });

  it("adds a slide after the open one, ready to be typed in", async () => {
    const mock = open();
    const user = userEvent.setup();
    await thumb("Slide 1: Photosynthesis");
    await user.click(screen.getByRole("button", { name: "New slide" }));
    await waitFor(() => expect(saves(mock)).toHaveLength(1));
    expect(saves(mock)[0]).toMatchObject({ coalesce: false, ops: [{ op: "insert_section", afterSectionId: "p1" }] });
    expect(screen.getByText("Slide 2 of 3")).toBeInTheDocument();
    await waitFor(() => expect(live()).toHaveFocus());
    await type("Leaves");
    expect(await thumb(/^Slide 2: Leaves/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Slide 3: The Calvin cycle" })).toBeInTheDocument();
  });

  it("copies, moves and deletes slides from the keyboard, and a deleted slide can be put back", async () => {
    const mock = open();
    const user = userEvent.setup();
    (await thumb("Slide 1: Photosynthesis")).focus();
    await user.keyboard("{Control>}d{/Control}");
    expect(await thumb("Slide 2: Photosynthesis")).toHaveAttribute("aria-current", "true");
    expect(screen.getByText("Slide 2 of 3")).toBeInTheDocument();
    await waitFor(() => expect(saves(mock)).toHaveLength(1));
    expect(saves(mock)[0]!.ops[0]!.op).toBe("insert_section");
    await user.keyboard("{Alt>}{ArrowDown}{/Alt}");
    expect(await thumb("Slide 3: Photosynthesis")).toHaveFocus();
    await waitFor(() => expect(saves(mock).at(-1)).toMatchObject({ coalesce: false, ops: [{ op: "move_section" }] }));
    await user.keyboard("{Delete}");
    expect(screen.getByText("Slide 2 of 2")).toBeInTheDocument();
    await user.click(within(screen.getByText("Slide deleted").closest("[role=status]")!).getByRole("button", { name: "Undo" }));
    expect(await thumb("Slide 3: Photosynthesis")).toHaveAttribute("aria-current", "true");
  });

  it("changes the theme of the whole deck (only themes that fit slides), and never calls the AI for it", async () => {
    const mock = open(deck(), { [OPS]: { ...deck(), themeId: "dark-slides", version: 4 } });
    const user = userEvent.setup();
    await thumb("Slide 1: Photosynthesis");
    await user.click(screen.getByRole("button", { name: "Design" }));
    const gallery = screen.getByRole("radiogroup", { name: "Theme" });
    expect(await within(gallery).findByRole("radio", { name: "Bold pitch" })).toHaveAttribute("aria-checked", "true");
    expect(within(gallery).queryByRole("radio", { name: "Academic" })).not.toBeInTheDocument();
    await user.click(within(gallery).getByRole("radio", { name: "Dark slides" }));
    await waitFor(() => expect(saves(mock)).toHaveLength(1));
    expect(saves(mock)[0]).toMatchObject({ ops: [{ op: "set_meta", patch: { themeId: "dark-slides" } }] });
    await waitFor(() => expect(within(gallery).getByRole("radio", { name: "Dark slides" })).toHaveAttribute("aria-checked", "true"));
    expect([...posts(mock, "/generate"), ...posts(mock, "/outline")]).toHaveLength(0);
  });

  it("keeps the app's menu behind the lamp, on this screen and on the setup screen", async () => {
    open().view.unmount();
    for (const path of ["/create/doc1", "/create/new/presentation"]) {
      const view = renderAt(path), user = userEvent.setup();
      const lamp = await screen.findByRole("button", { name: "Menu" });
      expect(screen.queryByRole("navigation", { name: "Main" })).not.toBeInTheDocument();
      await user.click(lamp);
      const menu = await screen.findByRole("dialog", { name: "Menu" });
      expect(within(menu).getByRole("link", { name: "Library" })).toBeInTheDocument();
      await user.keyboard("{Escape}");
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
      expect(screen.getByRole("button", { name: "Menu" })).toHaveFocus();
      view.unmount();
    }
    renderAt("/create");
    expect(await screen.findByRole("navigation", { name: "Main" })).toBeInTheDocument(); // everywhere else it is back
  });

  it("gives the slide its room in a small window: an open panel takes the place of the list", async () => {
    window.innerWidth = 900;
    open();
    const user = userEvent.setup();
    await thumb("Slide 1: Photosynthesis");
    await user.click(screen.getByRole("button", { name: "Design" }));
    expect(screen.queryByRole("navigation", { name: "Slides" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Next slide" }));
    expect(screen.getByText("Slide 2 of 2")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Close panel" }));
    expect(screen.getByRole("navigation", { name: "Slides" })).toBeInTheDocument();
  });
});

describe("planning and writing", () => {
  const planned = (sections = [sec("p1", "Photosynthesis", { layout: "title" }), sec("p2", "Cycle")]) => deck(sections, 1);
  const writeButton = () => screen.findByRole("button", { name: "Write the slides" });

  it("plans first: a planned deck opens on its outline, then writes the slides", async () => {
    useUi.setState({ slidePanel: "assistant" });
    const mock = open(planned(), { "POST /api/v1/documents/doc1/generate": { jobId: "g9" }, "GET /api/v1/jobs/g9/events": sseResponse([["done", { result: { written: 2, failed: [], version: 2 } }]]) });
    const user = userEvent.setup();
    expect(await screen.findByRole("heading", { name: "Your outline has 2 slides" })).toBeInTheDocument();
    expect(screen.getAllByLabelText("Section title")[0]).toHaveValue("Photosynthesis");
    expect(screen.getAllByRole("button", { name: "Write the slides" })).toHaveLength(1); // offered once, next to the outline
    await user.click(screen.getByRole("button", { name: /^Slide 2: Cycle/ })); // a slide can be looked at first
    await user.click(within(screen.getByRole("region", { name: "Canvas" })).getByRole("button", { name: "Review the outline" }));
    expect(screen.getAllByLabelText("Section title")).toHaveLength(2);
    await user.click(screen.getByRole("button", { name: /^Slide 2: Cycle/ }));
    await user.click(within(screen.getByRole("complementary", { name: "Assistant" })).getByRole("button", { name: "Write the slides" }));
    await waitFor(() => expect(posts(mock, "/generate")).toHaveLength(1));
    expect(await screen.findByText(/Done in \d+s/)).toBeInTheDocument(); // finished steps fold into one quiet line
    expect(screen.getByText(/Your 2 slides are ready/)).toBeInTheDocument();
  });

  it("plans a request from the setup screen inside the conversation, then offers to write the slides", async () => {
    const mock = open(deck([], 1), { "GET /api/v1/jobs/o1/events": sseResponse([["progress", { progress: 0.3, message: "Planning the structure" }], ["done", { result: { version: 2 } }]]) });
    mock.view.unmount();
    mock.calls.length = 0;
    mock.routes["POST /api/v1/documents/doc1/outline"] = () => { mock.routes["GET /api/v1/documents/doc1"] = planned(); return { jobId: "o1" }; };
    renderAt("/create/doc1?request=Photosynthesis%20for%20year%2010");
    expect(await screen.findByText("Photosynthesis for year 10")).toBeInTheDocument();
    expect(await screen.findByText("The outline has 2 slides. Check it, or write the slides now.")).toBeInTheDocument();
    expect(posts(mock, "/outline")).toHaveLength(1);
    expect(await writeButton()).toBeEnabled();
  });

  it("fills the open slide as soon as the AI has written it, says which slide is next, and Stop stays in reach", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => { release = r; });
    const events = [{ op: "replace_section", section: slide("Plants store light as sugar", { intent: "About it" }), version: 4 }, { op: "section_status", sectionId: "p2", status: "generating" }];
    const mock = open(planned([slide("", { status: "outline", blocks: [] }), sec("p2", "Cycle")]), {
      "POST /api/v1/documents/doc1/generate": { jobId: "w1" }, "POST /api/v1/jobs/w1/cancel": { ok: true },
      "GET /api/v1/jobs/w1/events": () => new Response(new ReadableStream({ async start(c) { for (const e of events) c.enqueue(new TextEncoder().encode(`event: op\ndata: ${JSON.stringify(e)}\n\n`)); await gate; c.close(); } }), { status: 200, headers: { "content-type": "text/event-stream" } }),
    });
    const user = userEvent.setup();
    await user.click(await writeButton());
    expect(await screen.findByText(/Slide 2 of 2/)).toBeInTheDocument(); // the canvas follows the writing
    await user.click(await thumb("Slide 1: Photosynthesis"));
    await waitFor(() => expect(slideText()).toBe("Photosynthesis | Plants store light as sugar"));
    expect(screen.getByRole("progressbar")).toBeInTheDocument();
    await user.click(within(screen.getByRole("region", { name: "Canvas" })).getByRole("button", { name: "Stop" }));
    await waitFor(() => expect(posts(mock, "/jobs/w1/cancel")).toHaveLength(1));
    release();
    await waitFor(() => expect(screen.queryByRole("progressbar")).not.toBeInTheDocument());
  });

  it("offers Undo after a stop only when something had been written", async () => {
    useUi.setState({ slidePanel: "assistant" });
    for (const version of [1, 2]) {
      const mock = open(planned(), { "GET /api/v1/jobs/w3/events": sseResponse([["error", { error: "cancelled", cancelled: true }]]) });
      mock.routes["POST /api/v1/documents/doc1/generate"] = () => { mock.routes["GET /api/v1/documents/doc1"] = version === 1 ? planned() : deck([slide("Done"), sec("p2", "Cycle")], 2); return { jobId: "w3" }; };
      const user = userEvent.setup();
      await user.click(await thumb(/^Slide 1:/));
      const assistant = within(screen.getByRole("complementary", { name: "Assistant" }));
      await user.click(assistant.getByRole("button", { name: "Write the slides" }));
      await assistant.findByText(/^Stopped/);
      expect(assistant.queryAllByRole("button", { name: "Undo" })).toHaveLength(version - 1);
      mock.view.unmount();
    }
  });

  it("offers the AI only the slides that are still unwritten when some were written by hand", async () => {
    const mock = open(deck([slide("Mine"), sec("p2", "Cycle"), sec("p3", "", { intent: "" })]), {
      "POST /api/v1/documents/doc1/generate": { jobId: "w2" }, "GET /api/v1/jobs/w2/events": sseResponse([["done", { result: { written: 1, failed: [], version: 4 } }]]),
    });
    await userEvent.setup().click(await screen.findByRole("button", { name: "Write the rest" }));
    await waitFor(() => expect(posts(mock, "/generate")[0]?.body).toMatchObject({ section_ids: ["p2"] }));
  });
});

describe("the slide canvas always shows the real slide", () => {
  const part = (name: string | RegExp) => screen.findByRole("button", { name });

  it("edits text where it stands: a click opens it, Escape gives the keyboard back to it", async () => {
    const mock = open(deck([slide("Plants **need** light")]));
    const user = userEvent.setup();
    await user.click(await part(/^Text: Plants/));
    await type(" and water");
    expect(slideText()).toBe("Photosynthesis | Plants need light and water");
    await waitFor(() => expect(saves(mock)).toHaveLength(1), SAVE);
    expect(saves(mock)[0]).toMatchObject({ coalesce: true, ops: [{ op: "replace_block", block: { text: "Plants **need** light and water" } }] });
    live().focus();
    await user.keyboard("{Escape}");
    expect(live()).toBeNull();
    await waitFor(() => expect(screen.getByRole("button", { name: /^Text: Plants/ })).toHaveFocus());
  });

  it("shows the older text after Undo, and typing then does not bring the undone text back", async () => {
    const mock = open(deck([slide("New wording")]), {
      "POST /api/v1/documents/doc1/undo": { changed: true, document: deck([slide("Old wording")], 4) }, [OPS]: deck([slide("Old wording!")], 5),
    });
    const user = userEvent.setup();
    await waitFor(() => expect(slideText()).toContain("New wording"));
    await user.click(screen.getByRole("button", { name: "Undo" }));
    await user.click(await part("Text: Old wording"));
    await type("!");
    await waitFor(() => expect(saves(mock)).toHaveLength(1), SAVE);
    expect(saves(mock)[0]).toMatchObject({ base_version: 4, ops: [{ op: "replace_block", block: { text: "Old wording!" } }] });
  });

  it("never brings one slide's text into another with the editor's own undo", async () => {
    open(deck([slide("First slide text"), sec("p2", "Cycle", { status: "done", blocks: [para("b", "Second slide text")] })]));
    const user = userEvent.setup();
    await user.click(await part("Text: First slide text"));
    await type("!");
    await user.click(await thumb("Slide 2: Cycle"));
    await user.click(await part("Text: Second slide text"));
    await act(async () => { live().editor!.commands.undo(); });
    expect(slideText()).toBe("Cycle | Second slide text");
  });

  it("shows an accepted AI change on the slide, not only in the thumbnail", async () => {
    const change = { blockId: "a", before: para("a", "A long introduction"), after: [para("a", "Short intro")], inline: [{ op: "delete", text: "A long introduction" }, { op: "insert", text: "Short intro" }], droppedCitations: [] };
    open(deck([slide("A long introduction")]), {
      "POST /api/v1/documents/doc1/refine": { jobId: "r1" },
      "GET /api/v1/jobs/r1/events": () => sseResponse([["done", { result: { baseVersion: 3, selection: { sectionId: "p1", blockIds: ["a"], snippet: null }, instruction: "Shorter", changes: [change], skipped: [] } }]]),
      "POST /api/v1/documents/doc1/refine/apply": deck([slide("Short intro")], 4),
    });
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Assistant" }));
    await user.type(await screen.findByLabelText("Ask for a change to this slide"), "Shorter{Enter}");
    await user.click(await screen.findByRole("button", { name: /^Accept/ }));
    await waitFor(() => expect(slideText()).toBe("Photosynthesis | Short intro"));
  });

  it("rewrites only the text being edited, from the bar above the slide, and shows the answer in the assistant", async () => {
    const mock = open(deck([slide("First", { blocks: [para("a", "First"), { id: "c", type: "chart", caption: null, chart: { type: "bar", title: "Rain", xLabel: null, yLabel: null, categories: ["May"], series: [{ name: "mm", values: [3] }] } }] })]), {
      "GET /api/v1/refine/actions": [{ key: "shorten", label: "Shorten", needs: [], types: [] }, { key: "translate", label: "Translate", needs: ["language"], types: [] }],
      "POST /api/v1/documents/doc1/refine": { jobId: "r2" }, "GET /api/v1/jobs/r2/events": sseResponse([["error", { error: "No model is running." }]]),
    });
    const user = userEvent.setup();
    await user.click(await part("Text: First"));
    await user.click(await screen.findByRole("button", { name: "Rewrite" }));
    await user.click(await screen.findByRole("menuitem", { name: "Shorten" }));
    await waitFor(() => expect(posts(mock, "/refine")).toHaveLength(1));
    expect(posts(mock, "/refine")[0]!.body).toMatchObject({ action: "shorten", selection: { sectionId: "p1", blockIds: ["a"] } });
    expect(await within(screen.getByRole("complementary", { name: "Assistant" })).findByText(/No model is running/)).toBeInTheDocument();
    expect(slideText()).toContain("First"); // a failed rewrite leaves the slide as it was
  });

  it("can be written by hand from an empty deck: slide, notes and Export, with no AI", async () => {
    const mock = open(deck([], 1));
    const user = userEvent.setup();
    const canvas = await screen.findByRole("region", { name: "Canvas" });
    expect(screen.getByRole("button", { name: "Export" })).toBeDisabled(); // nothing to export yet
    await user.click(within(canvas).getByRole("button", { name: /^Add a slide/ }));
    await waitFor(() => expect(live()).toHaveFocus());
    await type("Rivers");
    expect(screen.getByRole("button", { name: "Export" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: /^Write/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Notes" }));
    expect(screen.getByLabelText("Speaker notes")).toBeEnabled();
    await waitFor(() => expect(saves(mock).flatMap((s) => s.ops).at(-1)).toMatchObject({ section: { title: "Rivers", status: "done" } }), SAVE);
  });

  it("changes a chart's numbers in a small spreadsheet beside it", async () => {
    const chart: Block = { id: "c", type: "chart", caption: null, chart: { type: "bar", title: "Rain", xLabel: null, yLabel: null, categories: ["May"], series: [{ name: "mm", values: [3] }] } };
    const mock = open(deck([slide("", { layout: "chart", blocks: [chart] })]));
    const user = userEvent.setup();
    await user.click(await part("Chart: Rain"));
    await user.click(screen.getByRole("button", { name: "Edit data" }));
    const cell = screen.getByRole("textbox", { name: "May, mm" });
    await user.clear(cell);
    await user.type(cell, "12,5");
    await waitFor(() => expect(saves(mock).at(-1)).toMatchObject({ ops: [{ op: "replace_block", block: { chart: { series: [{ name: "mm", values: [12.5] }] } } }] }), SAVE);
    await user.click(screen.getByRole("button", { name: "Close panel" }));
    expect(screen.queryByRole("complementary", { name: /./ })).not.toBeInTheDocument();
  });

  it("takes its text colour from the slide theme, whatever the app's own text colour is", async () => {
    const css = (f: string) => readFileSync(resolve(process.cwd(), f), "utf8");
    const app = document.createElement("style");
    app.textContent = `body, p { color: rgb(1, 2, 3); } ${css("src/editor/editor.css")} ${css("src/features/create/slides/slides.css")}`;
    document.head.prepend(app);
    open(deck([slide("Readable")], 3, { themeId: "dark-slides" }));
    await userEvent.setup().click(await part("Text: Readable"));
    const slideInk = live().closest<HTMLElement>("section")!.style.color;
    expect(slideInk).toBe("rgb(226, 232, 240)");
    expect(getComputedStyle(live().querySelector("p")!).color).toMatch(/^(inherit|rgb\(226, 232, 240\))$/); // jsdom leaves "inherit" as it is
    app.remove();
  });
});

describe("when something goes wrong", () => {
  it("keeps the text when a save fails, says so, and saves it when asked again", async () => {
    const mock = open(deck([slide("Mine")]), { [OPS]: () => new Response(JSON.stringify({ detail: "disk full" }), { status: 500, headers: { "content-type": "application/json" } }) });
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Text: Mine" }));
    await type(" too");
    expect(await screen.findByText(/could not be saved\. They are kept here until they are\. disk full/, undefined, SAVE)).toBeInTheDocument();
    expect(screen.getByText("Not saved")).toBeInTheDocument();
    mock.routes[OPS] = deck([slide("Mine too")], 4);
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Saved")).toBeInTheDocument();
    expect(saves(mock).at(-1)).toMatchObject({ ops: [{ op: "replace_block", block: { text: "Mine too" } }] });
    expect(slideText()).toBe("Photosynthesis | Mine too");
  });

  it("says when a presentation cannot be opened, and opens it when asked again", async () => {
    const mock = open(deck(), { "GET /api/v1/documents": [{ id: "doc1", project_id: null, kind: "slides", title: "Plants", head_version: 3, updated_at: "2026-12-09T10:00:00Z" }], "GET /api/v1/documents/doc1": () => new Response("{}", { status: 500, headers: { "content-type": "application/json" } }) });
    const alert = (await screen.findByRole("heading", { name: "This presentation could not be opened." })).closest<HTMLElement>("[role=alert]")!;
    mock.routes["GET /api/v1/documents/doc1"] = deck();
    await userEvent.setup().click(within(alert).getByRole("button", { name: "Try again" }));
    expect(await thumb("Slide 1: Photosynthesis")).toBeInTheDocument();
  });

  it("leaves the slide alone while a window is open over it", async () => {
    const chart: Block = { id: "c", type: "chart", caption: null, chart: { type: "bar", title: "Rain", xLabel: null, yLabel: null, categories: ["May"], series: [{ name: "mm", values: [3] }] } };
    const mock = open(deck([slide("", { layout: "chart", blocks: [chart] })]), { "POST /api/v1/documents/doc1/undo": { changed: false, document: deck() } });
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Chart: Rain" }));
    await user.click(screen.getByRole("button", { name: "Export" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.keyDown(document.body, { key: "z", ctrlKey: true });
    fireEvent.keyDown(document.body, { key: "Delete" });
    await user.click(within(dialog).getAllByRole("button", { name: "Close" })[0]!);
    expect(posts(mock, "/undo")).toHaveLength(0);
    expect(saves(mock)).toHaveLength(0);
    expect(screen.getByRole("button", { name: "Chart: Rain" })).toBeInTheDocument();
    fireEvent.keyDown(document.body, { key: "z", ctrlKey: true });
    await waitFor(() => expect(posts(mock, "/undo")).toHaveLength(1)); // and has the keys again afterwards
  });
});
