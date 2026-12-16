import { Select } from "@/components/Select";
import type { JSONContent } from "@tiptap/core";
import { Plus } from "lucide-react";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { SlideBlocksEditor } from "@/editor/DocumentEditor";
import { contentToBlocks, sectionToContent } from "@/editor/convert";
import { cn } from "@/lib/cn";
import { newId, type Block, type Section, type SlideLayout } from "@/lib/document";

const LAYOUTS: SlideLayout[] = ["title", "title_bullets", "two_column", "image_text", "chart", "quote", "section_header", "table"];

function miniText(b: Block): string {
  switch (b.type) {
    case "paragraph": case "heading": case "quote": case "callout": return b.text.replace(/\*+|`/g, "");
    case "bullets": return b.items.map((i) => `• ${i}`).join("\n");
    case "table": return [b.header, ...b.rows].map((r) => r.join(" | ")).join("\n");
    case "chart": return `▮ ${b.chart.title ?? ""}`;
    default: return "";
  }
}

export function Thumb({ s, active, n, onClick }: { s: Section; active: boolean; n: number; onClick: () => void }) {
  const { t } = useTranslation("create");
  return (
    <button type="button" onClick={onClick} aria-current={active} aria-label={`${t("editor.slide", { n })}: ${s.title}`} className={cn("block w-full rounded-lg border p-1 text-start transition-colors", active ? "border-brass ring-1 ring-brass" : "border-border hover:border-border-strong")}>
      <div className="aspect-video overflow-hidden rounded bg-white p-1.5 text-[7px] leading-tight text-neutral-800 shadow-raised">
        <div className="mb-0.5 truncate text-[8px] font-bold">{s.title || "…"}</div>
        <div className="line-clamp-5 whitespace-pre-wrap opacity-80">{s.blocks.map(miniText).join("\n")}</div>
      </div>
      <div className="mt-1 flex items-center justify-between px-0.5 text-[11px] tabular-nums text-muted"><span>{n}</span>{s.status !== "done" && <span>{t(`outline.status.${s.status}`)}</span>}</div>
    </button>
  );
}

/** Thumbnail strip + a 16:9 slide canvas with its own editor, layout picker and speaker notes. */
export function SlideView({ sections, index, editable, onSelect, onChange, onAdd }: {
  sections: Section[];
  index: number;
  editable: boolean;
  onSelect: (i: number) => void;
  onChange: (id: string, patch: Partial<Section>) => void;
  onAdd: () => void;
}) {
  const { t } = useTranslation("create");
  const s = sections[Math.min(index, sections.length - 1)];
  const content = useMemo<JSONContent>(() => (s ? sectionToContent(s) : { type: "doc", content: [{ type: "paragraph" }] }), [s?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!s) return null;
  return (
    <div className="flex h-full min-h-0">
      <nav aria-label={t("outline.title")} className="w-44 shrink-0 space-y-2.5 overflow-y-auto border-e border-border bg-surface/50 p-3">
        {sections.map((x, i) => <Thumb key={x.id} s={x} n={i + 1} active={i === index} onClick={() => onSelect(i)} />)}
        <button type="button" disabled={!editable} onClick={onAdd} className="flex w-full items-center justify-center gap-1 rounded-lg border border-dashed border-border-strong py-2 text-xs text-muted hover:bg-surface-2 disabled:opacity-50"><Plus className="size-3" aria-hidden />{t("editor.addSlide")}</button>
      </nav>
      <div className="min-w-0 flex-1 overflow-y-auto p-6">
        <div className="mx-auto max-w-3xl space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <label className="sr-only" htmlFor="slide-layout">{t("editor.layout")}</label>
            <Select
              id="slide-layout" size="sm" className="h-8 text-sm" disabled={!editable} value={s.layout ?? "title_bullets"}
              onChange={(layout) => onChange(s.id, { layout: layout as SlideLayout })}
              options={LAYOUTS.map((l) => ({ value: l as string, label: t(`layouts.${l}`) }))}
            />
            <span className="text-sm tabular-nums text-muted">{t("editor.slide", { n: index + 1 })}</span>
          </div>
          <div className="slide-sheet aspect-video overflow-auto rounded-xl bg-white p-8 text-neutral-900 shadow-float">
            <input aria-label={t("outline.sectionTitle")} disabled={!editable} value={s.title} onChange={(e) => onChange(s.id, { title: e.target.value })} className="mb-3 w-full bg-transparent text-[1.7rem] font-semibold tracking-tight outline-none" />
            <SlideBlocksEditor sectionKey={s.id} content={content} editable={editable} onChange={(json) => onChange(s.id, { blocks: contentToBlocks(json), status: "done" })} />
          </div>
          <label className="block text-sm"><span className="mb-1.5 block font-medium text-text-2">{t("editor.notes")}</span>
            <textarea aria-label={t("editor.notes")} disabled={!editable} rows={4} placeholder={t("editor.notesPlaceholder")} value={s.notes ?? ""} onChange={(e) => onChange(s.id, { notes: e.target.value || null })} className="w-full rounded-lg border border-border-strong bg-surface p-3 text-sm" />
          </label>
        </div>
      </div>
    </div>
  );
}

export const newSlide = (): Section => ({ id: newId(), title: "", level: 1, layout: "title_bullets", blocks: [], notes: null, status: "outline", intent: "" });
