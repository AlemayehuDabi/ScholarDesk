import { ArrowDown, ArrowUp, Copy, Plus, Trash2 } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { useTranslation } from "react-i18next";
import { PointMenu } from "@/components/Menu";
import { Segmented, Tip } from "@/components/tools";
import { cn } from "@/lib/cn";
import type { Section } from "@/lib/document";
import type { Drawing } from "./drawing";
import { moveItems, useReorder } from "./reorder";
import { SlideFrame } from "./SlideFrame";

export type ListView = "slides" | "outline";

/** The deck, top to bottom: slides as they will look, or their titles as an outline. Click to open, Shift or Ctrl to
 *  pick several, drag or Alt with the arrows to reorder, Delete to remove. */
export function SlideList({ docId, sections, current, view, onView, drawn, writing, editable, narrow, foot, onSelect, onReorder, onRename, onAdd, onDuplicate, onDelete }: {
  docId: string;
  sections: Section[];
  current: number;
  view: ListView;
  onView: (v: ListView) => void;
  drawn: Drawing;
  /** The AI is writing: the id of the slide it is on, or "" between slides. */
  writing: string | null;
  editable: boolean;
  narrow: boolean;
  foot?: React.ReactNode;
  onSelect: (index: number) => void;
  onReorder: (next: Section[], current: number) => void;
  onRename: (id: string, title: string) => void;
  onAdd: (after: number) => void;
  onDuplicate: (indexes: number[]) => void;
  onDelete: (indexes: number[]) => void;
}) {
  const { t } = useTranslation("create");
  const list = useRef<HTMLOListElement>(null);
  const [more, setMore] = useState<Set<string>>(new Set()); // picked besides the open slide
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const refocus = useRef(false);
  const open = sections[current]?.id;
  const picked = sections.flatMap((s, i) => (s.id === open || more.has(s.id) ? [i] : []));

  const reorder = (from: number[], to: number) => {
    const next = moveItems(sections, from, to);
    if (next.every((s, i) => s.id === sections[i]?.id)) return;
    onReorder(next, next.findIndex((s) => s.id === open));
  };
  const drag = useReorder(list, editable, (from, to) => reorder(picked.includes(from) ? picked : [from], to));

  // the open slide stays in view, and keeps the keyboard when the arrows opened it
  useEffect(() => {
    const el = list.current?.querySelector<HTMLElement>("[data-now]");
    el?.scrollIntoView({ block: "nearest" });
    if (refocus.current) { refocus.current = false; el?.querySelector<HTMLElement>("button")?.focus(); }
  }, [open, sections]);
  useEffect(() => { setMore((m) => (m.size ? new Set([...m].filter((id) => sections.some((s) => s.id === id))) : m)); }, [sections]);

  const go = (i: number, keep = false) => { if (!keep) setMore(new Set()); refocus.current = true; onSelect(Math.max(0, Math.min(sections.length - 1, i))); };
  const click = (i: number) => (e: MouseEvent) => {
    if (drag.justMoved()) return;
    if (e.shiftKey) { const [a, b] = [Math.min(current, i), Math.max(current, i)]; setMore(new Set(sections.slice(a, b + 1).map((s) => s.id))); return; }
    if (e.ctrlKey || e.metaKey) {
      const id = sections[i]!.id;
      if (i !== current) setMore((m) => { const n = new Set(m); if (n.has(id)) n.delete(id); else n.add(id); return n; });
      return;
    }
    setMore(new Set());
    onSelect(i);
  };
  const shift = (by: -1 | 1) => {
    const a = picked[0] ?? 0, z = picked.at(-1) ?? 0;
    if (by < 0 ? a === 0 : z === sections.length - 1) return;
    refocus.current = true;
    reorder(picked, by < 0 ? a - 1 : z + 2);
  };
  const keys = (e: KeyboardEvent) => {
    const typing = (e.target as HTMLElement).matches("input, textarea");
    const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (step && e.altKey) { e.preventDefault(); if (editable) shift(step); return; }
    if (typing) return;
    if (step && e.shiftKey) { e.preventDefault(); const i = current + step; if (sections[i]) { setMore((m) => new Set([...m, open ?? "", sections[i]!.id])); go(i, true); } }
    else if (step) { e.preventDefault(); go(current + step); }
    else if (e.key === "Home" || e.key === "End") { e.preventDefault(); go(e.key === "Home" ? 0 : sections.length - 1); }
    else if ((e.key === "Delete" || e.key === "Backspace") && editable) { e.preventDefault(); refocus.current = true; onDelete(picked); }
    else if (e.key.toLowerCase() === "d" && (e.ctrlKey || e.metaKey) && editable) { e.preventDefault(); refocus.current = true; onDuplicate(picked); }
    else if (e.key === "Escape" && more.size) { e.stopPropagation(); setMore(new Set()); }
  };
  const context = (i: number) => (e: MouseEvent) => {
    e.preventDefault();
    if (!picked.includes(i)) { setMore(new Set()); onSelect(i); }
    if (editable) setMenu({ x: e.clientX, y: e.clientY });
  };

  const last = sections.length - 1;
  return (
    <nav aria-label={t("studio.slideStrip")} className={cn("flex shrink-0 flex-col border-e border-border bg-surface", narrow ? "w-32" : "w-list")}>
      <div className="flex h-head shrink-0 items-center px-2.5">
        <Segmented label={t("slide.listView")} value={view} onChange={onView} className="w-full [&_button]:px-1" options={[{ value: "slides", label: t("studio.slideStrip") }, { value: "outline", label: t("studio.outline") }]} />
      </div>
      <ol ref={list} onKeyDown={keys} className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden py-1.5 pe-1.5 ps-0.5 [scrollbar-width:thin]">
        {sections.map((s, i) => {
          const now = i === current, on = picked.includes(i), doing = writing === s.id;
          const html = s.status === "outline" && s.blocks.length === 0 ? undefined : drawn.slide(i)?.html;
          const title = s.title.trim() || t("refine.untitled");
          const done = writing !== null && s.status === "done";
          return (
            <li key={s.id} data-index={i} data-now={now ? "" : undefined} onPointerDown={drag.start(i)} onContextMenu={context(i)}
              className={cn("sd-list-item relative grid items-start py-[5px] pe-1", narrow ? "grid-cols-[22px_minmax(0,1fr)]" : "grid-cols-[26px_minmax(0,1fr)]", drag.drag && (picked.includes(drag.drag.from) ? on : i === drag.drag.from) && "opacity-40",
                drag.drag?.to === i && "before:absolute before:inset-x-1 before:-top-px before:h-0.5 before:rounded before:bg-brass", drag.drag?.to === i + 1 && i === last && "after:absolute after:inset-x-1 after:-bottom-px after:h-0.5 after:rounded after:bg-brass")}>
              <span aria-hidden className={cn("relative z-[1] pt-px text-center text-[0.75rem] leading-4 tabular-nums", now ? "font-semibold text-text" : done || doing ? "font-semibold text-brass-ink" : "text-muted")}>
                {i + 1}{done && i < last && <i className={cn("absolute top-[18px] w-0.5 bg-brass", view === "slides" ? (narrow ? "h-[calc((8rem-32px)*9/16-6px)]" : "h-[calc((11rem-40px)*9/16-6px)]") : "h-3.5", "inset-x-0 mx-auto")} />}
              </span>
              {view === "slides" ? (
                <button type="button" tabIndex={now ? 0 : -1} aria-current={now} aria-label={`${t("editor.slide", { n: i + 1 })}: ${title}${s.status === "outline" ? `, ${t("outline.status.outline")}` : ""}`} aria-description={on && more.size ? t("slide.picked", { count: picked.length }) : undefined} onClick={click(i)}
                  className={cn("sd-thumb block aspect-video w-full min-w-0 overflow-hidden rounded text-start outline-offset-2", html ? "ring-1 ring-border-strong hover:ring-muted" : "border-[1.5px] border-dashed border-border-strong hover:border-muted", on && "outline outline-2 outline-brass", doing && !html && "border-brass")}>
                  {html ? <SlideFrame html={html} css={drawn.css} rtl={drawn.rtl} docId={docId} className="pointer-events-none" /> : <span dir="auto" className={cn("line-clamp-4 px-2 py-1.5 leading-[0.9375rem] text-muted", narrow ? "text-[0.6875rem]" : "text-[0.71875rem]")}>{title}</span>}
                </button>
              ) : (
                <span className="grid text-[0.8125rem] leading-[1.125rem]">
                {/* as tall as its text: the hidden copy gives the height in every browser */}
                <span aria-hidden className="invisible col-start-1 row-start-1 min-w-0 whitespace-pre-wrap px-1.5 [overflow-wrap:anywhere]">{s.title || " "}</span>
                <textarea rows={1} aria-label={`${t("editor.slide", { n: i + 1 })}`} disabled={!editable} value={s.title} dir="auto" placeholder={t("refine.untitled")}
                  onFocus={() => { if (!now) onSelect(i); }} onPointerDown={(e) => { if (now) e.stopPropagation(); }}
                  onChange={(e) => onRename(s.id, e.target.value.replace(/\n/g, " "))}
                  onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (sections[i + 1]) go(i + 1); (list.current?.querySelectorAll("textarea")[i + 1])?.focus(); } }}
                  className={cn("col-start-1 row-start-1 h-full w-full resize-none overflow-hidden rounded-tool border-0 bg-transparent px-1.5 py-0 text-[0.8125rem] leading-[1.125rem] [overflow-wrap:anywhere]", now ? "bg-brass-wash font-medium text-text" : "text-text-2 hover:bg-fill", s.status === "outline" && !now && "text-muted")} />
                </span>
              )}
            </li>
          );
        })}
      </ol>
      <div className="shrink-0 space-y-2 border-t border-border px-2.5 pb-2.5 pt-2">
        {foot}
        <Tip label={t("slide.addAfter")} side="top">
          <button type="button" disabled={!editable} onClick={() => onAdd(current)} className={cn("inline-flex h-tool items-center justify-center gap-1.5 rounded-tool text-[0.8125rem] font-medium text-text shadow-[inset_0_0_0_1px_var(--border-strong)] hover:bg-fill disabled:opacity-40 [&_svg]:size-4", narrow ? "w-[108px]" : "w-[156px]")}><Plus aria-hidden />{t("ribbon.newSlide")}</button>
        </Tip>
      </div>
      {menu && <PointMenu at={menu} label={t("slide.menu")} onClose={() => setMenu(null)} items={[
        { key: "add", label: t("ribbon.newSlide"), icon: Plus, onSelect: () => onAdd(picked.at(-1) ?? current) },
        { key: "copy", label: t("ribbon.duplicate"), icon: Copy, keys: "mod+d", onSelect: () => onDuplicate(picked) },
        null,
        { key: "up", label: t("outline.moveUp"), icon: ArrowUp, keys: "alt+up", disabled: picked[0] === 0, onSelect: () => shift(-1) },
        { key: "down", label: t("outline.moveDown"), icon: ArrowDown, keys: "alt+down", disabled: picked.at(-1) === last, onSelect: () => shift(1) },
        null,
        { key: "delete", label: t("ribbon.delete"), icon: Trash2, keys: "Delete", danger: true, onSelect: () => onDelete(picked) },
      ]} />}
    </nav>
  );
}
