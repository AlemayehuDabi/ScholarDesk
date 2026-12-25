import type { DocRow, SearchHit } from "./hooks";

type T = (key: string, values?: Record<string, unknown>) => string;

/* The backend writes what happens to a file as English sentences (ingest/pipeline.py and its parsers). They are said
   again here in the person's language, and in words that say what to do. */

/** What is happening to a file that is being read: "Reading page 4 of 10". */
export function sayStep(message: string, status: DocRow["status"], t: T): string {
  const [, n, of] = /(\d+)(?: of (\d+))?/.exec(message) ?? [];
  if (/^Reading page \d+ of/.test(message)) return t("reading.page", { n, of });
  if (/^Running OCR on page/.test(message)) return t("reading.scan", { n });
  if (/^Running OCR/.test(message)) return t("reading.photo");
  if (/^Indexing \d+ of/.test(message)) return t("reading.passages", { n, of });
  if (/^Indexing/.test(message)) return t("status.embedding");
  return t(`status.${message || status === "ready" || status === "error" ? "parsing" : status}`);
}

const WHY: [RegExp, string][] = [
  [/^This file could not be read \(/, "damaged"],
  [/^Reading text from photos/, "photo"],
  [/^No readable text .*needs OCR/s, "scan"],
  [/^No readable text/, "noText"],
  [/^This file type is not supported/, "kind"],
];
/** Why a file could not be read. A sentence this does not know is shown as it is, the name of a Python error is not. */
export function sayError(error: string | null, t: T): string {
  const known = WHY.find(([re]) => re.test(error ?? ""))?.[1];
  if (known) return t(`why.${known}`);
  return !error || /^\w*(Error|Exception)\b/.test(error) ? t("why.other") : error;
}

/** Things in a row, as the language lists them, in parts, so that a name can be a link. ("a, b and c": the app's English has no comma before "and".) */
export const listed = (items: string[], lang: string) => new Intl.ListFormat(lang === "en" ? "en-GB" : lang, { type: "conjunction" }).formatToParts(items);
export const list = (items: string[], lang: string): string => listed(items, lang).map((p) => p.value).join("");

/** "3–5, 9 and 12": page numbers in as few words as possible. */
export function ranges(pages: number[], t: T, lang: string): string {
  const out: [number, number][] = [];
  for (const p of [...new Set(pages)].sort((a, b) => a - b)) { const last = out.at(-1); if (last && p === last[1] + 1) last[1] = p; else out.push([p, p]); }
  const few = out.length > 6 ? out.slice(0, 5) : out, rest = out.slice(few.length).reduce((n, [a, b]) => n + b - a + 1, 0);
  return list([...few.map(([a, b]) => (a === b ? `${a}` : `${a}–${b}`)), ...(rest ? [t("left.more", { n: rest })] : [])], lang);
}

/** What to know about a file that was read. Its pages without text come one by one, and are said in one sentence. */
export function sayWarnings(warnings: string[], t: T, lang: string): string[] {
  const scans: number[] = [], rest: string[] = [];
  for (const w of warnings) { const page = /^page (\d+) has no text/.exec(w); if (page) scans.push(Number(page[1])); else rest.push(/^No text was found/.test(w) ? t("why.noText") : w); }
  return [...(scans.length ? [t("scans", { count: new Set(scans).size, pages: ranges(scans, t, lang) })] : []), ...new Set(rest)];
}

/** Does the file's name say something the title does not? ("my-notes-week-9.md" and "My notes, week 9" say the same.) */
export function tellsMore(title: string, file: string | null): boolean {
  const bare = (s: string) => s.normalize("NFKC").toLowerCase().replace(/(?<!\d)0+(?=\d)/g, "").replace(/[^\p{L}\p{N}]+/gu, ""); // "09" is 9, "100" is not 10
  return !!file && bare(file.replace(/\.[a-z0-9]{2,5}$/i, "")) !== bare(title);
}

/** A long file name with its middle left out: how it starts and how it ends is what tells files apart. */
export const shorten = (name: string): string => (name.length > 48 ? `${name.slice(0, 28).trimEnd()}…${name.slice(-16).trimStart()}` : name);

/* Search: the words that were looked for, and where they stand in a passage. */

/** Lower case and without accents, letter for letter, so a place in it is the same place in the text. */
const fold = (s: string) => Array.from(s, (c) => { const f = c.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase(); return f.length === c.length ? f : c; }).join("");
/** The words the search itself leaves out (rag/retrieve.py). */
const SMALL = new Set("the a an of and or to in on is are was what which how do does between difference about for with le la les de des du un une et est que qui quoi quelle quel dans pour في من ما هو هي على عن إلى".split(" "));
export const wordsOf = (query: string): string[] => [...new Set((fold(query.normalize("NFC")).match(/[\p{L}\p{M}\p{N}]+/gu) ?? []).filter((w) => w.length > 1 && !SMALL.has(w)))];

const JOINED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}]/u; // words stand together: one can begin and end anywhere
const LETTER = "[\\p{L}\\p{M}\\p{N}]";
/** The words themselves, and longer ones that begin with one of four letters or more: "stomata" also finds "stomatal". */
const pattern = (words: string[]) => new RegExp([...words].sort((a, b) => b.length - a.length).map((w) => (JOINED.test(w) ? w : `(?<!${LETTER})${w}${w.length < 4 ? `(?!${LETTER})` : `${LETTER}*`}`)).join("|"), "gu");

