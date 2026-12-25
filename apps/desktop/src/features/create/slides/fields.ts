/** What a click on the drawn slide edits, and how that text is read from and written back to the slide's blocks (D-028).
 *  The drawing marks each part with a `data-ref` (backend `render/html_slides.py`); everything here is pure, and the
 *  rules for list items and big numbers mirror `render/layouts.py`. */
import { newId, type Block, type Document, type Section, type SlideLayout } from "@/lib/document";

type Of<T extends Block["type"]> = Extract<Block, { type: T }>;

/** A list that two boxes share (two columns): this box shows items `from` to `to`, and becomes its own list, `as`. */
export interface Cut { id: string; from: number; to: number; as: string }

export type Field =
  | { kind: "title" }
  | { kind: "authors" }
  /** The big number of a slide, and the line that explains it. */
  | { kind: "number" }
  | { kind: "label" }
  | { kind: "caption"; id: string }
  | { kind: "source"; id: string }
  /** The whole text of one block, shown as one line of display text. */
  | { kind: "text"; id: string }
  /** One card, step, timeline stop or agenda line: its heading, its text, or all of it. */
  | { kind: "item"; id: string; index: number; part: "head" | "body" | null }
  /** A table cell; row -1 is the header. */
  | { kind: "cell"; id: string; row: number; col: number }
  /** Ordinary text: several blocks edited as one piece of writing. */
  | { kind: "blocks"; ids: string[]; cuts: Cut[] };

export type LineField = Exclude<Field, { kind: "blocks" }>;
export type BlocksField = Extract<Field, { kind: "blocks" }>;
export interface Written { section: Section; field: Field }

/** The list id the drawing uses for the place of a first item. */
const NEW = "new";

/** Fields whose words can be bold or italic. The others are printed as they are typed. */
export const isRich = (f: LineField): boolean => f.kind === "label" || f.kind === "text" || (f.kind === "item" && f.part !== "head");

// -- list items and big numbers -------------------------------------------------------------------------------
const BOLD = /^\s*\*\*([^*]{1,80})\*\*\s*(?:[:：—–-]\s*)?([\s\S]*)$/;
const PLAIN = /^\s*([^:：\n]{1,40})[:：]\s+([\s\S]+)$/;
const NUMBER = /^[-+±~≈]?[$€£¥]?\d[\d.,\s]*(?:%|×|(?:[kKmMbB]n?|x)\b)?/;

function splitItem(raw: string): { head: string; body: string } {
  const m = BOLD.exec(raw);
  if (m) return { head: m[1]!.trim(), body: m[2]!.trim() };
  const p = PLAIN.exec(raw);
  if (p && p[1]!.trim().split(/\s+/).length <= 5) return { head: p[1]!.trim(), body: p[2]!.trim() };
  return { head: "", body: raw.trim() };
}

function splitNumber(raw: string): { head: string; body: string } {
  const item = splitItem(raw);
  if (item.head && (BOLD.test(raw) || /\d/.test(item.head))) return item;
  const m = NUMBER.exec(raw.trim());
  if (m?.[0].trim()) return { head: m[0].trim(), body: raw.trim().slice(m[0].length).replace(/^[\s:—–-]+|[\s:—–-]+$/g, "") };
  return { head: "", body: raw.trim() };
}

const parts = (raw: string, layout: Section["layout"]) => (layout === "kpis" ? splitNumber(raw) : splitItem(raw));

/** Head and text as one list item again. The head is bold, which every layout reads as the head, however long it is. */
function joinItem(head: string, body: string, layout: Section["layout"]): string {
  const h = head.replace(/\*/g, "").trim().slice(0, 80);
  if (!h) return body;
  return body ? `**${h}**${layout === "kpis" ? " " : ": "}${body}` : `**${h}**`;
}

