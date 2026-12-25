import type { Document, Section } from "@/lib/document";
import { blockPairs, common, linePairs, type LinePair } from "@/features/refine/lines";

export type SlideChange = "added" | "removed" | "changed" | "moved" | "same";
/** One slide in both decks: its place in each (from 0, or -1), and what happened to it. */
export interface ComparedSlide { id: string; what: SlideChange; before: number; after: number }

const text = (s: Section) => JSON.stringify([s.title, s.layout, s.notes ?? "", s.blocks]);

/** Slides in the order of the newer deck, with the ones that are gone where they used to be. */
export function compareDecks(a: Document, b: Document): ComparedSlide[] {
  const was = a.sections.map((s) => s.id), now = b.sections.map((s) => s.id);
  const both = was.filter((id) => now.includes(id)), order = now.filter((id) => was.includes(id));
  const still = new Set(common(both, order).map(([i]) => both[i]));
  const out: ComparedSlide[] = now.map((id, after) => {
    const before = was.indexOf(id);
    const what = before < 0 ? "added" : text(a.sections[before]!) !== text(b.sections[after]!) ? "changed" : still.has(id) ? "same" : "moved";
    return { id, what, before, after };
  });
  was.forEach((id, before) => {
    if (now.includes(id)) return;
    // after the slide it used to follow, which is already in the list
    out.splice(before ? out.findIndex((x) => x.id === was[before - 1]) + 1 : 0, 0, { id, what: "removed", before, after: -1 });
  });
  return out;
}

/** The words of one slide that differ: its title and text, and its notes. */
export function slidePairs(a: Section, b: Section): { text: LinePair[]; notes: LinePair[] } {
  const notes = (s: Section) => (s.notes ?? "").split("\n").map((x) => x.trim()).filter(Boolean);
  return { text: [...linePairs([a.title], [b.title]), ...blockPairs(a.blocks, b.blocks)], notes: linePairs(notes(a), notes(b)) };
}
