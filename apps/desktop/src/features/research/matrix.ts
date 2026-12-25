import type { MatrixColumn, MatrixRow } from "./types";

/** What one matrix can hold, as the engine counts it. */
export const MOST_PAPERS = 40, MOST_COLUMNS = 10;

/** The engine writes "Not reported" where the paper does not say. */
export const isBlank = (text: string | undefined): boolean => !text?.trim() || /^not reported\.?$/i.test(text.trim());

/** A column of the window for a new matrix. `key` is set while a default keeps its own words. */
export interface Line { id: number; label: string; key: string | null }

/** The columns to send: empty lines are left out, and each gets a short name of its own for the engine. */
export function columnsOf(lines: Line[]): MatrixColumn[] {
  const used = lines.filter((l) => l.label.trim()), taken = new Set(used.flatMap((l) => l.key ?? []));
  return used.map((l) => {
    const label = l.label.trim();
    if (l.key) return { key: l.key, label };
    const base = label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^[0-9_]+|_+$/g, "").slice(0, 20) || "col";
    let key = base;
    for (let n = 2; taken.has(key); n++) key = `${base}_${n}`;
    taken.add(key);
    return { key, label };
  });
}

/** "A. Okafor, B. Chen, 2021", and only the first of many. */
export const byline = (names: string[], year: number | null | undefined, etAl: string): string =>
  [...(names.length > 2 ? [`${names[0]} ${etAl}`] : names), year].filter(Boolean).join(", ");

/** Wide letters (Chinese, Japanese, Korean) take the room of two. */
const room = (text: string) => [...text].reduce((n, c) => n + (c > "\u2e80" ? 2 : 1), 0);

/** Each column is as wide as its answers need: a usual one takes about four lines, and the question above them two at most. */
export const widthsOf = (columns: MatrixColumn[], rows: MatrixRow[]): number[] => columns.map(({ key, label }) => {
  const sizes = rows.flatMap((r) => (r.cells[key] ? room(r.cells[key].text) : [])).sort((a, b) => a - b);
  return Math.round(Math.min(320, Math.max(220, 28 + 2 * (sizes[sizes.length >> 1] ?? 0), 36 + 3.6 * room(label))));
});
