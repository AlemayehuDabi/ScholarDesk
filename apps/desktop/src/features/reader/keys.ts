import type { KeyboardEvent } from "react";
import { pieces } from "./selection";

/* Selecting with the keyboard, a word or a line at a time. The browser's own steps (Selection.modify) lose their way
   between the separate pieces of text a drawn page is made of, and differ from one engine to the next. */

interface Word { node: Text; from: number; to: number }

const splitter = new Intl.Segmenter(undefined, { granularity: "word" }), known = new WeakMap<Text, { text: string; words: Word[] }>();
function wordsIn(node: Text): Word[] {
  const had = known.get(node);
  if (had?.text === node.data) return had.words;
  const words = [...splitter.segment(node.data)].filter((x) => x.isWordLike).map((x) => ({ node, from: x.index, to: x.index + x.segment.length }));
  known.set(node, { text: node.data, words });
  return words;
}

/** The first word that ends after a place in the text, or the last one that starts before it. */
function wordAt(desk: Node, node: Text, at: number, back: boolean): Word | null {
  const walk = document.createTreeWalker(desk, NodeFilter.SHOW_TEXT);
  walk.currentNode = node;
  for (let n: Node | null = node; n; n = back ? walk.previousNode() : walk.nextNode()) {
    const all = wordsIn(n as Text), fits = n !== node ? all : all.filter((w) => (back ? w.from < at : w.to > at)), found = fits[back ? fits.length - 1 : 0];
    if (found) return found;
  }
  return null;
}
const step = (desk: Node, w: Word, back: boolean) => wordAt(desk, w.node, back ? w.from : w.to, back);

function boxOf(w: Word): DOMRect {
  const r = document.createRange();
  r.setStart(w.node, w.from); r.setEnd(w.node, w.to);
  return r.getBoundingClientRect();
}
const sameLine = (a: DOMRect, b: DOMRect) => Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.4 * Math.min(a.height, b.height);
const middle = (r: DOMRect) => (r.left + r.right) / 2;

/** The word on the next line, or on the one before, that stands nearest under or over this one. */
function across(desk: Node, w: Word, back: boolean): Word | null {
  const here = boxOf(w);
  let line: DOMRect | null = null, best: Word | null = null, gap = Infinity;
  for (let n = step(desk, w, back), i = 0; n && i < 400; n = step(desk, n, back), i++) {
    const r = boxOf(n), off = Math.abs(middle(r) - middle(here));
    if (!line && sameLine(r, here)) continue;
    line ??= r;
    if (!sameLine(r, line)) break;
    if (off < gap) { gap = off; best = n; }
  }
  return best;
}

/** The word where the selection began and the one it reaches to. */
function ends(desk: HTMLElement, s: Selection): [Word, Word] | null {
  if (s.isCollapsed || !desk.contains(s.anchorNode) || !desk.contains(s.focusNode)) return null;
  const r = s.getRangeAt(0), top = r.commonAncestorContainer, all = [...pieces(r, top instanceof Text ? top.parentNode! : top)].filter((p) => p !== "line end"), a = all[0], b = all[all.length - 1];
  const first = a && wordAt(desk, a.node, a.from, false), last = b && wordAt(desk, b.node, b.to, true);
  if (!first || !last) return null;
  return s.focusNode === r.startContainer && s.focusOffset === r.startOffset ? [last, first] : [first, last];
}
const isBefore = (a: Word, b: Word) => (a.node === b.node ? a.from < b.from : !!(a.node.compareDocumentPosition(b.node) & Node.DOCUMENT_POSITION_FOLLOWING));

function firstOnScreen(desk: HTMLElement): Word | null {
  const top = desk.getBoundingClientRect().top, walk = document.createTreeWalker(desk, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) { const w = wordsIn(n as Text).find((x) => boxOf(x).top >= top); if (w) return w; }
  return null;
}

/** What the keys selected last (anchor and focus). */
let mine: [Node | null, number, Node | null, number] | null = null;
const isMine = (s: Selection) => !!mine && s.anchorNode === mine[0] && s.anchorOffset === mine[1] && s.focusNode === mine[2] && s.focusOffset === mine[3];

/** Shift and the arrow keys select from the first word on screen on: by words to the side, by lines up and down. With
 *  words selected this way, the arrow keys alone take the next word or line instead. Otherwise they scroll, as always,
 *  also when the mouse selected something. */
export function selectWithKeys(e: KeyboardEvent<HTMLElement>): void {
  const desk = e.currentTarget, s = window.getSelection(), line = e.key === "ArrowDown" || e.key === "ArrowUp";
  if (!s || !(line || e.key === "ArrowRight" || e.key === "ArrowLeft") || (!e.shiftKey && (e.altKey || e.ctrlKey || e.metaKey))) return;
  if (!e.shiftKey && !isMine(s)) return;
  const now = ends(desk, s);
  if (!now && !e.shiftKey) return;
  e.preventDefault();
  let from: Word, to: Word | null;
  if (!now) { to = firstOnScreen(desk); if (!to) return; from = to; }
  else {
    const [began, end] = now, rtl = getComputedStyle(end.node.parentElement!).direction === "rtl", back = e.key === "ArrowUp" || e.key === (rtl ? "ArrowRight" : "ArrowLeft");
    const at = e.shiftKey || (began === end) ? end : isBefore(began, end) === back ? began : end;
    to = line ? across(desk, at, back) : step(desk, at, back);
    if (!to) return;
    from = e.shiftKey ? began : to;
  }
  if (isBefore(to, from)) s.setBaseAndExtent(from.node, from.to, to.node, to.from); else s.setBaseAndExtent(from.node, from.from, to.node, to.to);
  mine = [s.anchorNode, s.anchorOffset, s.focusNode, s.focusOffset];
  // keep the word it reaches to in view
  const r = boxOf(to), d = desk.getBoundingClientRect(), room = 56;
  if (r.top < d.top + room) desk.scrollTop += r.top - d.top - room; else if (r.bottom > d.bottom - room) desk.scrollTop += r.bottom - d.bottom + room;
  if (r.left < d.left) desk.scrollLeft += r.left - d.left - room; else if (r.right > d.right) desk.scrollLeft += r.right - d.right + room;
}
