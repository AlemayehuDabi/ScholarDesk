import type { Editor } from "@tiptap/core";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import { blockToNode, emptyBlock } from "./convert";
import type { BlockType } from "@/lib/document";

export interface SlashItem { id: string; labelKey: string; keywords: string; run: (editor: Editor) => void }

const insert = (type: BlockType, patch?: Record<string, unknown>) => (editor: Editor) =>
  editor.chain().focus().insertContent(blockToNode({ ...emptyBlock(type), ...(patch ?? {}) } as never)).run();

/** Everything reachable with "/" in the editor. A registry-style list: adding a command is adding an item. */
export const SLASH_ITEMS: SlashItem[] = [
  { id: "h1", labelKey: "slash.heading1", keywords: "heading title h1", run: (e) => e.chain().focus().setNode("heading", { level: 1 }).run() },
  { id: "h2", labelKey: "slash.heading2", keywords: "heading h2", run: (e) => e.chain().focus().setNode("heading", { level: 2 }).run() },
  { id: "h3", labelKey: "slash.heading3", keywords: "heading h3", run: (e) => e.chain().focus().setNode("heading", { level: 3 }).run() },
  { id: "bullets", labelKey: "slash.bullets", keywords: "list bullet ul", run: (e) => e.chain().focus().toggleBulletList().run() },
  { id: "numbered", labelKey: "slash.numbered", keywords: "list numbered ol", run: (e) => e.chain().focus().toggleOrderedList().run() },
  { id: "quote", labelKey: "slash.quote", keywords: "quote blockquote", run: (e) => e.chain().focus().toggleBlockquote().run() },
  { id: "callout", labelKey: "slash.callout", keywords: "callout note info tip warning", run: insert("callout", { text: "" }) },
  { id: "table", labelKey: "slash.table", keywords: "table grid", run: insert("table") },
  { id: "chart", labelKey: "slash.chart", keywords: "chart graph plot bar line pie", run: insert("chart") },
  { id: "equation", labelKey: "slash.equation", keywords: "equation math latex formula", run: insert("equation") },
  { id: "diagram", labelKey: "slash.diagram", keywords: "diagram flowchart mermaid", run: insert("diagram") },
  { id: "pagebreak", labelKey: "slash.pageBreak", keywords: "page break divider", run: insert("page_break") },
];

interface State { query: string; from: number; to: number; x: number; y: number }

/** The "/" menu: opens when the current empty-ish paragraph starts with "/". */
export function SlashMenu({ editor, items = SLASH_ITEMS }: { editor: Editor | null; items?: SlashItem[] }) {
  const { t } = useTranslation("create");
  const [state, setState] = useState<State | null>(null);
  const [index, setIndex] = useState(0);

  const refresh = useCallback(() => {
    if (!editor || !editor.isEditable) return setState(null);
    const { $from, empty } = editor.state.selection;
    const text = $from.parent.textContent;
    if (!empty || $from.parent.type.name !== "paragraph" || !/^\/[\w ]{0,20}$/.test(text)) return setState(null);
    let x = 0, y = 0;
    try { const c = editor.view.coordsAtPos($from.pos); x = c.left; y = c.bottom; } catch { /* no layout (tests) */ }
    setState({ query: text.slice(1).toLowerCase().trim(), from: $from.start(), to: $from.end(), x, y });
  }, [editor]);

  useEffect(() => {
    if (!editor) return;
    editor.on("update", refresh);
    editor.on("selectionUpdate", refresh);
    return () => { editor.off("update", refresh); editor.off("selectionUpdate", refresh); };
  }, [editor, refresh]);

  const filtered = useMemo(() => {
    if (!state) return [];
    const q = state.query;
    return items.filter((i) => !q || i.keywords.includes(q) || t(i.labelKey).toLowerCase().includes(q));
  }, [state, items, t]);

  const run = useCallback((item: SlashItem) => {
    if (!editor || !state) return;
    editor.chain().focus().deleteRange({ from: state.from, to: state.to }).run(); // remove the "/query" text first
    item.run(editor);
    setState(null);
  }, [editor, state]);

  useEffect(() => { setIndex(0); }, [state?.query]);
  useEffect(() => {
    if (!editor || !state) return;
    const dom = editor.view.dom;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowDown") { e.preventDefault(); setIndex((i) => (i + 1) % Math.max(filtered.length, 1)); }
      else if (e.key === "ArrowUp") { e.preventDefault(); setIndex((i) => (i - 1 + filtered.length) % Math.max(filtered.length, 1)); }
      else if (e.key === "Enter" && filtered[index]) { e.preventDefault(); e.stopPropagation(); run(filtered[index]!); }
      else if (e.key === "Escape") { setState(null); }
    };
    dom.addEventListener("keydown", onKey, true);
    return () => dom.removeEventListener("keydown", onKey, true);
  }, [editor, state, filtered, index, run]);

  if (!state || filtered.length === 0) return null;
  return (
    <div role="listbox" aria-label={t("slash.title")} className="fixed z-50 max-h-72 w-64 overflow-y-auto rounded-lg border border-border bg-surface p-1 shadow-lg" style={{ left: state.x, top: state.y + 6 }}>
      {filtered.map((item, i) => (
        <button key={item.id} type="button" role="option" aria-selected={i === index} onMouseDown={(e) => { e.preventDefault(); run(item); }} className={cn("block w-full rounded px-3 py-1.5 text-start text-sm", i === index ? "bg-surface-2" : "hover:bg-surface-2")}>
          {t(item.labelKey)}
        </button>
      ))}
    </div>
  );
}
