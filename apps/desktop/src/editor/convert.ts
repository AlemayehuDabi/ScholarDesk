/** Conversion between Document blocks and TipTap/ProseMirror JSON, including RichText inline markup
 *  (**bold**, *italic*, `code`, [@cite:id]). Pure functions: this is where editing correctness lives. */
import type { JSONContent } from "@tiptap/core";
import { newId, type Block, type Document, type Section } from "@/lib/document";

// -- inline RichText <-> ProseMirror inline nodes -------------------------------------------------------
const TOKEN = /(\[@cite:[A-Za-z0-9_-]+\]|\*\*\*[^*]+\*\*\*|\*\*[^*]+\*\*|\*[^*\s][^*]*\*|`[^`]+`)/g;

export function richToInline(text: string): JSONContent[] {
  if (!text) return [];
  const out: JSONContent[] = [];
  let last = 0;
  for (const m of text.matchAll(TOKEN)) {
    const tok = m[0];
    const at = m.index ?? 0;
    if (at > last) out.push({ type: "text", text: text.slice(last, at) });
    if (tok.startsWith("[@cite:")) out.push({ type: "cite", attrs: { refId: tok.slice(7, -1) } });
    else if (tok.startsWith("***")) out.push({ type: "text", text: tok.slice(3, -3), marks: [{ type: "bold" }, { type: "italic" }] });
    else if (tok.startsWith("**")) out.push({ type: "text", text: tok.slice(2, -2), marks: [{ type: "bold" }] });
    else if (tok.startsWith("`")) out.push({ type: "text", text: tok.slice(1, -1), marks: [{ type: "code" }] });
    else out.push({ type: "text", text: tok.slice(1, -1), marks: [{ type: "italic" }] });
    last = at + tok.length;
  }
  if (last < text.length) out.push({ type: "text", text: text.slice(last) });
  return out;
}

export function inlineToRich(nodes: JSONContent[] | undefined): string {
  return (nodes ?? [])
    .map((n) => {
      if (n.type === "cite") return `[@cite:${String(n.attrs?.refId ?? "")}]`;
      if (n.type === "hardBreak") return " ";
      const t = n.text ?? "";
      const marks = new Set((n.marks ?? []).map((m) => m.type));
      const sign = marks.has("code") ? "`" : marks.has("bold") && marks.has("italic") ? "***" : marks.has("bold") ? "**" : marks.has("italic") ? "*" : "";
      if (!sign || !t.trim()) return t;
      // the signs hug the words: "**two **" would not be read as bold
      const [, before = "", words = "", after = ""] = /^(\s*)([\s\S]*?)(\s*)$/.exec(t) ?? [];
      return `${before}${sign}${words}${sign}${after}`;
    })
    .join("");
}

// -- blocks <-> top-level nodes ---------------------------------------------------------------------------
const para = (text: string): JSONContent => ({ type: "paragraph", content: richToInline(text) });

export function blockToNode(b: Block): JSONContent {
  const a = { blockId: b.id };
  switch (b.type) {
    case "paragraph": return { type: "paragraph", attrs: a, content: richToInline(b.text) };
    case "heading": return { type: "heading", attrs: { ...a, level: b.level }, content: richToInline(b.text) };
    case "bullets":
      return { type: b.ordered ? "orderedList" : "bulletList", attrs: a, content: (b.items.length ? b.items : [""]).map((i) => ({ type: "listItem", content: [para(i)] })) };
    case "quote": return { type: "blockquote", attrs: { ...a, source: b.source ?? null }, content: [para(b.text)] };
    case "callout": return { type: "callout", attrs: { ...a, variant: b.variant }, content: richToInline(b.text) };
    case "table": return { type: "tableBlock", attrs: { ...a, caption: b.caption ?? null, header: b.header, rows: b.rows } };
    case "chart": return { type: "chartBlock", attrs: { ...a, caption: b.caption ?? null, chart: b.chart } };
    case "diagram": return { type: "diagramBlock", attrs: { ...a, caption: b.caption ?? null, mermaid: b.mermaid } };
    case "image": return { type: "imageBlock", attrs: { ...a, assetId: b.assetId, caption: b.caption ?? null, alt: b.alt } };
    case "equation": return { type: "equationBlock", attrs: { ...a, latex: b.latex } };
    case "page_break": return { type: "pageBreak", attrs: a };
  }
}

