/** Document JSON (IMPLEMENTATION §4.1). The backend model is the source of truth; these mirror it. */
export type DocKind = "report" | "essay" | "slides" | "cv" | "letter" | "notes" | "lesson_plan" | "proposal" | "minutes" | "custom";
export type SlideLayout = "title" | "title_bullets" | "two_column" | "image_text" | "chart" | "quote" | "section_header" | "table"
  // D-024: template layouts; their content is read from ordinary blocks ("**Head**: body" items, a heading for a big number)
  | "agenda" | "statement" | "big_number" | "kpis" | "steps" | "cards" | "timeline" | "image_full" | "gallery" | "closing";
export type SectionStatus = "outline" | "generating" | "done";

export interface ChartSpec {
  type: "bar" | "line" | "pie" | "scatter";
  title?: string | null;
  xLabel?: string | null;
  yLabel?: string | null;
  categories: string[];
  series: { name: string; values: number[] }[];
}

export type Block =
  | { id: string; type: "paragraph"; text: string }
  | { id: string; type: "heading"; level: 1 | 2 | 3; text: string }
  | { id: string; type: "bullets"; ordered: boolean; items: string[] }
  | { id: string; type: "quote"; text: string; source?: string | null }
  | { id: string; type: "table"; caption?: string | null; header: string[]; rows: string[][] }
  | { id: string; type: "chart"; caption?: string | null; chart: ChartSpec }
  | { id: string; type: "diagram"; caption?: string | null; mermaid: string }
  | { id: string; type: "image"; assetId: string; caption?: string | null; alt: string }
  | { id: string; type: "callout"; variant: "info" | "warning" | "tip"; text: string }
  | { id: string; type: "equation"; latex: string }
  | { id: string; type: "page_break" };

export type BlockType = Block["type"];

export interface Section {
  id: string;
  title: string;
  level: 1 | 2 | 3;
  layout?: SlideLayout | null;
  blocks: Block[];
  notes?: string | null;
  status: SectionStatus;
  intent: string;
}

export interface DocSettings {
  citationStyle?: "apa" | "mla" | "ieee" | "harvard" | null;
  readingLevel?: "school" | "undergrad" | "graduate" | "expert" | null;
  tone?: "neutral" | "formal" | "friendly" | "persuasive" | null;
  targetWords?: number | null;
  slideCount?: number | null;
}

export interface CitationRef { id: string; libraryDocId?: string | null; csl: Record<string, unknown> }

export interface Document {
  id: string;
  kind: DocKind;
  title: string;
  subtitle?: string | null;
  authors?: string[] | null;
  language: string;
  themeId: string;
  settings: DocSettings;
  sections: Section[];
  bibliography: CitationRef[];
  version: number;
  updatedAt: string;
}

export type DocOp =
  | { op: "replace_block"; sectionId: string; blockId: string; block: Record<string, unknown> }
  | { op: "insert_block"; sectionId: string; afterBlockId: string | null; block: Record<string, unknown> }
  | { op: "delete_block"; sectionId: string; blockId: string }
  | { op: "replace_section"; section: Record<string, unknown> }
  | { op: "insert_section"; afterSectionId: string | null; section: Record<string, unknown> }
  | { op: "delete_section"; sectionId: string }
  | { op: "move_section"; sectionId: string; toIndex: number }
  | { op: "set_meta"; patch: Record<string, unknown> };

export function newId(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => b.toString(16).padStart(2, "0")).join("");
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** Minimal operations that turn `prev` into `next` for one section's blocks, or "reorder" when blocks were
 *  moved relative to each other (the caller then replaces the whole section, which is always correct). */
export function diffBlocks(sectionId: string, prev: Block[], next: Block[]): DocOp[] | "reorder" {
  const prevById = new Map(prev.map((b) => [b.id, b]));
  const nextIds = new Set(next.map((b) => b.id));
  const prevOrder = prev.filter((b) => nextIds.has(b.id)).map((b) => b.id);
  const nextOrder = next.filter((b) => prevById.has(b.id)).map((b) => b.id);
  if (!same(prevOrder, nextOrder)) return "reorder";
  const ops: DocOp[] = prev.filter((b) => !nextIds.has(b.id)).map((b) => ({ op: "delete_block", sectionId, blockId: b.id }));
  let after: string | null = null;
  for (const b of next) {
    const old = prevById.get(b.id);
    if (!old) ops.push({ op: "insert_block", sectionId, afterBlockId: after, block: b });
    else if (!same(old, b)) ops.push({ op: "replace_block", sectionId, blockId: b.id, block: b });
    after = b.id;
  }
  return ops;
}

/** Operations that turn one document's sections into another's (titles, levels and blocks). Section moves
 *  are made explicitly from the outline panel, so they are not inferred here. */
export function diffDocument(prev: Document, next: Document): DocOp[] {
  const ops: DocOp[] = [];
  const prevById = new Map(prev.sections.map((s) => [s.id, s]));
  const nextIds = new Set(next.sections.map((s) => s.id));
  for (const s of prev.sections) if (!nextIds.has(s.id)) ops.push({ op: "delete_section", sectionId: s.id });
  let after: string | null = null;
  for (const s of next.sections) {
    const old = prevById.get(s.id);
    if (!old) {
      ops.push({ op: "insert_section", afterSectionId: after, section: s as unknown as Record<string, unknown> });
    } else {
      const metaChanged = old.title !== s.title || old.level !== s.level || (old.notes ?? "") !== (s.notes ?? "") || old.layout !== s.layout || old.intent !== s.intent || old.status !== s.status;
      const blockOps = diffBlocks(s.id, old.blocks, s.blocks);
      if (metaChanged || blockOps === "reorder") ops.push({ op: "replace_section", section: s as unknown as Record<string, unknown> });
      else ops.push(...blockOps);
    }
    after = s.id;
  }
  // Reordering: after deletes and inserts, walk the target order and move whatever is out of place.
  const current = [...prev.sections.filter((s) => nextIds.has(s.id)).map((s) => s.id)];
  const inserted = next.sections.filter((s) => !prevById.has(s.id)).map((s) => s.id);
  for (const id of inserted) current.splice(next.sections.findIndex((s) => s.id === id), 0, id);
  next.sections.forEach((s, i) => {
    if (current[i] !== s.id) {
      current.splice(current.indexOf(s.id), 1);
      current.splice(i, 0, s.id);
      ops.push({ op: "move_section", sectionId: s.id, toIndex: i });
    }
  });
  const meta = { ...(prev.title !== next.title && { title: next.title }), ...(!same(prev.authors ?? [], next.authors ?? []) && { authors: next.authors ?? [] }) };
  if (Object.keys(meta).length) ops.push({ op: "set_meta", patch: meta });
  return ops;
}

export function wordCount(doc: Document): number {
  const text = (b: Block): string => {
    switch (b.type) {
      case "paragraph": case "heading": case "quote": case "callout": return b.text;
      case "bullets": return b.items.join(" ");
      case "table": return [b.header, ...b.rows].map((r) => r.join(" ")).join(" ");
      default: return "";
    }
  };
  return doc.sections.flatMap((s) => s.blocks).map(text).join(" ").replace(/\[@cite:[\w-]+\]/g, "").split(/\s+/).filter(Boolean).length;
}

/** Apply streamed/ local ops to a document copy (only what the UI needs while a job runs). */
export function applySectionUpdate(doc: Document, section: Section, version: number): Document {
  const sections = doc.sections.map((s) => (s.id === section.id ? section : s));
  return { ...doc, sections, version };
}