/** The number and the line under it, found the way the layout finds them. */
export function bigNumber(s: Section): { number: string; numberId: string | null; label: string; labelId: string | null } {
  let number = "", numberId: string | null = null, label = "", labelId: string | null = null;
  const free = s.blocks.filter((b) => b.type !== "heading");
  for (const b of s.blocks) {
    if (b.type !== "heading") continue;
    if (number) break;
    const got = splitNumber(b.text), all = b.text.trim();
    const whole = !got.head || (all.length <= 12 && !BOLD.test(all));
    number = whole ? all : got.head;
    numberId = b.id;
    if (!whole && got.body) { label = got.body; labelId = b.id; }
  }
  const first = free.find((b): b is Of<"paragraph"> => b.type === "paragraph");
  if (!number && first) {
    const got = splitNumber(first.text);
    if (got.head) return { number: got.head, numberId: first.id, label: got.body, labelId: got.body ? first.id : (free.find((b) => b.type === "paragraph" && b.id !== first.id)?.id ?? first.id) };
  }
  if (!label && first) { label = first.text; labelId = first.id; }
  return { number, numberId, label, labelId };
}

// -- from the drawing to a field ------------------------------------------------------------------------------------
/** The field behind one mark. `role` is what the text box is on the slide (`r-…`), `refs` are all marks in that box. */
export function fieldFor(s: Section, role: string, ref: string, refs: string[]): Field | null {
  if (ref === "title" || ref === "authors") return { kind: ref };
  const [id = "", a, b] = ref.split(".");
  if (a === "caption" || a === "source") return { kind: a, id };
  if (role === "number") return ref ? { kind: "number" } : null;
  if (role === "item") return ref ? { kind: "item", id, index: Number(a ?? 0), part: b === "head" || b === "body" ? b : null } : null;
  if (role === "statement") return ref ? { kind: "text", id } : null;
  if (role !== "body" && role !== "lead" && role !== "caption") return null;
  const marks = refs.filter((r) => r !== "body");
  if (s.layout === "big_number" && marks.length === 1 && marks[0] === bigNumber(s).labelId) return { kind: "label" };
  return blocksField(s, marks);
}

function blocksField(s: Section, refs: string[]): BlocksField {
  const shown = new Map<string, number[]>();
  for (const r of refs) {
    const [id = "", i] = r.split(".");
    shown.set(id, [...(shown.get(id) ?? []), ...(i === undefined ? [] : [Number(i)])]);
  }
  const ids: string[] = [], cuts: Cut[] = [];
  for (const [id, items] of shown) {
    const b = s.blocks.find((x) => x.id === id);
    if (!b) continue;
    if (b.type === "bullets" && items.length > 0 && items.length < b.items.length) {
      const from = Math.min(...items), to = Math.max(...items) + 1;
      const cut = { id, from, to, as: from === 0 ? id : newId() };
      cuts.push(cut); ids.push(cut.as);
    } else ids.push(id);
  }
  return { kind: "blocks", ids, cuts };
}

/** The marks in the drawing that show this field, best match first. */
export function refsOf(f: Field, s: Section): string[] {
  switch (f.kind) {
    case "title": case "authors": return [f.kind];
    case "number": { const { numberId } = bigNumber(s); return [numberId ?? "number"]; }
    case "label": { const { labelId } = bigNumber(s); return labelId ? [labelId] : []; }
    case "caption": case "source": return [`${f.id}.${f.kind}`];
    case "text": return [f.id];
    case "cell": return [`${f.id}.${f.row}.${f.col}`];
    case "item": { const at = `${f.id}.${f.index}`; return f.part ? [`${at}.${f.part}`, at] : [at, `${at}.head`, `${at}.body`]; }
    case "blocks": return f.ids;
  }
}

/** The same place on the slide, whatever has been typed there since. */
export const sameField = (a: Field | null, b: Field | null): boolean =>
  !!a && !!b && a.kind === b.kind && JSON.stringify({ ...a, cuts: 0 }) === JSON.stringify({ ...b, cuts: 0 });

