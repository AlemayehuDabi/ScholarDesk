import type { Chunk } from "./types";

/** A piece of a document without pages. `ids` are the passages it belongs to, so a cited one can be marked. */
export type Part =
  | { kind: "heading"; level: number; text: string; ids: string[] }
  | { kind: "text"; text: string; ids: string[] }
  | { kind: "table"; rows: string[][]; ids: string[] };

interface Line { text: string; ids: string[]; level?: number }

const STEP = " > ";
const NOTES = "Speaker notes: "; // how the library writes them down, in every language
const linesOf = (c: Chunk) => c.text.split("\n").map((x) => x.trim()).filter(Boolean);

/** The headings above a passage. Its own heading is its first line, which may itself contain the separator. */
function pathOf(c: Chunk, first: string | undefined): string[] {
  if (first && (c.heading === first || c.heading.endsWith(STEP + first))) return [...c.heading.slice(0, -first.length).split(STEP).filter(Boolean), first];
  return c.heading.split(STEP).filter(Boolean);
}

/** Adds a passage's lines, without the ones that already ended the passage before it. */
function append(out: Line[], own: string[], id: string, from: number) {
  let same = Math.min(out.length - from, own.length);
  while (same > 0 && !own.slice(0, same).every((x, i) => out[out.length - same + i]!.text === x)) same--;
  for (const l of out.slice(out.length - same)) l.ids.push(id);
  for (const text of own.slice(same)) out.push({ text, ids: [id] });
}

/** Rows written as "a | b | c" become a table when there are at least two with as many cells. */
function parts(lines: Line[]): Part[] {
  const out: Part[] = [];
  for (let i = 0; i < lines.length; i++) {
    const { text, ids, level } = lines[i]!, cells = (l: Line | undefined) => (l && l.level === undefined ? l.text.split(" | ") : []);
    if (level !== undefined) { out.push({ kind: "heading", level, text, ids }); continue; }
    const wide = cells(lines[i]).length;
    let end = i + 1;
    while (wide > 1 && cells(lines[end]).length === wide) end++;
    if (end - i > 1) { const rows = lines.slice(i, end); out.push({ kind: "table", rows: rows.map(cells), ids: [...new Set(rows.flatMap((r) => r.ids))] }); i = end - 1; } else out.push({ kind: "text", text, ids });
  }
  return out;
}

/** The document as it reads: every heading once, at its level, and every paragraph once. */
export function flow(chunks: Chunk[]): Part[] {
  const out: Line[] = [];
  let above: string[] = [], heading: string | null = null, from = 0;
  for (const c of chunks) {
    let own = linesOf(c);
    if (c.heading !== heading) {
      const path = pathOf(c, own[0]), named = path.length > 0 && own[0] === path[path.length - 1];
      let at = path.findIndex((x, i) => x !== above[i]);
      if (at < 0 && named) at = path.length - 1; // the same title once more is a heading of its own
      if (at >= 0) path.slice(at).forEach((text, i, all) => out.push({ text, level: at + i + 1, ids: i === all.length - 1 ? [c.id] : [] }));
      if (named) own = own.slice(1);
      above = path; heading = c.heading; from = out.length;
    }
    append(out, own, c.id, from);
  }
  return parts(out);
}

export interface SlideText { title: string | null; body: Part[]; notes: string | null; ids: string[] }

/** One slide's words. A slide without a title has none here (the library calls it "Slide 5" for itself). */
export function slideText(chunks: Chunk[], n: number): SlideText | null {
  const own = chunks.filter((c) => (c.slide ?? c.page) === n), lines: Line[] = [];
  if (own.length === 0) return null;
  for (const c of own) append(lines, linesOf(c), c.id, 0);
  const title = lines[0]?.text === own[0]!.heading ? own[0]!.heading : null, at = lines.findIndex((l) => l.text.startsWith(NOTES));
  return {
    title, body: parts(lines.slice(title ? 1 : 0, at < 0 ? undefined : at)), ids: own.map((c) => c.id),
    notes: at < 0 ? null : [lines[at]!.text.slice(NOTES.length), ...lines.slice(at + 1).map((l) => l.text)].join("\n"),
  };
}
