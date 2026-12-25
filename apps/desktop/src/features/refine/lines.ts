import type { Block } from "@/lib/document";
import type { InlinePart } from "./types";

/** One line of a change: the old words, the new words, or both. */
export interface LinePair { before: InlinePart[] | null; after: InlinePart[] | null }

// a citation mark goes with the space before it, so no gap is left in front of a full stop
const plain = (s: string) => s.replace(/ *\[@cite:[\w-]+\]/g, "").replace(/(\*\*|`)/g, "").replace(/(^|\W)\*(\S[^*]*)\*/g, "$1$2").replace(/ {2,}/g, " ").trim();

/** A block as the lines a reader sees: a list has one per item, a table one per row. */
export function blockLines(b: Block): string[] {
  switch (b.type) {
    case "bullets": return b.items.map(plain);
    case "table": return [b.header, ...b.rows].map((r) => r.map(plain).join(" | "));
    case "chart": return [b.chart.title ?? "", ...b.chart.categories.map((c, i) => `${c}: ${b.chart.series.map((s) => s.values[i] ?? 0).join(", ")}`)].filter(Boolean);
    case "equation": return [b.latex];
    case "image": return [b.caption ?? b.alt].filter(Boolean);
    default: return "text" in b ? b.text.split("\n").map(plain).filter(Boolean) : [];
  }
}

/** Where two lists have the same thing in the same order: pairs of positions (longest common run). */
export function common<T>(a: T[], b: T[]): [number, number][] {
  const w = b.length + 1, best = new Uint16Array((a.length + 1) * w);
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--)
    best[i * w + j] = a[i] === b[j] ? best[(i + 1) * w + j + 1]! + 1 : Math.max(best[(i + 1) * w + j]!, best[i * w + j + 1]!);
  const out: [number, number][] = [];
  for (let i = 0, j = 0; i < a.length && j < b.length;) {
    if (a[i] === b[j]) out.push([i++, j++]);
    else if (best[(i + 1) * w + j]! >= best[i * w + j + 1]!) i++;
    else j++;
  }
  return out;
}

const segmenter = new Intl.Segmenter(undefined, { granularity: "word" }); // also finds the words of Chinese and Japanese
const words = (s: string) => [...segmenter.segment(s)].map((x) => x.segment);
const LONG = 700;

/** One line against its new version, with the words that went and came marked. When little of the old line is left,
 *  marking almost every word would only make both harder to read, so nothing is marked. */
export function wordPair(before: string, after: string): Required<LinePair> {
  const all = { before: [{ op: "equal" as const, text: before }], after: [{ op: "equal" as const, text: after }] };
  const a = words(before), b = words(after);
  if (before === after || a.length > LONG || b.length > LONG) return all;
  const same = common(a, b), letters = (list: string[]) => list.filter((x) => /[\p{L}\p{N}]/u.test(x)).length;
  if (letters(same.map(([i]) => a[i]!)) < 0.4 * Math.max(letters(a), letters(b))) return all;
  const side = (list: string[], kept: Set<number>, op: "delete" | "insert"): InlinePart[] => {
    const out: InlinePart[] = [];
    list.forEach((text, i) => {
      // a space between two marked words belongs to the mark
      const k = kept.has(i) && !(text.trim() === "" && i > 0 && i < list.length - 1 && !kept.has(i - 1) && !kept.has(i + 1)) ? "equal" : op;
      const last = out.at(-1);
      if (last?.op === k) last.text += text; else out.push({ op: k, text });
    });
    return out;
  };
  return { before: side(a, new Set(same.map(([i]) => i)), "delete"), after: side(b, new Set(same.map(([, j]) => j)), "insert") };
}

/** The lines that differ, each old line next to the one that takes its place. Lines that stayed are left out. */
export function linePairs(before: string[], after: string[]): LinePair[] {
  const out: LinePair[] = [];
  let i = 0, j = 0;
  for (const [x, y] of [...common(before, after), [before.length, after.length] as const]) {
    for (; i < x || j < y; i++, j++) {
      const a = i < x ? before[i]! : null, b = j < y ? after[j]! : null;
      if (a !== null && b !== null) out.push(wordPair(a, b));
      else out.push({ before: a === null ? null : [{ op: "equal", text: a }], after: b === null ? null : [{ op: "equal", text: b }] });
      if (a === null) i = x - 1;
      if (b === null) j = y - 1;
    }
    i = x + 1; j = y + 1;
  }
  return out;
}

export const blockPairs = (before: Block[], after: Block[]): LinePair[] => linePairs(before.flatMap(blockLines), after.flatMap(blockLines));
