import { Highlighter } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import { placeTools, wordBoxes, type Picked } from "./selection";

/** What can be done with the selected words, next to them. Tab leads here from the document; Escape goes back. */
export function SelectionTools({ picked, desk, onHighlight, onExplain, onSummarize, onClose }: {
  picked: Picked; desk: HTMLElement;
  /** Only where highlights can be kept. */
  onHighlight?: () => void;
  onExplain: (keys: boolean) => void; onSummarize: (keys: boolean) => void; onClose: () => void;
}) {
  const { t } = useTranslation("reader");
  const box = useRef<HTMLDivElement>(null), size = useRef<{ w: number; h: number } | null>(null);
  /** Next to the words; "dock", a bar of its own under the document, when they leave no room; nowhere when they are out of sight. */
  const [at, setAt] = useState<{ left: number; top: number } | "dock" | null>(null);
  const place = useCallback(() => {
    size.current ??= { w: box.current!.offsetWidth, h: box.current!.offsetHeight }; // once, before it is seen
    const area = desk.getBoundingClientRect(), words = wordBoxes(picked.range), spot = placeTools(words, size.current, { left: area.left, top: area.top, right: area.left + desk.clientWidth, bottom: area.bottom });
    setAt(spot ? { left: spot.left - area.left, top: spot.top - area.top } : words.some((r) => r.bottom > area.top && r.top < area.bottom) ? "dock" : null);
  }, [desk, picked]);
  useLayoutEffect(place, [place]);
  useEffect(() => {
    let frame = 0;
    const later = () => { frame ||= requestAnimationFrame(() => { frame = 0; place(); }); };
    const watch = new ResizeObserver(later);
    watch.observe(desk);
    desk.addEventListener("scroll", later, { passive: true });
    return () => { cancelAnimationFrame(frame); watch.disconnect(); desk.removeEventListener("scroll", later); };
  }, [desk, place]);
  const keys = (e: KeyboardEvent) => {
    if (e.key === "Escape") { e.stopPropagation(); onClose(); desk.focus({ preventScroll: true }); return; }
    const rtl = document.documentElement.dir === "rtl", by = { ArrowRight: rtl ? -1 : 1, ArrowLeft: rtl ? 1 : -1 }[e.key];
    if (!by) return;
    e.preventDefault();
    const all = [...box.current!.querySelectorAll<HTMLElement>("button")];
    all[(all.indexOf(document.activeElement as HTMLElement) + by + all.length) % all.length]?.focus();
  };
  const tool = "inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-tool px-2.5 text-[0.8125rem] font-medium text-text hover:bg-fill [&_svg]:size-4";
  return (
    <div
      ref={box} role="toolbar" aria-label={t("selected")} data-selection-tools onKeyDown={keys} onMouseDown={(e) => e.preventDefault() /* keeps the words selected */}
      style={at && at !== "dock" ? at : undefined}
      className={cn("z-20 flex items-center gap-0.5 bg-surface p-1", at === "dock" ? "relative shrink-0 justify-center border-t border-border" : "absolute rounded-[10px] shadow-float", at ? "sd-rise" : "invisible")}
    >
      {onHighlight && <><button type="button" className={cn(tool, "[&_svg]:text-brass")} onClick={onHighlight}><Highlighter aria-hidden />{t("highlight")}</button><span aria-hidden className="mx-0.5 h-5 w-px bg-border" /></>}
      <button type="button" className={tool} onClick={(e) => onExplain(e.detail === 0)}>{t("explain")}</button>
      <button type="button" className={tool} onClick={(e) => onSummarize(e.detail === 0)}>{t("summarizeSelection")}</button>
    </div>
  );
}