/** The text in pieces, each with whether it is one of the words. */
export function marks(text: string, words: string[]): { text: string; hit: boolean }[] {
  const out: { text: string; hit: boolean }[] = [];
  let from = 0;
  for (const m of words.length ? fold(text).matchAll(pattern(words)) : []) {
    if (m.index > from) out.push({ text: text.slice(from, m.index), hit: false });
    from = m.index + m[0].length;
    out.push({ text: text.slice(m.index, from), hit: true });
  }
  if (from < text.length) out.push({ text: text.slice(from), hit: false });
  return out;
}
export const holds = (text: string, words: string[]): boolean => words.length > 0 && pattern(words).test(fold(text.normalize("NFC")));

/** Where in the document a passage stands, without the document's own title: "Chapter 4 › Summary". */
export const headingOf = (path: string, title: string): string => path.split(" > ").filter((x) => x.trim() && x.trim() !== title.trim()).join(" › ");

const SENT = 400; // the search answers with the first 400 letters of a passage
/** The part of a passage to show: without the heading it starts with, and from shortly before the first word found.
 *  The lines of a PDF end where the paper ended and are joined, and the number at the foot of the page is left out; in
 *  slides and text files a line is a line. */
export function excerpt(h: Pick<SearchHit, "text" | "heading" | "page" | "slide">, words: string[]): string {
  const paper = h.page != null && h.slide == null;
  const raw = h.text.normalize("NFC"), head = h.heading.split(" > ").at(-1)!.replace(/\s+/g, " ").trim(), first = raw.indexOf("\n");
  const titled = first > 0 && raw.slice(0, first).replace(/\s+/g, " ").trim() === head && !!raw.slice(first).trim();
  let s = (titled ? raw.slice(first) : raw).replace(paper ? /\s+/g : /[^\S\n]+/g, " ").trim();
  if (paper) s = s.replace(new RegExp(`(?<=[.!?…]) ${h.page}$`), "");
  const found = words.length ? fold(s).search(pattern(words)) : -1, line = s.lastIndexOf("\n", found) + 1;
  if (found > 150) s = `… ${s.slice(line && found - line < 150 ? line : s.indexOf(" ", found - 70) + 1)}`;
  return h.text.length >= SENT ? `${s.replace(/\s\S{0,30}$/, "")} …` : s; // the last word may be half a word; Chinese and Japanese have no spaces
}
