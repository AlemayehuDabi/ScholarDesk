import type { Editor } from "@tiptap/core";
import { BarChart3, Heading1, Heading2, Heading3, Info, List, ListOrdered, Quote, Scissors, Sigma, Table, Workflow, type LucideIcon } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import { blockToNode, emptyBlock } from "./convert";
import type { BlockType } from "@/lib/document";

export interface SlashItem { id: string; group: "text" | "insert"; icon: LucideIcon; labelKey: string; keywords: string; run: (editor: Editor) => void }

const insert = (type: BlockType, patch?: Record<string, unknown>) => (editor: Editor) =>
  editor.chain().focus().insertContent(blockToNode({ ...emptyBlock(type), ...(patch ?? {}) } as never)).run();

/** Everything reachable with "/" in the document editor. A registry-style list: adding a command is adding an item. */
export const SLASH_ITEMS: SlashItem[] = [
  { id: "h1", group: "text", icon: Heading1, labelKey: "slash.heading1", keywords: "heading title h1", run: (e) => e.chain().focus().setNode("heading", { level: 1 }).run() },
  { id: "h2", group: "text", icon: Heading2, labelKey: "slash.heading2", keywords: "heading h2", run: (e) => e.chain().focus().setNode("heading", { level: 2 }).run() },
  { id: "h3", group: "text", icon: Heading3, labelKey: "slash.heading3", keywords: "heading h3", run: (e) => e.chain().focus().setNode("heading", { level: 3 }).run() },
  { id: "bullets", group: "text", icon: List, labelKey: "slash.bullets", keywords: "list bullet ul", run: (e) => e.chain().focus().toggleBulletList().run() },
  { id: "numbered", group: "text", icon: ListOrdered, labelKey: "slash.numbered", keywords: "list numbered ol", run: (e) => e.chain().focus().toggleOrderedList().run() },
  { id: "quote", group: "text", icon: Quote, labelKey: "slash.quote", keywords: "quote blockquote", run: (e) => e.chain().focus().toggleBlockquote().run() },
  { id: "callout", group: "text", icon: Info, labelKey: "slash.callout", keywords: "callout note info tip warning", run: insert("callout", { text: "" }) },
  { id: "table", group: "insert", icon: Table, labelKey: "slash.table", keywords: "table grid", run: insert("table") },
  { id: "chart", group: "insert", icon: BarChart3, labelKey: "slash.chart", keywords: "chart graph plot bar line pie", run: insert("chart") },
  { id: "equation", group: "insert", icon: Sigma, labelKey: "slash.equation", keywords: "equation math latex formula", run: insert("equation") },
  { id: "diagram", group: "insert", icon: Workflow, labelKey: "slash.diagram", keywords: "diagram flowchart mermaid", run: insert("diagram") },
  { id: "pagebreak", group: "insert", icon: Scissors, labelKey: "slash.pageBreak", keywords: "page break divider", run: insert("page_break") },
];

interface State { query: string; from: number; to: number; x: number; top: number; bottom: number }
const EDGE = 8, WIDTH = 248;

/** The "/" menu: opens when the current line starts with "/", filters while typing, and always fits in the window. */
export function SlashMenu({ editor, items = SLASH_ITEMS }: { editor: Editor | null; items?: SlashItem[] }) {
  const { t } = useTranslation("create");
  const [state, setState] = useState<State | null>(null);
  const [index, setIndex] = useState(0);
  const [height, setHeight] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const closed = useRef<string | null>(null); // the line the user closed the menu on with Escape

  const refresh = useCallback(() => {
    if (!editor || !editor.isEditable) return setState(null);
    const { $from, empty } = editor.state.selection;
    const text = $from.parent.textContent;
    if (!empty || $from.parent.type.name !== "paragraph" || !/^\/[^/]{0,24}$/.test(text)) { closed.current = null; return setState(null); }
    if (closed.current !== null && text.startsWith(closed.current)) return;
    let x = 0, top = 0, bottom = 0;
    try { const c = editor.view.coordsAtPos($from.start()); x = c.left; top = c.top; bottom = c.bottom; } catch { /* no layout (tests) */ }
    setState({ query: text.slice(1).toLowerCase().trim(), from: $from.start(), to: $from.end(), x, top, bottom });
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
  useLayoutEffect(() => { setHeight(box.current?.scrollHeight ?? 0); }, [filtered]);
  useEffect(() => { box.current?.querySelector("[aria-selected=true]")?.scrollIntoView({ block: "nearest" }); }, [index]);
  useEffect(() => {
    if (!editor || !state) return;
    const dom = editor.view.dom;
    const onKey = (e: KeyboardEvent) => {
      const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
      if (filtered.length === 0) return;
      if (step) { e.preventDefault(); e.stopPropagation(); setIndex((i) => (i + step + filtered.length) % filtered.length); }
      else if ((e.key === "Enter" || e.key === "Tab") && filtered[index]) { e.preventDefault(); e.stopPropagation(); run(filtered[index]!); }
      else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closed.current = `/${state.query}`; setState(null); }
    };
    dom.addEventListener("keydown", onKey, true);
    return () => dom.removeEventListener("keydown", onKey, true);
  }, [editor, state, filtered, index, run]);

  if (!state || filtered.length === 0) return null;
  const rtl = document.documentElement.dir === "rtl";
  const left = Math.max(EDGE, Math.min(rtl ? state.x - WIDTH : state.x, window.innerWidth - WIDTH - EDGE));
  const below = window.innerHeight - state.bottom - EDGE - 6, above = state.top - EDGE - 6;
  const up = height > below && above > below;
  const top = up ? Math.max(EDGE, state.top - 6 - Math.min(height, above)) : state.bottom + 6;
  return createPortal(
    <div ref={box} role="listbox" aria-label={t("slash.title")} dir={rtl ? "rtl" : "ltr"} className="sd-menu fixed z-50 overflow-y-auto rounded-[10px] bg-surface p-1 shadow-float" style={{ left, top, width: WIDTH, maxHeight: Math.max(120, Math.min(360, up ? above : below)) }}>
      {(["text", "insert"] as const).map((g) => {
        const rows = filtered.filter((i) => i.group === g);
        if (rows.length === 0) return null;
        return (
          <div key={g} role="group" aria-label={t(`slash.group.${g}`)}>
            <div aria-hidden className="px-2.5 pb-0.5 pt-1.5 text-[12px] text-muted">{t(`slash.group.${g}`)}</div>
            {rows.map((item) => {
              const on = filtered[index] === item;
              return (
                <button key={item.id} type="button" role="option" aria-selected={on} onMouseDown={(e) => { e.preventDefault(); run(item); }} onMouseMove={() => setIndex(filtered.indexOf(item))}
                  className={cn("flex h-8 w-full items-center gap-2.5 rounded-tool px-2.5 text-start text-[13.5px] text-text-2", on && "bg-fill text-text")}>
                  <item.icon aria-hidden className="size-4 shrink-0 text-muted" /><span className="truncate">{t(item.labelKey)}</span>
                </button>
              );
            })}
          </div>
        );
      })}
    </div>, document.body);
}
