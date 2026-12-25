import { ArrowDown, ArrowUp, GripVertical, Plus, Trash2 } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { PointMenu } from "@/components/Menu";
import { Select } from "@/components/Select";
import { Tip, ToolButton } from "@/components/tools";
import { Button } from "@/components/ui";
import { ChooseModel, ModelNotice, useModel } from "@/features/models/ChooseModel";
import { cn } from "@/lib/cn";
import { newId, type Section } from "@/lib/document";
import { nameOf } from "./document/printed";
import { moveItems, useReorder } from "./slides/reorder";
import { SourcePicker } from "./SourcePicker";

type Part = "title" | "intent" | "handle" | "delete";

/** Text edited in its place, as tall as it needs: the hidden copy gives the height in every browser. */
function Line({ part, value, label, hint, strong = false, bad = false, disabled, onChange, onEnter }: {
  part: Part; value: string; label: string; hint: string; strong?: boolean; bad?: boolean; disabled: boolean; onChange: (v: string) => void; onEnter?: () => void;
}) {
  return (
    <span className={cn("grid", strong ? "text-[0.9375rem] font-semibold leading-[1.3125rem]" : "text-[0.84375rem] leading-[1.1875rem]")}>
      <span aria-hidden className="invisible col-start-1 row-start-1 min-w-0 whitespace-pre-wrap px-1.5 py-0.5 [overflow-wrap:anywhere]">{value || hint}</span>
      <textarea rows={1} data-part={part} dir="auto" aria-label={label} aria-invalid={bad || undefined} placeholder={hint} disabled={disabled} value={value} onChange={(e) => onChange(e.target.value.replace(/\n/g, " "))}
        onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); onEnter?.(); } }}
        className={cn("col-start-1 row-start-1 h-full w-full resize-none overflow-hidden rounded-tool border-0 bg-transparent px-1.5 py-0.5 shadow-none [font:inherit] [overflow-wrap:anywhere] hover:bg-fill focus:bg-surface", !strong && "text-muted", bad && "bg-danger-wash")} />
    </span>
  );
}

const frame = "mx-auto w-full max-w-[860px] px-6 pb-10";

/** The plan of a document before it is written, on a page of its own: one row for each section with its title and what it
 *  covers, edited in place. (The sibling of slides/OutlinePage.) */
