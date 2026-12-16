import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import type { Chunk, SelectionInfo } from "./types";

/** Viewer for formats without fixed pages (DOCX, EPUB, text) and for slide decks (page = slide). */
export function TextViewer({ chunks, page, highlightId, paginated, onSelect }: {
  chunks: Chunk[];
  page: number;
  highlightId: string | null;
  paginated: boolean;
  onSelect: (s: SelectionInfo | null) => void;
}) {
  const { t } = useTranslation("reader");
  const target = useRef<HTMLDivElement>(null);
  const visible = paginated ? chunks.filter((c) => (c.slide ?? c.page) === page) : chunks;
  useEffect(() => { target.current?.scrollIntoView?.({ block: "center" }); }, [highlightId, page]);
  const handleMouseUp = () => {
    const sel = window.getSelection();
    const text = sel?.toString().trim();
    if (!sel || !text || !sel.rangeCount) return onSelect(null);
    const r = sel.getRangeAt(0).getBoundingClientRect();
    onSelect({ page, rects: [], text, x: r.left + r.width / 2, y: r.top });
  };
  return (
    <article className="mx-auto max-w-[680px] space-y-3 rounded-lg bg-surface px-10 py-9 shadow-raised" onMouseUp={handleMouseUp}>
      {visible.map((c, i) => {
        const showHeading = c.heading && c.heading !== visible[i - 1]?.heading;
        const hl = c.id === highlightId;
        return (
          <div key={c.id} dir="auto" ref={hl ? target : undefined} data-highlighted={hl || undefined} className={cn("rounded-md p-2", hl && "bg-brass-wash ring-1 ring-brass-rule")}>
            {showHeading && <h3 className="read mb-1 text-[1.25rem] font-semibold text-text">{c.heading}</h3>}
            <p className="read whitespace-pre-wrap text-[1.1rem]">{c.text}</p>
          </div>
        );
      })}
      {visible.length === 0 && <p className="text-muted">{t("couldNotOpen")}</p>}
    </article>
  );
}
