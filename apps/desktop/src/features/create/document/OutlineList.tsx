import { ListTree, Plus } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { ToolButton } from "@/components/tools";
import { cn } from "@/lib/cn";
import type { Section } from "@/lib/document";
import { nameOf } from "./printed";

/** Which section is being read: the last one whose title is in the upper part of the page. A section that was chosen in
 *  the list stays the current one until the reader moves the page. `watch` changes with the sections on the page. */
export function useHere(desk: RefObject<HTMLElement | null>, watch: string): { here: string | null; go: (id: string) => void } {
  const [here, setHere] = useState<string | null>(null);
  const held = useRef(false);
  useEffect(() => {
    const box = desk.current;
    if (!box) return;
    let frame = 0;
    const look = () => {
      if (held.current) return;
      const line = box.getBoundingClientRect().top + Math.max(96, box.clientHeight * 0.25);
      let at: string | null = null;
      for (const el of box.querySelectorAll<HTMLElement>("[data-section-title]")) if (at === null || el.getBoundingClientRect().top <= line) at = el.dataset.sectionTitle ?? null;
      setHere(at);
    };
    const later = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(look); };
    const free = () => { held.current = false; };
    later();
    const moves = ["wheel", "touchmove", "pointerdown", "keydown"];
    box.addEventListener("scroll", later, { passive: true });
    for (const e of moves) box.addEventListener(e, free, { passive: true });
    return () => { cancelAnimationFrame(frame); box.removeEventListener("scroll", later); for (const e of moves) box.removeEventListener(e, free); };
  }, [desk, watch]);
  const go = useCallback((id: string) => {
    held.current = true;
    setHere(id);
    const calm = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    desk.current?.querySelector(`[data-section-title="${CSS.escape(id)}"]`)?.scrollIntoView?.({ behavior: calm ? "auto" : "smooth", block: "start" });
  }, [desk]);
  return { here, go };
}

/** The sections, as a list that says where on the page the reader is. */
export function OutlineList({ sections, numbers, here, writing, editable, onGo, onAdd, plan }: {
  sections: Section[]; numbers: string[]; here: string | null;
  /** The section that the AI writes now. */
  writing: string | null;
  editable: boolean; onGo: (id: string) => void; onAdd: () => void;
  /** Plan the sections on a page of their own. Only while nothing is written. */
  plan: { label: string; open: () => void } | null;
}) {
  const { t } = useTranslation("create");
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => { list.current?.querySelector("[aria-current]")?.scrollIntoView?.({ block: "nearest" }); }, [here]);
  return (
    <nav aria-label={t("outline.title")} className="flex w-list shrink-0 flex-col border-e border-border bg-surface">
      <h2 className="flex h-head shrink-0 items-center px-4 font-sans text-[0.8125rem] font-semibold">{t("outline.title")}</h2>
      <ol ref={list} className="min-h-0 overflow-y-auto px-1.5 pb-2">
        {sections.map((s, i) => {
          const on = s.id === here, name = nameOf(s);
          return (
            <li key={s.id}>
              <button type="button" aria-current={on || undefined} title={name} onClick={() => onGo(s.id)}
                className={cn("relative flex w-full gap-2 rounded-tool py-1.5 pe-2 text-start text-[0.8125rem] leading-[1.125rem] text-text-2 outline-offset-[-2px] hover:bg-fill hover:text-text", s.level === 1 ? "ps-2.5" : s.level === 2 ? "ps-5" : "ps-7",
                  on && "bg-brass-wash font-medium text-text hover:bg-brass-wash before:absolute before:inset-y-1.5 before:start-0 before:w-[3px] before:rounded-full before:bg-brass", s.status === "outline" && !on && "text-muted")}>
                <span aria-hidden className={cn("min-w-3 shrink-0 text-[0.78125rem] font-normal tabular-nums", on ? "text-text/80" : "text-muted")}>{numbers[i]}</span>
                {/* a Latin title still starts beside its number in Arabic */}
                <span dir="auto" className="line-clamp-2 min-w-0 [overflow-wrap:anywhere] [text-align:-webkit-match-parent]">{name || t("refine.untitled")}</span>
                {s.id === writing && <i aria-hidden className="ms-auto mt-1.5 size-1.5 shrink-0 animate-pulse rounded-full bg-brass" />}
              </button>
            </li>
          );
        })}
      </ol>
      {editable && (
        <div className="flex shrink-0 flex-col items-start px-1.5 pb-2 [&_button]:max-w-full">
          {plan && <ToolButton icon={ListTree} label={plan.label} showLabel onClick={plan.open} />}
          <ToolButton icon={Plus} label={t("outline.add")} showLabel onClick={onAdd} />
        </div>
      )}
    </nav>
  );
}
