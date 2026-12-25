/** Finds the parts of a drawn slide that can be clicked, and where they are (D-028). Positions are percentages of the
 *  slide and sizes are shares of its width (cqw), so they hold at any window size. */
import type { Section } from "@/lib/document";
import { blockOf, fieldFor, type Field } from "./fields";

export interface Rect { x: number; y: number; w: number; h: number }
export interface Part {
  key: string;
  /** Text to edit, or a chart, table or picture to select, or the empty place of a picture. */
  field: Field | null;
  block: string | null;
  kind: "text" | "chart" | "picture" | "table" | "cell" | "noPicture";
  /** Where a click counts, and the text itself (the outline is drawn there). */
  box: Rect;
  hull: Rect;
  text: string;
  empty: boolean;
  look: Look;
}
/** How a piece of text is set. */
export interface Look { size: number; line: number; color: string; align: string; family: string; weight: string; italic: boolean; caps: boolean }

const role = (el: Element): string => [...el.classList].find((c) => c.startsWith("r-"))?.slice(2) ?? "";

export function lookOf(el: Element, slideWidth: number): Look {
  const cs = getComputedStyle(el);
  const px = parseFloat(cs.fontSize) || 16, line = parseFloat(cs.lineHeight);
  return {
    size: slideWidth ? (px / slideWidth) * 100 : 2, line: Number.isFinite(line) ? line / px : 1.3, color: cs.color, align: cs.textAlign,
    family: cs.fontFamily, weight: cs.fontWeight, italic: cs.fontStyle === "italic", caps: cs.textTransform === "uppercase",
  };
}

export function rectIn(slide: DOMRect, r: DOMRect): Rect {
  const w = slide.width || 1, h = slide.height || 1;
  return { x: ((r.left - slide.left) / w) * 100, y: ((r.top - slide.top) / h) * 100, w: (r.width / w) * 100, h: (r.height / h) * 100 };
}
const union = (a: Rect, b: Rect): Rect => {
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
};

/** Every part of the drawing that can be edited, in the order it is drawn (which is reading order). */
export function findParts(root: ParentNode, s: Section): Part[] {
  const slide = root.querySelector<HTMLElement>(".slide");
  if (!slide) return [];
  const frame = slide.getBoundingClientRect();
  const at = (el: Element) => rectIn(frame, el.getBoundingClientRect());
  const out: Part[] = [];
  const add = (el: Element, part: Omit<Part, "look" | "text" | "empty"> & { text?: string }) => {
    const text = (part.text ?? el.textContent ?? "").replace(/\u200b/g, "").trim();
    const twins = out.filter((p) => p.key === part.key || p.key.startsWith(`${part.key}#`)).length; // empty picture places share a mark
    out.push({ ...part, key: twins ? `${part.key}#${twins}` : part.key, text, empty: !text, look: lookOf(el, frame.width) });
  };
  for (const el of slide.querySelectorAll<HTMLElement>(".el")) {
    if (el.matches(".chart, .pic")) {
      const id = el.dataset.ref ?? "", r = at(el);
      const known = s.blocks.some((b) => b.id === id);
      if (known || id === "picture") add(el, { key: id, field: null, block: known ? id : null, kind: known ? (el.matches(".chart") ? "chart" : "picture") : "noPicture", box: r, hull: r, text: el.getAttribute("aria-label") ?? el.querySelector("img")?.alt ?? "" });
    } else if (el.matches("table")) {
      const id = el.dataset.ref ?? "", r = at(el);
      add(el, { key: id, field: null, block: id, kind: "table", box: r, hull: r });
      for (const cell of el.querySelectorAll<HTMLElement>("[data-ref]")) {
        const [, row, col] = (cell.dataset.ref ?? "").split(".").map(Number), c = at(cell);
        add(cell, { key: cell.dataset.ref ?? "", field: { kind: "cell", id, row: row ?? 0, col: col ?? 0 }, block: id, kind: "cell", box: c, hull: c });
      }
    } else if (el.matches(".tx")) {
      const lines = [...el.querySelectorAll<HTMLElement>("[data-ref]")];
      const refs = [...(el.dataset.ref ? [el.dataset.ref] : []), ...lines.map((l) => l.dataset.ref ?? "")];
      if (refs.length === 0) continue;
      const kind = role(el);
      const box = at(el);
      if (el.dataset.ref === "body" || ["lead", "body"].includes(kind) || (kind === "caption" && lines.length > 1)) {
        const field = fieldFor(s, kind, refs.at(-1) ?? "", refs);
        if (!field) continue;
        const hull = lines.length ? lines.map(at).reduce(union) : { ...box, h: 0 };
        add(lines[0] ?? el, { key: field.kind === "blocks" ? `text:${lines[0]?.dataset.ref ?? "body"}` : field.kind, field, block: blockOf(field, s)?.id ?? null, kind: "text", box, hull, text: lines.map((l) => l.textContent).join(" ") });
      } else {
        for (const l of lines) {
          const field = fieldFor(s, kind, l.dataset.ref ?? "", refs);
          if (!field) continue;
          const r = at(l);
          add(l, { key: l.dataset.ref ?? "", field, block: blockOf(field, s)?.id ?? null, kind: "text", box: r.h ? r : box, hull: r.h ? r : box, text: l.textContent === "—" ? "" : undefined }); // a dash stands for a number that is not there yet
        }
      }
    }
  }
  return out;
}

/** Words to point at on the slide: in which block (and which of its items). */
export interface Mark { block: string; index: number | null; text: string }

/** Where those words are drawn: one box per line they run over. */
export function findMarks(root: ParentNode, marks: Mark[]): Rect[] {
  const slide = root.querySelector<HTMLElement>(".slide");
  if (!slide || !marks.length || !("getClientRects" in Range.prototype)) return [];
  const frame = slide.getBoundingClientRect();
  return marks.flatMap((m) => {
    const ref = m.index === null ? m.block : `${m.block}.${m.index}`, want = m.text.replace(/\*\*|\*|`/g, "");
    for (const el of slide.querySelectorAll<HTMLElement>("[data-ref]")) {
      if (el.dataset.ref !== ref && !el.dataset.ref?.startsWith(`${ref}.`)) continue;
      const at = (el.textContent ?? "").indexOf(want);
      if (at < 0 || !want) continue;
      const range = document.createRange(), walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      let seen = 0, begun = false;
      for (let n = walk.nextNode(); n; n = walk.nextNode()) {
        const len = n.textContent?.length ?? 0;
        if (!begun && at < seen + len) { range.setStart(n, at - seen); begun = true; }
        if (begun && at + want.length <= seen + len) { range.setEnd(n, at + want.length - seen); break; }
        seen += len;
      }
      return [...range.getClientRects()].filter((r) => r.width > 0).map((r) => rectIn(frame, r));
    }
    return [];
  });
}
