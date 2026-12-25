import { loadFonts } from "../slides/drawing";

const MM = 96 / 25.4; // CSS pixels
/** The width of an A4 page in CSS pixels. A page is laid out at this size and then scaled, so it breaks its lines at the
 *  same words at every size. */
export const PAGE_WIDTH = 210 * MM;
/** A page to choose by is small: the same text on a smaller sheet with narrow margins, so that it can be read. */
export const CLOSE_WIDTH = 144 * MM;
export const CLOSE = ".sheet, main { width: 144mm; height: 192mm; } main { padding: 12mm 12mm 0; column-width: auto; }";

/** A written document as its web export draws it, ready for `PageFrame`. */
export interface Sheet { css: string; html: string; lang: string; rtl: boolean }

const FONTS: Record<string, string> = {
  "Noto Sans": "NotoSans[wght].ttf", "Noto Serif": "NotoSerif[wght].ttf",
  "Noto Sans Arabic": "NotoSansArabic[wght].ttf", "Noto Naskh Arabic": "NotoNaskhArabic[wght].ttf",
};

/** Turns the export's web page into sheets of paper. The browser itself cuts it: every page is one column of the text, with
 *  the theme's margins between them. `covers` says what each empty section of a template is for; `start` drops what the
 *  first page cannot hold anyway. */
export function toSheet(html: string, { covers, start }: { covers?: readonly string[]; start?: boolean } = {}): Sheet {
  const doc = new DOMParser().parseFromString(html, "text/html"), main = doc.querySelector("main");
  if (!main) throw new Error("There is no page in this answer");
  // a picture of a text never holds anything that can run
  main.querySelectorAll("script, iframe, object, embed, link, base, form").forEach((el) => el.remove());
  main.querySelectorAll("*").forEach((el) => el.getAttributeNames().forEach((n) => { if (n.startsWith("on")) el.removeAttribute(n); }));
  if (covers) main.querySelectorAll(":scope > section").forEach((s, i) => { if (s.childElementCount < 2 && covers[i]) s.append(Object.assign(doc.createElement("p"), { textContent: covers[i] })); });
  if (start) {
    let room = 6000; // characters: about two full pages
    main.querySelectorAll(":scope > section > *").forEach((el) => { if (room < 0) el.remove(); else room -= el.textContent?.length ?? 0; });
  }
  const theme = [...doc.querySelectorAll("style")].map((s) => s.textContent ?? "").join("\n");
  loadFonts(Object.entries(FONTS).filter(([family]) => theme.includes(`font-family: '${family}'`)).map(([family, file]) => ({ family, file, italic: false })));
  const side = /main \{[^}]*?padding: [\d.]+mm ([\d.]+)mm/.exec(theme)?.[1] ?? "22";
  const paper = `
.sheet { position: absolute; top: 0; left: 0; width: 210mm; height: 297mm; overflow: hidden; transform-origin: 0 0; transform: scale(var(--k, 0)); }
main { width: 210mm; max-width: none; height: 297mm; margin: 0; column-width: calc(210mm - 2 * ${side}mm); column-gap: calc(2 * ${side}mm); column-fill: auto; overflow-wrap: break-word; }
h1, h2, h3, h4, caption { break-after: avoid; }
table, figure, li, blockquote, .callout { break-inside: avoid; }`;
  return {
    // the export styles its own window; here the sheet stands for it
    css: theme.replace(/(^|[\s,}])body(?=[\s.{,])/g, "$1.sheet").replace(/:root/g, ":host") + paper,
    html: main.outerHTML, lang: doc.documentElement.lang, rtl: doc.documentElement.dir === "rtl",
  };
}

/** The same pages under another title. */
export function titled(sheet: Sheet, title: string): Sheet {
  const text = Object.assign(document.createElement("i"), { textContent: title }).innerHTML;
  return { ...sheet, html: sheet.html.replace(/(<header class="cover"><h1>)[^<]*/, (_, before: string) => before + text) };
}
