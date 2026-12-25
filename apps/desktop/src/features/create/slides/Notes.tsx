import { StickyNote } from "lucide-react";
import { useRef, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ToolButton } from "@/components/tools";
import { useUi } from "@/stores/ui";

const MIN = 72, MAX = 320;

/** The line under the slide: speaker notes (open or folded to their first words) and where you are in the deck. */
export function Notes({ value, editable, position, words, crowded, onChange, children }: { value: string; editable: boolean; position: string; words: string; crowded: boolean; onChange: (notes: string) => void; children?: ReactNode }) {
  const { t } = useTranslation("create");
  const { notesOpen: open, notesHeight: height, setNotes } = useUi();
  const from = useRef<{ y: number; h: number } | null>(null);
  const size = (h: number) => setNotes({ notesHeight: Math.round(Math.max(MIN, Math.min(MAX, h))) });
  return (
    <div className="shrink-0 border-t border-border bg-surface">
      {open && (
        <div className="relative">
          <div role="separator" aria-orientation="horizontal" aria-label={t("slide.resizeNotes")} aria-valuemin={MIN} aria-valuemax={MAX} aria-valuenow={height} tabIndex={0}
            className="absolute inset-x-0 -top-1 z-10 h-2 cursor-row-resize touch-none hover:bg-brass/40 focus-visible:bg-brass/60"
            onPointerDown={(e) => { from.current = { y: e.clientY, h: height }; e.currentTarget.setPointerCapture(e.pointerId); }}
            onPointerMove={(e) => { if (from.current) size(from.current.h + from.current.y - e.clientY); }}
            onPointerUp={() => { from.current = null; }}
            onKeyDown={(e) => { const by = e.key === "ArrowUp" ? 16 : e.key === "ArrowDown" ? -16 : 0; if (by) { e.preventDefault(); size(height + by); } }} />
          <textarea aria-label={t("editor.notes")} disabled={!editable} placeholder={t("editor.notesPlaceholder")} value={value} dir="auto" onChange={(e) => onChange(e.target.value)}
            style={{ height }} className="sd-notes block max-h-[40vh] w-full resize-none border-0 bg-transparent px-4 py-2.5 text-[0.875rem] leading-[1.3125rem]" />
        </div>
      )}
      <div className="flex h-status items-center gap-2 pe-4 ps-2 text-[0.78125rem] text-muted">
        <ToolButton icon={StickyNote} label={t("studio.notes")} showLabel pressed={open} aria-expanded={open} className="h-7" onClick={() => setNotes({ notesOpen: !open })} />
        <span className="min-w-0 flex-1 truncate" dir="auto">{open ? "" : value.trim().replace(/\s+/g, " ")}</span>
        {crowded && <span role="status" className="shrink-0 truncate text-brass-ink">{t("slide.crowded")}</span>}
        <span className="shrink-0 tabular-nums" title={words}>{position}</span>
        {children && <span className="flex shrink-0">{children}</span>}
      </div>
    </div>
  );
}
