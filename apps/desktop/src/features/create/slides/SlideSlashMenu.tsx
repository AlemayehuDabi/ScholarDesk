import type { Editor } from "@tiptap/core";
import { BarChart3, FileSpreadsheet, Heading2, Image, Info, List, ListOrdered, Pilcrow, Quote, Sigma, Table, Workflow, type LucideIcon } from "lucide-react";
import { useMemo, useRef } from "react";
import { SlashMenu, type SlashItem } from "@/editor/SlashMenu";
import { setKind, type TextKind } from "./text";

/** What can be put on a slide next to its text. */
export type InsertKind = "table" | "chart" | "picture" | "data";

export const KIND_ICONS: Record<TextKind, LucideIcon> = { paragraph: Pilcrow, heading: Heading2, bullets: List, numbered: ListOrdered, quote: Quote, callout: Info, equation: Sigma, diagram: Workflow };
/** The names are the "/" menu's own, so a kind of text is called the same everywhere. */
export const KIND_LABELS: Record<TextKind, string> = { paragraph: "slash.text", heading: "slash.heading", bullets: "slash.bullets", numbered: "slash.numbered", quote: "slash.quote", callout: "slash.callout", equation: "slash.equation", diagram: "slash.diagram" };
const KEYWORDS: Record<TextKind, string> = { paragraph: "text paragraph", heading: "heading title h", bullets: "list bullet ul", numbered: "list numbered ol", quote: "quote", callout: "callout note info tip", equation: "equation math latex formula", diagram: "diagram flowchart mermaid" };

const INSERTS: { id: InsertKind; icon: LucideIcon; labelKey: string; keywords: string }[] = [
  { id: "table", icon: Table, labelKey: "slash.table", keywords: "table grid" },
  { id: "chart", icon: BarChart3, labelKey: "slash.chart", keywords: "chart graph plot bar line pie" },
  { id: "picture", icon: Image, labelKey: "slash.picture", keywords: "picture image photo" },
  { id: "data", icon: FileSpreadsheet, labelKey: "editor.insertData", keywords: "data spreadsheet csv excel" },
];

/** The "/" menu on a slide: turn this line into something else, or put something next to the text. */
export function SlideSlashMenu({ editor, onInsert }: { editor: Editor | null; onInsert: (kind: InsertKind) => void }) {
  const insert = useRef(onInsert);
  insert.current = onInsert;
  const items = useMemo((): SlashItem[] => [
    ...(Object.keys(KIND_ICONS) as TextKind[]).map((k): SlashItem => ({ id: k, group: "text", icon: KIND_ICONS[k], labelKey: KIND_LABELS[k], keywords: KEYWORDS[k], run: (e) => setKind(e, k) })),
    ...INSERTS.map((i): SlashItem => ({ ...i, group: "insert", run: () => insert.current(i.id) })),
  ], []);
  return <SlashMenu editor={editor} items={items} />;
}