export function OutlineEditor({ sections, numbers, locked, sources, onSources, onType, onChange, onWrite, onByHand }: {
  sections: Section[]; numbers: string[]; locked: boolean;
  /** Documents of the Library that the AI may take facts from. */
  sources: string[]; onSources: (ids: string[]) => void;
  onType: (id: string, patch: Partial<Section>) => void;
  /** Sections were moved, added or removed. */
  onChange: (next: Section[]) => void;
  onWrite: () => void;
  /** Go to the page and write the text there. */
  onByHand: () => void;
}) {
  const { t } = useTranslation("create");
  const model = useModel(), last = sections.length - 1, page = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; at: number } | null>(null);
  const [bad, setBad] = useState<string | null>(null); // the section without a title, once writing was asked for
  /** Where the keyboard goes on after the rows changed. */
  const next = useRef<{ id: string; part: Part } | null>(null);
  useEffect(() => {
    const to = next.current, el = to && page.current?.querySelector<HTMLElement>(`[data-row="${CSS.escape(to.id)}"] [data-part="${to.part}"]`);
    if (!el) return;
    next.current = null;
    el.focus();
    el.scrollIntoView?.({ block: "nearest" });
  });

  const move = (from: number, to: number, part?: Part) => {
    const list = moveItems(sections, [from], to);
    if (to < 0 || to > sections.length || list.every((s, i) => s.id === sections[i]?.id)) return;
    if (part) next.current = { id: sections[from]!.id, part };
    onChange(list);
  };
  const drag = useReorder(page, !locked, move);
  const add = (after: number) => {
    const s: Section = { id: newId(), title: "", level: sections[after]?.level ?? 1, layout: null, blocks: [], notes: null, status: "outline", intent: "" };
    next.current = { id: s.id, part: "title" };
    onChange(sections.toSpliced(after + 1, 0, s));
  };
  const remove = (i: number) => { const near = sections[i + 1] ?? sections[i - 1]; if (near) next.current = { id: near.id, part: "delete" }; onChange(sections.toSpliced(i, 1)); };
  const keys = (i: number) => (e: KeyboardEvent) => {
    if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown") || locked) return;
    e.preventDefault();
    move(i, e.key === "ArrowUp" ? i - 1 : i + 2, ((e.target as HTMLElement).dataset.part as Part | undefined) ?? "handle");
  };
  const acted = useRef(false); // an action of the menu says itself where the keyboard goes on
  const act = (f: () => void) => () => { acted.current = true; f(); };
  const write = () => {
    const empty = sections.find((s) => !s.title.trim());
    if (!empty) { onWrite(); return; }
    setBad(empty.id);
    next.current = { id: empty.id, part: "title" };
  };

  return (
    <div ref={page} className="min-h-0 flex-1 overflow-y-auto bg-surface">
      <div className={frame}>
        <div className="sticky top-0 z-10 flex flex-wrap items-end gap-x-4 gap-y-3 border-b border-border bg-surface pb-3.5 pt-7">
          <div className="min-w-0 flex-1 basis-[240px]">
            <h1 className="title-serif text-[1.6875rem] leading-[2.0625rem]">{t(sections.length ? "outline.check" : "outline.plan")}</h1>
            <p className="mt-0.5 text-[0.875rem] leading-5 text-muted">{t(sections.length ? "outline.checkHint" : "outline.planHint")}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="ghost" disabled={locked} onClick={onByHand}>{t("outline.byHand")}</Button>
            <Button variant="secondary" disabled={locked} onClick={() => add(last)}><Plus aria-hidden />{t("outline.add")}</Button>
            {model.none && !model.loading ? <span className="[&_button]:h-8 [&_button]:px-3.5 [&_button]:text-sm"><ChooseModel model={model} /></span>
              : <Button disabled={locked || model.none || sections.length === 0} onClick={write}>{t("outline.write")}</Button>}
          </div>
        </div>
        <ModelNotice model={model} text={t("outline.noModel")} className="mt-3" />
        {sections.length === 0 && <p className="py-14 text-center text-[0.875rem] text-muted">{t("outline.none")}</p>}
        <ol className="divide-y divide-border">
          {sections.map((s, i) => {
            const n = numbers[i] ?? String(i + 1), here = t("editor.section", { n }), miss = bad === s.id && !s.title.trim();
            return (
              <li key={s.id} data-index={i} data-row={s.id} onKeyDown={keys(i)}
                className={cn("relative grid grid-cols-[24px_minmax(24px,auto)_minmax(0,1fr)_auto_32px] items-center gap-x-2.5 py-2 focus-within:bg-brass-wash/60",
                  drag.drag?.from === i && "opacity-40", drag.drag?.to === i && "before:absolute before:inset-x-0 before:-top-px before:h-0.5 before:rounded before:bg-brass", drag.drag?.to === i + 1 && i === last && "after:absolute after:inset-x-0 after:-bottom-px after:h-0.5 after:rounded after:bg-brass")}>
                <Tip label={t("outline.moveHint")} keys="alt+up" side="top">
                  <button type="button" data-part="handle" disabled={locked} aria-label={t("outline.moveSection", { n })} aria-haspopup="menu" onPointerDown={drag.start(i)}
                    onClick={(e) => { if (drag.justMoved()) return; const r = e.currentTarget.getBoundingClientRect(); acted.current = false; setMenu({ x: r.left, y: r.bottom, at: i }); }}
                    className="grid h-8 w-6 cursor-grab touch-none select-none place-items-center rounded-tool text-muted hover:bg-fill hover:text-text disabled:opacity-40"><GripVertical aria-hidden className="size-4" /></button>
                </Tip>
                <span aria-hidden className="text-center text-[0.84375rem] tabular-nums text-muted">{n}</span>
                <span className={cn("min-w-0", s.level === 2 ? "ps-5" : s.level === 3 && "ps-10")}>
                  <Line part="title" strong value={s.title} label={`${here}, ${t("slide.part.title")}`} hint={t("outline.sectionTitle")} bad={miss} disabled={locked} onChange={(title) => onType(s.id, { title })}
                    onEnter={() => page.current?.querySelector<HTMLElement>(`[data-index="${i + 1}"] [data-part=title]`)?.focus()} />
                  {miss && <span role="alert" className="block px-1.5 text-[0.78125rem] leading-[1.125rem] text-danger">{t("outline.needSectionTitle")}</span>}
                  <Line part="intent" value={s.intent} label={`${here}, ${t("outline.intent")}`} hint={t("outline.intent")} disabled={locked} onChange={(intent) => onType(s.id, { intent })} />
                </span>
                <Select size="sm" className="h-8 w-[112px]" aria-label={`${here}, ${t("outline.level")}`} disabled={locked} value={String(s.level)} onChange={(l) => onType(s.id, { level: Number(l) as Section["level"] })} options={[1, 2, 3].map((l) => ({ value: String(l), label: t("outline.levelN", { n: l }) }))} />
                <span className="[&_button]:text-muted [&_button:hover]:text-danger"><ToolButton data-part="delete" icon={Trash2} label={`${t("outline.remove")}: ${nameOf(s) || here}`} side="left" disabled={locked} onClick={() => remove(i)} /></span>
              </li>
            );
          })}
        </ol>
        {/* what the text may be taken from belongs to the writing, so it stands with the plan */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-border pt-3"><span className="-ms-2"><SourcePicker chosen={sources} onChange={onSources} disabled={locked} /></span><span className="text-[0.8125rem] text-muted">{t(sources.length ? "gallery.sourcesHelp" : "outline.noSources")}</span></div>
      </div>
      {menu && <PointMenu at={menu} label={t("outline.moveSection", { n: numbers[menu.at] ?? menu.at + 1 })} onClose={() => { setMenu(null); const s = sections[menu.at]; if (s && !acted.current) next.current = { id: s.id, part: "handle" }; }} items={[
        { key: "up", label: t("outline.moveUp"), icon: ArrowUp, keys: "alt+up", disabled: menu.at === 0, onSelect: act(() => move(menu.at, menu.at - 1, "handle")) },
        { key: "down", label: t("outline.moveDown"), icon: ArrowDown, keys: "alt+down", disabled: menu.at === last, onSelect: act(() => move(menu.at, menu.at + 2, "handle")) },
        null,
        { key: "add", label: t("outline.addBelow"), icon: Plus, onSelect: act(() => add(menu.at)) },
      ]} />}
    </div>
  );
}

/** The same page while the plan is being made: what was asked for, and rows on their way. */
export function OutlinePlanning({ request }: { request: string }) {
  return (
    <div className="min-h-0 flex-1 overflow-hidden bg-surface">
      <div className={frame}>
        <div className="border-b border-border pb-4 pt-[4.25rem]"><h1 dir="auto" className="title-serif line-clamp-4 text-[1.5rem] leading-[1.9375rem]">{request}</h1></div>
        <ol aria-hidden className="sd-wait divide-y divide-border">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <li key={i} className="grid grid-cols-[24px_24px_minmax(0,1fr)_112px] items-center gap-x-2.5 py-3">
              <span /><span className="text-center text-[0.84375rem] tabular-nums text-muted">{i + 1}</span>
              <span className="space-y-2.5 ps-1.5"><i className="block h-3 rounded-full bg-fill-strong" style={{ width: `${26 + ((i * 17) % 24)}%` }} /><i className="block h-2.5 rounded-full bg-fill" style={{ width: `${56 + ((i * 23) % 32)}%` }} /></span>
              <i className="block h-8 rounded-control bg-fill" />
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