export function nodeToBlock(n: JSONContent, id: string): Block | null {
  const at = n.attrs ?? {};
  switch (n.type) {
    case "paragraph": return { id, type: "paragraph", text: inlineToRich(n.content) };
    case "heading": return { id, type: "heading", level: ([1, 2, 3].includes(Number(at.level)) ? Number(at.level) : 2) as 1 | 2 | 3, text: inlineToRich(n.content) };
    case "bulletList":
    case "orderedList":
      return { id, type: "bullets", ordered: n.type === "orderedList", items: (n.content ?? []).map((li) => (li.content ?? []).map((p) => inlineToRich(p.content)).join(" ")).filter((t) => t.length > 0) };
    case "blockquote": return { id, type: "quote", text: (n.content ?? []).map((p) => inlineToRich(p.content)).join("\n"), source: (at.source as string | null) ?? null };
    case "callout": return { id, type: "callout", variant: (["info", "warning", "tip"].includes(String(at.variant)) ? at.variant : "info") as "info", text: inlineToRich(n.content) };
    case "tableBlock": return { id, type: "table", caption: (at.caption as string | null) ?? null, header: (at.header as string[]) ?? [], rows: (at.rows as string[][]) ?? [] };
    case "chartBlock": return { id, type: "chart", caption: (at.caption as string | null) ?? null, chart: at.chart as never };
    case "diagramBlock": return { id, type: "diagram", caption: (at.caption as string | null) ?? null, mermaid: String(at.mermaid ?? "") };
    case "imageBlock": return { id, type: "image", assetId: String(at.assetId ?? ""), caption: (at.caption as string | null) ?? null, alt: String(at.alt ?? "") };
    case "equationBlock": return { id, type: "equation", latex: String(at.latex ?? "") };
    case "pageBreak": return { id, type: "page_break" };
    default: return null;
  }
}

/** Top-level nodes to blocks. Splitting a paragraph in the editor copies its blockId, so repeated ids are
 *  replaced with fresh ones: every block keeps a unique, stable identity. */
export function nodesToBlocks(nodes: JSONContent[], taken: Set<string> = new Set()): Block[] {
  const out: Block[] = [];
  for (const n of nodes) {
    let id = String(n.attrs?.blockId ?? "");
    if (!id || taken.has(id)) id = newId();
    const b = nodeToBlock(n, id);
    if (!b) continue;
    taken.add(id);
    out.push(b);
  }
  return out;
}

// -- whole documents (document editor: sections are `sectionTitle` nodes followed by their blocks) -----------
const line = (): JSONContent => ({ type: "paragraph", attrs: { blockId: newId() } });
const isEmpty = (b: Block | undefined): boolean => b?.type === "paragraph" && !b.text;

/** Every document starts with a section title. A section that is not written yet gets an empty line to write on. */
export function docToContent(doc: Document): JSONContent {
  const content = doc.sections.flatMap((s): JSONContent[] => [
    { type: "sectionTitle", attrs: { sectionId: s.id, level: s.level }, content: richToInline(s.title) },
    ...(s.blocks.length || s.status === "done" ? s.blocks.map(blockToNode) : [line()]),
  ]);
  return { type: "doc", content: content.length ? content : [{ type: "sectionTitle", attrs: { sectionId: newId(), level: 1 } }, line()] };
}

export function contentToSections(content: JSONContent, prev: Document): Section[] {
  const prevById = new Map(prev.sections.map((s) => [s.id, s]));
  const sections: Section[] = [];
  const takenSections = new Set<string>();
  const takenBlocks = new Set<string>(), known = new Set(prev.sections.flatMap((s) => s.blocks.map((b) => b.id)));
  let current: Section | null = null;
  for (const n of content.content ?? []) {
    if (n.type === "sectionTitle") {
      let sid = String(n.attrs?.sectionId ?? "");
      if (!sid || takenSections.has(sid)) sid = newId(); // a split title would otherwise duplicate the id
      takenSections.add(sid);
      const old = prevById.get(sid);
      current = {
        id: sid, title: inlineToRich(n.content), level: ([1, 2, 3].includes(Number(n.attrs?.level)) ? Number(n.attrs?.level) : 1) as 1 | 2 | 3,
        layout: old?.layout ?? null, notes: old?.notes ?? null, intent: old?.intent ?? "", status: old?.status ?? "done", blocks: [],
      };
      sections.push(current);
    } else {
      if (!current) {
        current = { id: newId(), title: "", level: 1, layout: null, notes: null, intent: "", status: "done", blocks: [] };
        sections.push(current);
      }
      current.blocks.push(...nodesToBlocks([n], takenBlocks));
    }
  }
  // empty lines at the end of a section are where the caret was, not text: a planned section stays planned
  for (const s of sections) while (isEmpty(s.blocks.at(-1)) && !known.has(s.blocks.at(-1)!.id)) s.blocks.pop();
  return sections.map((s) => ({ ...s, status: s.blocks.length ? "done" : (prevById.get(s.id)?.status ?? "outline") }));
}

/** A new block, ready to be filled in. A chart starts with numbers, so that there is something to see. */
export function emptyBlock(type: Block["type"], name: (kind: "category" | "series", n: number) => string = (_, n) => String(n)): Block {
  const id = newId();
  switch (type) {
    case "paragraph": return { id, type, text: "" };
    case "heading": return { id, type, level: 2, text: "" };
    case "bullets": return { id, type, ordered: false, items: [""] };
    case "quote": return { id, type, text: "", source: null };
    case "table": return { id, type, caption: null, header: ["", "", ""], rows: [["", "", ""], ["", "", ""]] };
    case "chart": return { id, type, caption: null, chart: { type: "bar", categories: [1, 2, 3].map((n) => name("category", n)), series: [{ name: name("series", 1), values: [3, 5, 4] }] } };
    case "diagram": return { id, type, caption: null, mermaid: "graph TD;\n  A-->B;" };
    case "image": return { id, type, assetId: "", caption: null, alt: "" };
    case "callout": return { id, type, variant: "info", text: "" };
    case "equation": return { id, type, latex: "" };
    case "page_break": return { id, type };
  }
}
