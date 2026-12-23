import type { Proposal } from "@/features/refine/types";
import type { TFunction } from "i18next";
import { newId, type Block, type Section, type SlideLayout } from "@/lib/document";
import type { TextKind } from "./text";

export const LAYOUTS: SlideLayout[] = [
  "title", "title_bullets", "agenda", "section_header", "two_column", "image_text", "image_full", "gallery", "chart", "table",
  "big_number", "kpis", "steps", "cards", "timeline", "quote", "statement", "closing",
];

export const newSlide = (): Section => ({ id: newId(), title: "", level: 1, layout: "title_bullets", blocks: [], notes: null, status: "outline", intent: "" });
/** A copy of a slide with fresh ids (section and blocks), since ids must stay unique in a document. */
export const copySlide = (s: Section): Section => ({ ...s, id: newId(), blocks: s.blocks.map((b) => ({ ...b, id: newId() })) });

/** An empty line of one kind, ready to be typed in. */
export function blankText(kind: TextKind): Block {
  const id = newId();
  switch (kind) {
    case "heading": return { id, type: "heading", level: 2, text: "" };
    case "bullets": case "numbered": return { id, type: "bullets", ordered: kind === "numbered", items: [""] };
    case "quote": return { id, type: "quote", text: "" };
    case "callout": return { id, type: "callout", variant: "info", text: "" };
    case "equation": return { id, type: "equation", latex: "" };
    case "diagram": return { id, type: "diagram", mermaid: "" };
    case "paragraph": return { id, type: "paragraph", text: "" };
  }
}

/** A table and a chart to start from, in the interface language. The chart has numbers, so there is something to see. */
export const newTable = (): Extract<Block, { type: "table" }> => ({ id: newId(), type: "table", caption: null, header: ["", "", ""], rows: [["", "", ""], ["", "", ""]] });
export const newChart = (t: TFunction<"create">): Extract<Block, { type: "chart" }> => ({
  id: newId(), type: "chart", caption: null,
  chart: { type: "bar", title: null, xLabel: null, yLabel: null, categories: [1, 2, 3].map((n) => t("slide.category", { n })), series: [{ name: t("slide.series", { n: 1 }), values: [3, 5, 4] }] },
});

/** What the user types on a slide with no brief is the slide, so it counts as written. A planned slide keeps its status
 *  when only its title or notes change, and the AI still writes it. */
export const typed = (before: Section, next: Section): Section =>
  ({ ...next, status: next.blocks !== before.blocks || !before.intent ? "done" : next.status });

/** Planned or named, but still empty: what "Write" writes. */
export const unwritten = (s: Section): boolean => s.status === "outline" && (!!s.intent || !!s.title.trim());

/** The slides with a suggested change on them, before it is accepted. */
export function withChanges(sections: Section[], p: Proposal): Section[] {
  const after = new Map(p.changes.map((c) => [c.blockId, c.after]));
  return sections.map((s) => (s.id === p.selection.sectionId ? { ...s, blocks: s.blocks.flatMap((b) => after.get(b.id) ?? [b]) } : s));
}