/** The block a field belongs to: what its tools act on. */
export function blockOf(f: Field, s: Section): Block | undefined {
  const id = "id" in f ? f.id : f.kind === "blocks" ? f.ids[0] : f.kind === "number" ? bigNumber(s).numberId : f.kind === "label" ? bigNumber(s).labelId : null;
  return s.blocks.find((b) => b.id === id);
}

// -- one line of text ----------------------------------------------------------------------------------------------
export function readLine(s: Section, f: LineField, doc: Pick<Document, "authors">): string {
  const b = "id" in f ? s.blocks.find((x) => x.id === f.id) : undefined;
  switch (f.kind) {
    case "title": return s.title;
    case "authors": return (doc.authors ?? []).join(", ");
    case "number": return bigNumber(s).number;
    case "label": return bigNumber(s).label;
    case "caption": return (b && "caption" in b ? b.caption : null) ?? "";
    case "source": return (b?.type === "quote" ? b.source : null) ?? "";
    case "text": return b && "text" in b ? b.text : "";
    case "cell": return b?.type === "table" ? (f.row < 0 ? b.header[f.col] : b.rows[f.row]?.[f.col]) ?? "" : "";
    case "item": {
      const raw = b?.type === "bullets" ? b.items[f.index] ?? "" : "";
      return f.part ? parts(raw, s.layout)[f.part] : raw;
    }
  }
}

const patch = (s: Section, id: string, next: (b: Block) => Block): Section => ({ ...s, blocks: s.blocks.map((b) => (b.id === id ? next(b) : b)) });
const paragraph = (text: string): Block => ({ id: newId(), type: "paragraph", text });
/** A big number as a heading. More than a short figure is marked bold, so the layout never reads its second half as the line below. */
const figure = (id: string, text: string): Block => ({ id, type: "heading", level: 1, text: text.length > 12 ? `**${text}**` : text });

/** The slide with this field's text changed. (Authors belong to the whole deck: the caller saves those.) */
export function writeLine(s: Section, f: LineField, text: string): Written {
  const same = (section: Section): Written => ({ section, field: f });
  switch (f.kind) {
    case "title": return same({ ...s, title: text });
    case "authors": return same(s);
    case "caption": return same(patch(s, f.id, (b) => ({ ...b, caption: text || null }) as Block));
    case "source": return same(patch(s, f.id, (b) => ({ ...b, source: text || null }) as Block));
    case "text": return same(patch(s, f.id, (b) => ({ ...b, text }) as Block));
    case "cell": return same(patch(s, f.id, (b) => (b.type === "table" ? setCell(b, f.row, f.col, text) : b)));
    case "number": {
      const { numberId, label, labelId } = bigNumber(s);
      const value = text.replace(/\*/g, "");
      if (!numberId) return same({ ...s, blocks: [figure(newId(), value), ...s.blocks] });
      return same({ ...s, blocks: s.blocks.flatMap((b) => (b.id !== numberId ? [b] : label && labelId === numberId ? [figure(b.id, value), paragraph(label)] : [figure(b.id, value)])) });
    }
    case "label": {
      const { number, numberId, labelId } = bigNumber(s);
      if (labelId && labelId !== numberId) return same(patch(s, labelId, (b) => ({ ...b, text }) as Block));
      if (!numberId) return same({ ...s, blocks: [paragraph(text), ...s.blocks] });
      return same({ ...s, blocks: s.blocks.flatMap((b) => (b.id === numberId ? [figure(b.id, number), paragraph(text)] : [b])) });
    }
    case "item": {
      if (f.id === NEW || !s.blocks.some((b) => b.id === f.id)) {
        const list: Block = { id: newId(), type: "bullets", ordered: s.layout === "steps" || s.layout === "agenda", items: [f.part === "head" ? joinItem(text, "", s.layout) : text] };
        return { section: { ...s, blocks: [...s.blocks, list] }, field: { ...f, id: list.id, index: 0 } };
      }
      return same(patch(s, f.id, (b) => {
        if (b.type !== "bullets") return b;
        const old = parts(b.items[f.index] ?? "", s.layout);
        let raw = text;
        if (f.part === "head") {
          const both = old.body ? null : PLAIN.exec(text); // "Water: clean and cheap" typed as the heading of a card with no text yet
          raw = both ? joinItem(both[1]!, both[2]!, s.layout) : joinItem(text, old.body, s.layout);
        } else if (f.part === "body") raw = joinItem(old.head, text, s.layout);
        return { ...b, items: b.items.map((x, i) => (i === f.index ? raw : x)) };
      }));
    }
  }
}

