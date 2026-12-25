import type { Editor } from "@tiptap/core";
import type { LucideIcon } from "lucide-react";
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";

export interface SlashItem { id: string; group: "text" | "insert"; icon: LucideIcon; labelKey: string; keywords: string; run: (editor: Editor) => void }

interface State { query: string; from: number; to: number; x: number; top: number; bottom: number }
const EDGE = 8, WIDTH = 248;

/** The "/" menu: opens when the current line starts with "/", filters while typing, and always fits in the window.
 *  `insertTitle` names the things that are not text by the place they go to. */
export function SlashMenu({ editor, items, insertTitle = "slash.group.insert" }: { editor: Editor | null; items: SlashItem[]; insertTitle?: string }) {
  const { t } = useTranslation("create");
  const id = useId();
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
    const away = () => setState(null);
    editor.on("update", refresh).on("selectionUpdate", refresh).on("focus", refresh).on("blur", away);
    return () => { editor.off("update", refresh).off("selectionUpdate", refresh).off("focus", refresh).off("blur", away); };
  }, [editor, refresh]);
  const open = !!state;
  useEffect(() => { // the menu stays at its line while the page is scrolled
    if (!open) return;
    const follow = (e: Event) => { if (!box.current?.contains(e.target as Node)) refresh(); };
    window.addEventListener("scroll", follow, { capture: true, passive: true });
    window.addEventListener("resize", follow);
    return () => { window.removeEventListener("scroll", follow, true); window.removeEventListener("resize", follow); };
  }, [open, refresh]);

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
  const active = filtered[index]?.id;
  useEffect(() => { // the text keeps the focus, so it says which line of the menu is the current one
    if (!editor || !active) return;
    const { dom } = editor.view;
    dom.setAttribute("aria-controls", id);
    dom.setAttribute("aria-activedescendant", `${id}-${active}`);
    return () => { dom.removeAttribute("aria-controls"); dom.removeAttribute("aria-activedescendant"); };
  }, [editor, active, id]);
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
    <div ref={box} id={id} role="listbox" aria-label={t("slash.title")} dir={rtl ? "rtl" : "ltr"} className="sd-menu fixed z-50 overflow-y-auto rounded-[10px] bg-surface p-1 shadow-float" style={{ left, top, width: WIDTH, maxHeight: Math.max(120, Math.min(460, up ? above : below)) }}>
      {(["text", "insert"] as const).map((g) => {
        const rows = filtered.filter((i) => i.group === g);
        if (rows.length === 0) return null;
        const title = t(g === "text" ? "slash.group.text" : insertTitle);
        return (
          <div key={g} role="group" aria-label={title}>
            <div aria-hidden className="px-2.5 pb-0.5 pt-1.5 text-[0.78125rem] text-muted">{title}</div>
            {rows.map((item) => {
              const on = filtered[index] === item;
              return (
                <button key={item.id} id={`${id}-${item.id}`} type="button" role="option" tabIndex={-1} aria-selected={on} onMouseDown={(e) => { e.preventDefault(); run(item); }} onMouseMove={() => setIndex(filtered.indexOf(item))}
                  className={cn("flex h-8 w-full items-center gap-2.5 rounded-tool px-2.5 text-start text-[0.84375rem] text-text-2", on && "bg-fill text-text")}>
                  <item.icon aria-hidden className="size-4 shrink-0 text-muted" /><span className="truncate">{t(item.labelKey)}</span>
                </button>
              );
            })}
          </div>
        );
      })}
    </div>, document.body);
}
