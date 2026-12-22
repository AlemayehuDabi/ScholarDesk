import { useRef, type KeyboardEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import type { SlideLayout } from "@/lib/document";
import { LAYOUTS } from "../OutlineEditor";

/* Each layout as a sketch on a 64 x 36 sheet: `a` is its strongest part, `m` the rest. */
const r = (x: number, y: number, w: number, h: number, a = false, round = 1) => <rect key={`${x}-${y}-${w}`} x={x} y={y} width={w} height={h} rx={round} className={a ? "fill-accent" : "fill-muted opacity-45"} />;
const title = r(6, 5, 24, 4, true);
const SKETCHES: Record<SlideLayout, ReactNode> = {
  title: [r(6, 14, 32, 5, true), r(6, 22, 20, 2.5)],
  title_bullets: [title, r(6, 14, 46, 2.5), r(6, 20, 40, 2.5), r(6, 26, 43, 2.5)],
  agenda: [title, ...[14, 20, 26].flatMap((y) => [r(6, y, 4, 3, true), r(13, y, 38, 2.5)])],
  section_header: [r(6, 9, 10, 9, true), r(6, 22, 34, 4)],
  two_column: [title, r(6, 13, 25, 18), r(33, 13, 25, 18)],
  image_text: [r(6, 6, 20, 4, true), r(6, 14, 22, 2.5), r(6, 20, 18, 2.5), r(34, 0, 30, 36, false, 0)],
  image_full: [r(0, 0, 64, 36, false, 0), r(6, 24, 32, 5, true)],
  gallery: [title, r(6, 13, 16, 18), r(24, 13, 16, 18), r(42, 13, 16, 18)],
  chart: [title, r(10, 22, 7, 9), r(21, 17, 7, 14), r(32, 20, 7, 11), r(43, 13, 7, 18)],
  table: [title, r(6, 13, 52, 4, true), r(6, 19, 52, 3), r(6, 24, 52, 3), r(6, 29, 52, 3)],
  big_number: [r(6, 10, 28, 12, true), r(6, 26, 34, 2.5)],
  kpis: [title, ...[6, 24, 42].flatMap((x) => [r(x, 15, 11, 6, true), r(x, 24, 14, 2.5)])],
  steps: [title, ...[6, 24, 42].flatMap((x) => [r(x, 14, 4, 4, true), r(x, 20, 16, 11)])],
  cards: [title, r(6, 13, 25, 8), r(33, 13, 25, 8), r(6, 23, 25, 8), r(33, 23, 25, 8)],
  timeline: [title, r(6, 20, 52, 1, true), ...[10, 28, 46].flatMap((x) => [r(x, 18.5, 4, 4, true, 2), r(x - 3, 26, 11, 2.5)])],
  quote: [r(8, 7, 6, 5, true), r(8, 15, 46, 3), r(8, 21, 36, 3), r(8, 28, 14, 2)],
  statement: [r(8, 11, 48, 5, true), r(8, 19, 38, 5, true)],
  closing: [r(16, 12, 32, 5, true), r(20, 21, 24, 2.5), r(24, 26, 16, 2.5)],
};

/** The 18 layouts as small sketches with their names. Choosing one never changes the slide's words. */
export function LayoutPicker({ value, onPick, disabled, columns = 4, className }: { value: SlideLayout; onPick: (l: SlideLayout) => void; disabled?: boolean; columns?: 3 | 4; className?: string }) {
  const { t } = useTranslation("create");
  const box = useRef<HTMLDivElement>(null);
  const move = (e: KeyboardEvent) => {
    const side = document.documentElement.dir === "rtl" ? -1 : 1;
    const by = { ArrowRight: side, ArrowLeft: -side, ArrowDown: columns, ArrowUp: -columns }[e.key];
    if (!by) return;
    const all = [...(box.current?.querySelectorAll<HTMLElement>("[role=radio]") ?? [])];
    const next = all[all.indexOf(document.activeElement as HTMLElement) + by];
    e.preventDefault(); // focus moves without choosing: a layout redraws the slide
    next?.focus();
  };
  return (
    <div ref={box} role="radiogroup" aria-label={t("editor.layout")} onKeyDown={move} className={cn("grid gap-x-2 gap-y-2.5", columns === 4 ? "grid-cols-4" : "grid-cols-3", className)}>
      {LAYOUTS.map((l) => {
        const on = l === value;
        return (
          <button key={l} type="button" role="radio" aria-checked={on} aria-label={t(`layouts.${l}`)} tabIndex={on ? 0 : -1} disabled={disabled} onClick={() => onPick(l)} className="group flex min-w-0 flex-col items-center text-center text-[11.5px] leading-[14px] text-text-2 disabled:opacity-50">
            <svg viewBox="0 0 64 36" aria-hidden className={cn("mb-1 block w-full rounded bg-surface ring-1 ring-border-strong group-hover:ring-muted", on && "ring-2 ring-brass group-hover:ring-brass")}>{SKETCHES[l]}</svg>
            <span aria-hidden className={cn("line-clamp-2", on && "font-semibold text-text")}>{t(`layouts.${l}`)}</span>
          </button>
        );
      })}
    </div>
  );
}