// -- moving between lines ------------------------------------------------------------------------------------------
/** A new, empty item after this one, ready to be typed in. */
export function addItem(s: Section, f: Extract<Field, { kind: "item" }>): Written {
  const list = s.blocks.find((b) => b.id === f.id);
  if (list?.type !== "bullets") return { section: s, field: f };
  const items = [...list.items.slice(0, f.index + 1), "", ...list.items.slice(f.index + 1)];
  return { section: patch(s, f.id, () => ({ ...list, items })), field: { kind: "item", id: f.id, index: f.index + 1, part: null } };
}

export function removeItem(s: Section, f: Extract<Field, { kind: "item" }>): Written | null {
  const list = s.blocks.find((b) => b.id === f.id);
  if (list?.type !== "bullets" || list.items.length < 2) return null;
  const index = Math.max(0, f.index - 1);
  const raw = list.items[f.index === 0 ? 1 : index] ?? "";
  const got = parts(raw, s.layout);
  return {
    section: patch(s, f.id, () => ({ ...list, items: list.items.filter((_, i) => i !== f.index) })),
    field: { kind: "item", id: f.id, index, part: s.layout === "agenda" || !got.head ? null : got.body ? "body" : "head" },
  };
}

// -- tables -----------------------------------------------------------------------------------------------------------
const wide = (t: Of<"table">): number => Math.max(1, t.header.length, ...t.rows.map((r) => r.length));
const row = (cells: string[], n: number): string[] => Array.from({ length: n }, (_, i) => cells[i] ?? "");

function setCell(t: Of<"table">, r: number, c: number, text: string): Block {
  const n = Math.max(wide(t), c + 1);
  const set = (cells: string[]) => row(cells, n).map((x, i) => (i === c ? text : x));
  return r < 0 ? { ...t, header: set(t.header) } : { ...t, rows: t.rows.map((x, i) => (i === r ? set(x) : x)) };
}
export type TableChange = "rowAbove" | "rowBelow" | "deleteRow" | "columnBefore" | "columnAfter" | "deleteColumn";
/** Add or remove a row or column next to a cell. Returns the table and the cell to stand in afterwards. */
export function changeTable(t: Of<"table">, at: { row: number; col: number }, what: TableChange): { table: Of<"table">; row: number; col: number } {
  const n = wide(t), blank = row([], n);
  const splice = (cells: string[], i: number, remove: boolean) => { const x = row(cells, n); if (remove) x.splice(i, 1); else x.splice(i, 0, ""); return x; };
  const cols = (i: number, remove: boolean, col: number) => ({ table: { ...t, header: splice(t.header, i, remove), rows: t.rows.map((r) => splice(r, i, remove)) }, row: at.row, col });
  const rows = (i: number) => ({ table: { ...t, rows: [...t.rows.slice(0, i), blank, ...t.rows.slice(i)] }, row: i, col: at.col });
  switch (what) {
    case "rowAbove": return rows(Math.max(0, at.row));
    case "rowBelow": return rows(at.row + 1);
    case "deleteRow": return at.row < 0 || t.rows.length < 2 ? { table: t, ...at } : { table: { ...t, rows: t.rows.filter((_, i) => i !== at.row) }, row: Math.min(at.row, t.rows.length - 2), col: at.col };
    case "columnBefore": return cols(at.col, false, at.col);
    case "columnAfter": return cols(at.col + 1, false, at.col + 1);
    case "deleteColumn": return n < 2 ? { table: t, ...at } : cols(at.col, true, Math.min(at.col, n - 2));
  }
}
/** The next cell in reading order, or null after the last one (before the first). */
export function nextCell(t: Of<"table">, at: { row: number; col: number }, step: 1 | -1): { row: number; col: number } | null {
  const n = wide(t), i = (at.row + 1) * n + at.col + step;
  return i < 0 || i >= (t.rows.length + 1) * n ? null : { row: Math.floor(i / n) - 1, col: i % n };
}

