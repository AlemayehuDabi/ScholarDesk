import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { richToInline } from "@/editor/convert";
import { api, unwrap } from "@/lib/api";
import type { Block, Document, Section } from "@/lib/document";
import { directionFor } from "@/lib/i18n";
import { loadFonts } from "../slides/drawing";

/* A document is written on the paper it will be printed on: the page in the editor is set by the style sheet of the web
   export. The backend answers twice for it: once for the look of a theme, and once for the words that the export adds
   by itself (citations, "By …", the list of references). */

/** The look of one theme on paper. */
export interface Look {
  /** The export's rules, limited to `.sd-doc`. Their colours are custom properties, so that the dark app can change them. */
  css: string;
  /** The theme prints a number before every section title. */
  numbered: boolean;
  /** Dark ink on light paper. In the dark app this becomes light ink on dark paper. */
  light: boolean;
}

const ROLES: [string, RegExp][] = [
  ["paper", /^body \{[^}]*?background: (#\w+)/m], ["ink", /^body \{[^}]*?[; ]color: (#\w+)/m], ["title", /^h1, h2, h3 \{[^}]*?color: (#\w+)/m],
  ["mark", /\.cite \{ color: (#\w+)/], ["quiet", /\.subtitle \{ color: (#\w+)/], ["line", /th, td \{ border: 1px solid (#\w+)/],
  ["stripe", /\(even\) td \{ background: (#\w+)/], ["code", /^code \{[^}]*?background: (#\w+)/m],
  ["info", /\.info \{ background: (#\w+)/], ["warning", /\.warning \{ background: (#\w+)/], ["tip", /\.tip \{ background: (#\w+)/],
];
const NOT_HERE = /^(:root|\*|main\b|nav\b|\.notes\b|\.deck\b|figure\.ph\b)/; // the window around the page, and slides

/** The export's style sheet for one element of the app. Points follow `--pt`, so the page grows with the size of the text. */
export function scopeCss(css: string, root: string, rtl: boolean): string {
  const rules = css.replace(/@[^{}]+\{(?:[^{}]|\{[^{}]*\})*\}/g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g);
  return [...rules].flatMap(([, selectors = "", body = ""]) => {
    const own = selectors.split(",").map((s) => s.trim()).filter((s) => s && !NOT_HERE.test(s));
    if (!own.length) return [];
    if (own.join() === "h1,h2,h3") own.push("[data-heading]"); // headings inside a section, whatever element they are
    const set = body.replace(/([\d.]+)pt\b/g, "calc($1 * var(--pt))").replace("text-align: left", "text-align: start")
      .replace(/font-family: ('[^']+'), ('[^']+')/, rtl ? "font-family: $2, $1" : "$&"); // the Arabic font leads where the text is Arabic
    return [`${own.map((s) => (s === "body" ? root : `${root} ${s}`)).join(", ")} {${own.includes("body") ? set.replace("margin: 0;", "") : set}}`];
  }).join("\n");
}

/** What the page needs of a theme's exported page. */
export function toLook(html: string, language: string): Look {
  const css = /<style>([\s\S]*?)<\/style>/.exec(html)?.[1] ?? "", find = (rule: RegExp) => rule.exec(css)?.[1];
  const name = new Map<string, string>(); // a colour with two uses keeps the first name
  const colours = ROLES.flatMap(([role, rule]) => { const c = find(rule); if (c && !name.has(c)) name.set(c, role); return c ? [`--p-${role}: ${c};`] : []; });
  const paper = parseInt(find(ROLES[0]![1])?.slice(1) ?? "ffffff", 16);
  const sizes = `--p-side: ${find(/^main \{[^}]*?padding: [\d.]+mm ([\d.]+)mm/m) ?? 22}; --p-h0: ${find(/^header\.cover h1 \{ font-size: ([\d.]+)pt/m) ?? 30}; --p-h1: ${find(/^h2\.sec \{ font-size: ([\d.]+)pt/m) ?? 22}; --p-h2: ${find(/^h3\.sec \{ font-size: ([\d.]+)pt/m) ?? 16};`;
  return {
    css: `.sd-doc { ${colours.join(" ")} --p-accent: ${find(ROLES[3]![1]) ?? "currentColor"}; ${sizes} }\n${scopeCss(css, ".sd-doc", directionFor(language) === "rtl").replace(/#\w{3,8}\b/g, (c) => (name.has(c) ? `var(--p-${name.get(c)})` : c))}`,
    numbered: /<h2 class="sec">1 /.test(html),
    light: ((paper >> 16) & 255) * 0.3 + ((paper >> 8) & 255) * 0.59 + (paper & 255) * 0.11 > 128,
  };
}

const FONTS: { family: string; file: string; italic?: boolean; language?: RegExp }[] = [
  { family: "Noto Serif", file: "NotoSerif[wght].ttf" }, { family: "Noto Serif", file: "NotoSerif-Italic[wght].ttf", italic: true },
  { family: "Noto Sans", file: "NotoSans[wght].ttf" }, { family: "Noto Sans", file: "NotoSans-Italic[wght].ttf", italic: true },
  { family: "Noto Naskh Arabic", file: "NotoNaskhArabic[wght].ttf", language: /^(ar|fa|ur)/ }, { family: "Noto Sans Arabic", file: "NotoSansArabic[wght].ttf", language: /^(ar|fa|ur)/ },
  { family: "Noto Sans Devanagari", file: "NotoSansDevanagari[wght].ttf", language: /^hi/ },
];

/** The look of a theme for a document in this language: undefined while it is on its way, null when it did not come. The
 *  page then has the plain look of `editor.css`. */
export function useLook(themeId: string, language: string): Look | null | undefined {
  const { data, isPending } = useQuery({
    queryKey: ["paper-look", themeId], staleTime: Infinity, placeholderData: keepPreviousData, // any document template has the theme's whole style sheet
    queryFn: async () => unwrap(await (await api()).GET("/api/v1/templates/{template_id}/preview", { params: { path: { template_id: "essay" }, query: { theme_id: themeId } }, parseAs: "text" })) as string,
  });
  return useMemo(() => {
    if (!data) return isPending ? undefined : null;
    const leading = /font-family: '([^']+)', '([^']+)'/g;
    const used = new Set([...data.matchAll(leading)].flatMap((m) => [m[1], m[2], "Noto Sans Devanagari"]));
    loadFonts(FONTS.filter((f) => used.has(f.family) && (!f.language || f.language.test(language))).map((f) => ({ family: f.family, file: f.file, italic: !!f.italic })));
    return toLook(data, language);
  }, [data, isPending, language]);
}

/** The numbers a theme prints before section titles: 1, 1.1, 1.1.1. */
export function sectionNumbers(sections: Pick<Section, "level">[]): string[] {
  const at = [0, 0, 0];
  return sections.map(({ level }) => {
    at[level - 1]! += 1;
    at.fill(0, level);
    return at[0] ? at.filter(Boolean).join(".") : String(at[level - 1]);
  });
}

/** A section's title as plain words. */
export const nameOf = (s: Pick<Section, "title">): string => richToInline(s.title).map((n) => n.text ?? "").join("").trim();

const texts = (b: Block): string[] => (b.type === "bullets" ? b.items : b.type === "image" ? [b.caption ?? ""] : "text" in b ? [b.text] : []);
/** The sources a section cites, in the order they are read. */
export const citedIn = (s: Section): string[] => [s.title, ...s.blocks.flatMap(texts), s.notes ?? ""].flatMap((x) => [...x.matchAll(/\[@cite:([\w-]+)\]/g)].map((m) => m[1]!));

export interface ReferencePart { text: string; kind: "text" | "title" | "label" }
/** The words that the export adds to a document, in the document's language. */
export interface Printed {
  /** What stands in the text for each source: "(Okafor, 2023)" or "[1]", in the document's citation style. */
  cites: Record<string, string>;
  byline: string | null;
  /** The word before the caption of a table. */
  table: string | null;
  references: { title: string; items: ReferencePart[][] } | null;
}

export function toPrinted(html: string, doc: Document): Printed {
  const page = new DOMParser().parseFromString(html, "text/html"), cites: Record<string, string> = {};
  for (const s of doc.sections) {
    const ids = citedIn(s), shown = page.getElementById(`s-${s.id}`)?.querySelectorAll(".cite");
    if (shown?.length === ids.length) ids.forEach((id, i) => { cites[id] ??= shown[i]!.textContent ?? ""; });
  }
  const list = page.querySelector(".references");
  return {
    cites, byline: page.querySelector(".authors")?.textContent ?? null, table: /^[^:]+: /.exec(page.querySelector("caption")?.textContent ?? "")?.[0] ?? null,
    references: list && {
      title: list.querySelector("h2")?.textContent ?? "",
      items: [...list.querySelectorAll("li")].map((li) => [...li.childNodes].map((n) => ({ text: n.textContent ?? "", kind: n.nodeName === "I" || n.nodeName === "EM" ? "title" as const : n.nodeName === "SPAN" ? "label" as const : "text" as const }))),
    },
  };
}

/** The words the export adds to the document as it is saved now. They are asked for again only when something they
 *  depend on was saved. */
export function usePrinted(doc: Document | null): Printed | null {
  const cited = doc?.sections.map(citedIn) ?? [];
  const wanted = !!doc && (cited.some((c) => c.length > 0) || !!doc.authors?.length || doc.sections.some((s) => s.blocks.some((b) => b.type === "table" && b.caption)));
  const { data } = useQuery({
    queryKey: ["paper-words", doc?.id, JSON.stringify([doc?.language, doc?.settings.citationStyle, doc?.authors, cited])], enabled: wanted, staleTime: Infinity, placeholderData: keepPreviousData,
    queryFn: async () => toPrinted(unwrap(await (await api()).GET("/api/v1/documents/{doc_id}/preview", { params: { path: { doc_id: doc!.id } }, parseAs: "text" })) as string, doc!),
  });
  return wanted ? data ?? null : null;
}

/** What stands in the text for every source of the document. Until the export has said it, the first name and the year. */
export function citeLabels(doc: Document, printed: Printed | null): Record<string, string> {
  return Object.fromEntries(doc.bibliography.map((r) => {
    const c = r.csl as { title?: string; author?: { family?: string; literal?: string }[]; issued?: { "date-parts"?: unknown[][] } };
    return [r.id, printed?.cites[r.id] ?? `(${[c.author?.[0]?.family ?? c.author?.[0]?.literal ?? c.title, c.issued?.["date-parts"]?.[0]?.[0]].filter(Boolean).join(", ")})`];
  }));
}
