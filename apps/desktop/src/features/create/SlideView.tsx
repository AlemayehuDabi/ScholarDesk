import type { JSONContent } from "@tiptap/core";
import { Plus } from "lucide-react";
import { useMemo, type CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import { SlideBlocksEditor } from "@/editor/DocumentEditor";
import { contentToBlocks, sectionToContent } from "@/editor/convert";
import { cn } from "@/lib/cn";
import { newId, type Block, type Section } from "@/lib/document";
import type { ThemeInfo } from "./ThemeThumb";

function miniText(b: Block): string {
  switch (b.type) {
    case "paragraph": case "heading": case "quote": case "callout": return b.text.replace(/\*+|`/g, "");
    case "bullets": return b.items.map((i) => `• ${i}`).join("\n");
    case "table": return [b.header, ...b.rows].map((r) => r.join(" | ")).join("\n");
    case "chart": return `▮ ${b.chart.title ?? ""}`;
    default: return "";
  }
}

const font = (name: string | undefined, fallback: string) => (name ? `'${name}', ${fallback}` : undefined);

/** The slide's own colours and fonts, so what you edit looks like what you will export. Without a theme: a white sheet. */
function sheetStyle(theme: ThemeInfo | undefined): CSSProperties {
  if (!theme) return {};
  const sl = theme.slides;
  return {
    background: sl.bg, color: sl.text, fontFamily: font(theme.fonts.body, "sans-serif"),
    // the editor inside the slide reads these tokens; point them at the slide's palette
    ["--text" as string]: sl.text, ["--text-2" as string]: sl.text, ["--muted" as string]: sl.text,
    ["--border" as string]: `${sl.text}33`, ["--border-strong" as string]: `${sl.text}55`, ["--surface" as string]: sl.bg, ["--surface-2" as string]: `${sl.text}14`,
  };
}

export function Thumb({ s, active, n, onClick, theme }: { s: Section; active: boolean; n: number; onClick: () => void; theme?: ThemeInfo }) {
  const { t } = useTranslation("create");
  const sl = theme?.slides;
  const block = !!sl?.titleBlock;
  return (
    <button type="button" onClick={onClick} aria-current={active} aria-label={`${t("editor.slide", { n })}: ${s.title}`} className="flex w-full items-start gap-1.5 text-start">
      <span className="w-4 shrink-0 pt-0.5 text-end text-[11px] tabular-nums text-muted" aria-hidden>{n}</span>
      <span className="min-w-0 flex-1">
        <span className={cn("block aspect-video overflow-hidden rounded-[3px] border-2 text-[7px] leading-tight shadow-raised transition-colors", active ? "border-brass" : "border-transparent hover:border-border-strong", !sl && "bg-white text-neutral-800")} style={sl ? { background: sl.bg, color: sl.text } : undefined}>
          <span className="block truncate px-1.5 py-[3px] text-[8px] font-bold" style={sl ? (block ? { background: sl.accent, color: sl.bg } : { color: sl.title }) : undefined}>{s.title || "…"}</span>
          <span className="line-clamp-5 block whitespace-pre-wrap px-1.5 opacity-80">{s.blocks.map(miniText).join("\n")}</span>
        </span>
        {s.status !== "done" && <span className="mt-0.5 block px-0.5 text-[11px] text-muted">{t(`outline.status.${s.status}`)}</span>}
      </span>
    </button>
  );
}

/** Thumbnail strip, a 16:9 slide canvas in the deck's theme and a speaker-notes pane under it. The layout picker, theme
 *  gallery and slide actions live in the ribbon above (SlideRibbon). */
export function SlideView({ sections, index, editable, theme, onSelect, onChange, onAdd }: {
  sections: Section[];
  index: number;
  editable: boolean;
  theme?: ThemeInfo;
  onSelect: (i: number) => void;
  onChange: (id: string, patch: Partial<Section>) => void;
  onAdd: () => void;
}) {
  const { t } = useTranslation("create");
  const s = sections[Math.min(index, sections.length - 1)];
  const content = useMemo<JSONContent>(() => (s ? sectionToContent(s) : { type: "doc", content: [{ type: "paragraph" }] }), [s?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!s) return null;
  const sl = theme?.slides;
  const block = !!sl?.titleBlock;
  return (
    <div className="flex h-full min-h-0">
      <nav aria-label={t("outline.title")} className="w-48 shrink-0 space-y-3 overflow-y-auto border-e border-border bg-surface-3 p-3">
        {sections.map((x, i) => <Thumb key={x.id} s={x} n={i + 1} theme={theme} active={i === index} onClick={() => onSelect(i)} />)}
        <button type="button" disabled={!editable} onClick={onAdd} className="flex w-full items-center justify-center gap-1 rounded-lg border border-dashed border-border-strong py-2 text-xs text-muted hover:bg-surface-2 disabled:opacity-50"><Plus className="size-3" aria-hidden />{t("editor.addSlide")}</button>
      </nav>
      <div className="flex min-w-0 flex-1 flex-col bg-surface-3">
        <div className="grid min-h-0 flex-1 place-items-center overflow-auto p-5">
          <div className={cn("slide-sheet aspect-video w-full max-w-[min(58rem,calc((100vh-27rem)*16/9))] overflow-auto rounded-sm shadow-float", !sl && "bg-white text-neutral-900")} style={sheetStyle(theme)}>
            <div className={cn(block ? "px-8 py-5" : "px-8 pt-8")} style={block && sl ? { background: sl.accent } : undefined}>
              <input aria-label={t("outline.sectionTitle")} disabled={!editable} value={s.title} onChange={(e) => onChange(s.id, { title: e.target.value })} dir="auto"
                className="w-full bg-transparent text-[1.7rem] font-semibold tracking-tight outline-none" style={sl ? { color: block ? sl.bg : sl.title, fontFamily: font(theme?.fonts.heading, "sans-serif") } : undefined} />
              {sl && !block && <span aria-hidden className="mt-1 block h-1 w-12 rounded-full" style={{ background: sl.accent }} />}
            </div>
            <div className="px-8 pb-8 pt-3">
              <SlideBlocksEditor sectionKey={s.id} content={content} editable={editable} onChange={(json) => onChange(s.id, { blocks: contentToBlocks(json), status: "done" })} />
            </div>
          </div>
        </div>
        <label className="block h-28 shrink-0 border-t border-border bg-surface px-4 py-2 text-sm"><span className="mb-1 block text-[12px] font-medium text-muted">{t("editor.notes")}</span>
          <textarea aria-label={t("editor.notes")} disabled={!editable} placeholder={t("editor.notesPlaceholder")} value={s.notes ?? ""} onChange={(e) => onChange(s.id, { notes: e.target.value || null })} className="h-[calc(100%-1.4rem)] w-full resize-none bg-transparent outline-none" />
        </label>
      </div>
    </div>
  );
}

export const newSlide = (): Section => ({ id: newId(), title: "", level: 1, layout: "title_bullets", blocks: [], notes: null, status: "outline", intent: "" });
/** A copy of a slide with fresh ids (section and blocks), since ids must stay unique in a document. */
export const copySlide = (s: Section): Section => ({ ...s, id: newId(), blocks: s.blocks.map((b) => ({ ...b, id: newId() })) });