// -- ordinary text ---------------------------------------------------------------------------------------------------
/** Layouts whose empty text box starts as a list. */
const STARTS_WITH_LIST: (SlideLayout | null | undefined)[] = ["title_bullets", "two_column", "image_text"];

export function readBlocks(s: Section, f: BlocksField): Block[] {
  const got = f.ids.flatMap((id): Block[] => {
    const cut = f.cuts.find((c) => c.as === id);
    const b = s.blocks.find((x) => x.id === (cut?.id ?? id));
    if (!b) return [];
    return [cut && b.type === "bullets" ? { ...b, id, items: b.items.slice(cut.from, cut.to) } : b];
  });
  if (got.length > 0) return got;
  return [STARTS_WITH_LIST.includes(s.layout) ? { id: newId(), type: "bullets", ordered: false, items: [""] } : { id: newId(), type: "paragraph", text: "" }];
}

/** The slide with this piece of writing replaced. Charts, tables and pictures between the text keep their place. */
export function writeBlocks(s: Section, f: BlocksField, next: Block[]): Written {
  let blocks = s.blocks;
  for (const c of f.cuts) {
    blocks = blocks.flatMap((b) => {
      if (b.id !== c.id || b.type !== "bullets") return [b];
      const before = b.items.slice(0, c.from), after = b.items.slice(c.to);
      return [...(before.length ? [{ ...b, items: before }] : []), { ...b, id: c.as, items: b.items.slice(c.from, c.to) }, ...(after.length ? [{ ...b, id: newId(), items: after }] : [])];
    });
  }
  const mine = new Set(f.ids);
  const out: Block[] = [];
  let used = 0, end = -1;
  for (const b of blocks) {
    if (!mine.has(b.id)) { out.push(b); continue; }
    if (end < 0) end = out.length; // where this text starts, if none of its blocks is left
    const k = next.findIndex((n, i) => i >= used && n.id === b.id);
    if (k < 0) continue;
    out.push(...next.slice(used, k + 1));
    used = k + 1;
    end = out.length;
  }
  out.splice(Math.max(0, end), 0, ...next.slice(used));
  return { section: { ...s, blocks: out }, field: { kind: "blocks", ids: next.map((b) => b.id), cuts: [] } };
}

/** The slide without the empty text that editing can leave behind. Returns the same slide when there is none. */
export function tidy(s: Section): Section {
  let changed = false;
  const blocks = s.blocks.flatMap((b): Block[] => {
    if (b.type === "bullets") {
      const items = b.items.filter((x) => x.trim());
      if (items.length === b.items.length) return [b];
      changed = true;
      return items.length ? [{ ...b, items }] : [];
    }
    const empty = (b.type === "paragraph" || b.type === "heading" || b.type === "quote" || b.type === "callout") ? !b.text.trim() : b.type === "equation" ? !b.latex.trim() : b.type === "diagram" ? !b.mermaid.trim() : false;
    if (empty) changed = true;
    return empty ? [] : [b];
  });
  return changed ? { ...s, blocks } : s;
}
