import { useCallback, useEffect, useState } from "react";
import { normalizeRects, type Rect } from "@/lib/selection";

/** Selected text of the document. The range stays with its words when the document scrolls or changes size. */
export interface Picked { range: Range; text: string }
export interface Box { left: number; top: number; right: number; bottom: number }

/** The words and line ends a range covers, in order. A piece is a text node with the part of it that is selected. */
export function* pieces(range: Range, within: Node): Generator<{ node: Text; from: number; to: number } | "line end"> {
  const walk = document.createTreeWalker(within, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    if (!range.intersectsNode(n)) continue;
    if (n.nodeName === "BR") yield "line end";
    if (!(n instanceof Text)) continue;
    const from = n === range.startContainer ? range.startOffset : 0, to = n === range.endContainer ? range.endOffset : n.length;
    if (to > from) yield { node: n, from, to };
  }
}

/** Where the selected words are on screen, line by line (never the boxes of whole paragraphs). */
export function wordBoxes(range: Range, within: Node = range.commonAncestorContainer): DOMRect[] {
  const out: DOMRect[] = [], one = document.createRange();
  const add = (n: Text, from: number, to: number) => { one.setStart(n, from); one.setEnd(n, to); for (const r of one.getClientRects()) if (r.width > 1 && r.height > 1) out.push(r); };
  if (within instanceof Text) add(within, range.startOffset, range.endOffset);
  else for (const p of pieces(range, within)) if (p !== "line end") add(p.node, p.from, p.to);
  return out;
}

/** Words as one line of text. A word divided at the end of a line keeps its hyphen, but no gap. */
const oneLine = (s: string) => s.replace(/(\p{L}-)\s*\n\s*/gu, "$1").replace(/\s+/g, " ").trim();

/** Selected words as sentences: the lines and pages of a drawn document run on, the paragraphs of a text stay apart. */
function textOf(range: Range, root: HTMLElement): string {
  const top = range.commonAncestorContainer;
  let out = "", place: Element | null = null;
  for (const p of pieces(range, root.contains(top) ? (top instanceof Text ? top.parentNode! : top) : root)) {
    if (p === "line end") { out += "\n"; continue; }
    const own = p.node.parentElement!.closest("p, h2, h3, h4, h5, h6, td, [data-page]");
    if (place && own !== place) out += own?.matches("[data-page]") ? "\n" : own?.parentElement === place.parentElement && own?.matches("td") ? " | " : "\n\n";
    place = own;
    out += p.node.data.slice(p.from, p.to);
  }
  return out.split(/\n\s*\n/).map(oneLine).filter(Boolean).join("\n\n");
}

/** The selection as highlights: one for each page it touches, with its words as one line of text. */
export function byPage(range: Range, root: HTMLElement): { page: number; rects: Rect[]; quote: string }[] {
  return [...root.querySelectorAll<HTMLElement>("[data-page]")].flatMap((sheet) => {
    const words = sheet.querySelector(".textLayer");
    if (!words || !range.intersectsNode(words)) return [];
    let quote = "";
    for (const p of pieces(range, words)) quote += p === "line end" ? "\n" : p.node.data.slice(p.from, p.to);
    quote = oneLine(quote);
    return quote ? [{ page: Number(sheet.dataset.page), rects: normalizeRects(wordBoxes(range, words), sheet.getBoundingClientRect()), quote }] : [];
  });
}

const AWAY = 8;
/** A place for the tools next to the selected words that covers none of them and stays on the desk; null when there is none. */
export function placeTools(words: Box[], tools: { w: number; h: number }, desk: Box): { left: number; top: number } | null {
  const seen = words.filter((r) => r.bottom > desk.top && r.top < desk.bottom), first = seen[0], last = seen[seen.length - 1];
  if (!first || !last) return null;
  const high = Math.min(...seen.map((r) => r.top)), low = Math.max(...seen.map((r) => r.bottom));
  const over = (r: Box, top: number) => ({ left: (r.left + r.right - tools.w) / 2, top });
  const tries = [over(first, first.top - tools.h - AWAY), over(last, last.bottom + AWAY), over(first, high - tools.h - AWAY), over(last, low + AWAY)];
  if (low - high > 140) tries.unshift(tries[1]!); // after a long selection the pointer is at its end
  for (const t of tries) {
    const left = Math.max(desk.left + AWAY, Math.min(t.left, desk.right - tools.w - AWAY)), right = left + tools.w, bottom = t.top + tools.h;
    if (t.top < desk.top + AWAY || bottom > desk.bottom - AWAY) continue;
    if (!seen.some((r) => r.left < right && r.right > left && r.top < bottom && r.bottom > t.top)) return { left, top: t.top };
  }
  return null;
}

/** What is selected in the document, once the selection is made: when the mouse button is up, or the keys rest. */
export function usePicked(root: HTMLElement | null): [Picked | null, () => void] {
  const [picked, setPicked] = useState<Picked | null>(null);
  useEffect(() => {
    let down = false, timer = 0;
    const read = () => {
      const s = window.getSelection();
      if (!s || s.isCollapsed || !s.rangeCount || !root?.contains(s.anchorNode)) { setPicked(null); return; }
      const range = s.getRangeAt(0).cloneRange(); // the mouse may have been let go beside the document
      if (!root.contains(range.startContainer)) range.setStart(root, 0);
      if (!root.contains(range.endContainer)) range.setEnd(root, root.childNodes.length);
      const text = textOf(range, root);
      setPicked(text ? { range, text } : null);
    };
    const soon = (ms: number) => { window.clearTimeout(timer); timer = window.setTimeout(read, ms); };
    const press = (e: MouseEvent) => { if (e.button === 0 && root?.contains(e.target as Node)) { down = true; setPicked(null); } };
    const release = (e: Event) => { if (down || root?.contains(e.target as Node)) soon(0); down = false; };
    // the tools take the keyboard, not the selection
    const change = () => { if (!down && !document.activeElement?.closest("[data-selection-tools]")) soon(180); };
    // dragging selected words away ends without a mouseup
    document.addEventListener("mousedown", press); document.addEventListener("mouseup", release); document.addEventListener("dragend", release); document.addEventListener("selectionchange", change);
    return () => { window.clearTimeout(timer); document.removeEventListener("mousedown", press); document.removeEventListener("mouseup", release); document.removeEventListener("dragend", release); document.removeEventListener("selectionchange", change); };
  }, [root]);
  return [picked, useCallback(() => { window.getSelection()?.removeAllRanges(); setPicked(null); }, [])];
}
