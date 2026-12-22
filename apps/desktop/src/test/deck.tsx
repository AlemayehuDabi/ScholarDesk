import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Editor } from "@tiptap/core";
import { act, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { AppRoutes } from "@/app/App";
import type { Block, Document, Section } from "@/lib/document";
import { drawSlides } from "./drawSlides";
import { mockApi, type Mock } from "./mockApi";

/** A small deck open in the slide editor, with a stand-in for the server that applies what is saved. */
function Where() { const l = useLocation(); return <div data-testid="where">{l.pathname + l.search}</div>; }
export function renderAt(path: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><AppRoutes /><Where /></MemoryRouter>
    </QueryClientProvider>,
  );
}
const colors = { bg: "#fff", text: "#111", accent: "#c4451a", heading: "#111", chart: ["#c4451a"] }, fonts = { body: "Noto Sans", heading: "Noto Sans" };
const theme = (id: string, name: string, kind: string, bg = "#fff", text = "#222") => ({ id, name, description: "", bestFor: "", kinds: [kind], colors, fonts, slides: { bg, text, title: text, accent: "#c4451a", titleBlock: false } });
export const THEMES = [theme("bold-pitch", "Bold pitch", "slides"), theme("dark-slides", "Dark slides", "slides", "#0f172a", "#e2e8f0"), theme("academic", "Academic", "report")];

export const para = (id: string, text: string): Block => ({ id, type: "paragraph", text });
export const sec = (id: string, title: string, over: Partial<Section> = {}): Section => ({ id, title, level: 1, layout: null, blocks: [], notes: null, status: "outline", intent: `About ${title}`, ...over });
export const slide = (text: string, over: Partial<Section> = {}) => sec("p1", "Photosynthesis", { layout: "title_bullets", status: "done", blocks: [para("a", text)], ...over });
export const deck = (sections: Section[] = [
  sec("p1", "Photosynthesis", { layout: "title", status: "done", blocks: [para("a", "An introduction")], notes: "Welcome everyone." }),
  sec("p2", "The Calvin cycle", { layout: "title_bullets", status: "done", blocks: [{ id: "b", type: "bullets", ordered: false, items: ["Fixes carbon", "Needs ATP"] }], notes: "Explain the cycle." }),
], version = 3, over: Partial<Document> = {}): Document => ({
  id: "doc1", kind: "slides", title: "Plants", subtitle: null, authors: null, language: "en", themeId: "bold-pitch", settings: { tone: "neutral" }, sections, bibliography: [], version, updatedAt: "2026-12-09T10:00:00Z", ...over,
});

export const OPS = "POST /api/v1/documents/doc1/ops";
export const SAVE = { timeout: 4000 };
export type Ops = { ops: { op: string; [k: string]: unknown }[]; base_version: number; coalesce: boolean };
export const saves = (m: Mock) => m.calls.filter((c) => `${c.method} ${c.path}` === OPS).map((c) => c.body as Ops);
export const posts = (m: Mock, end: string) => m.calls.filter((c) => c.method === "POST" && c.path.endsWith(end));
/** What the server does with a save: the operations applied, and the next version. */
export function saved(doc: Document, { ops, base_version }: Ops): Document {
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
export const open = (doc: Document = deck(), extra: Record<string, unknown> = {}) => {
  let now = doc;
  const m = mockApi({
    "GET /api/v1/documents/doc1": doc, "GET /api/v1/documents": [], "GET /api/v1/templates": [], "GET /api/v1/themes": THEMES, "GET /api/v1/refine/actions": [], "GET /api/v1/documents/doc1/branches": [],
    "GET /api/v1/documents/doc1/versions": [], "POST /api/v1/documents/doc1/slides": drawSlides, [OPS]: ({ body }: { body: unknown }) => (now = saved(now, body as Ops)), ...extra,
  });
  return Object.assign(m, { view: renderAt("/create/doc1") });
};
export const thumb = (name: string | RegExp) => screen.findByRole("button", { name });
export const live = () => document.querySelector<HTMLElement & { editor?: Editor }>(".sd-live .ProseMirror")!;
export const type = (text: string) => act(async () => { live().editor!.chain().focus("end").insertContent(text).run(); });
