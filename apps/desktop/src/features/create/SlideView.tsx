import type { JSONContent } from "@tiptap/core";
import { BarChart3, Copy, GitCompare, PenLine, Plus, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ToolButton, ToolSeparator } from "@/components/tools";
import { Button } from "@/components/ui";
import { SlideBlocksEditor } from "@/editor/DocumentEditor";
import { contentToBlocks, sectionToContent } from "@/editor/convert";
import { dropAssetUrls } from "@/lib/assets";
import { cn } from "@/lib/cn";
import { newId, type Block, type Document, type Section } from "@/lib/document";
import { useDrawnSlides } from "./slides/drawing";
import { SlideFrame } from "./slides/SlideFrame";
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
    ["--accent" as string]: sl.text, // links
    ["--border" as string]: `${sl.text}33`, ["--border-strong" as string]: `${sl.text}55`, ["--surface" as string]: sl.bg, ["--surface-2" as string]: `${sl.text}14`,
  };
}

/** One slide in the strip under the canvas, with its number in the corner: `drawing` is the slide as it will be exported;
 *  until it has been drawn, its text stands in on the theme's colours. */
export function Thumb({ s, active, n, onClick, theme, drawing }: { s: Section; active: boolean; n: number; onClick: () => void; theme?: ThemeInfo; drawing?: ReactNode }) {
  const { t } = useTranslation("create");
  const sl = theme?.slides;
  const block = !!sl?.titleBlock;
  return (
    <button type="button" onClick={onClick} aria-current={active} aria-label={`${t("editor.slide", { n })}: ${s.title}`} className="relative w-[128px] shrink-0 text-start">
      <span className={cn("block aspect-video overflow-hidden rounded-md border-2 text-[7px] leading-tight shadow-raised transition-colors", active ? "border-brass" : "border-transparent hover:border-border-strong", !sl && "bg-white text-neutral-800")} style={sl ? { background: sl.bg, color: sl.text } : undefined}>
        {drawing ?? <><span className="block truncate px-1.5 py-[3px] text-[8px] font-bold" style={sl ? (block ? { background: sl.accent, color: sl.bg } : { color: sl.title }) : undefined}>{s.title || "…"}</span>
        <span className="line-clamp-4 block whitespace-pre-wrap px-1.5 opacity-80">{s.blocks.map(miniText).join("\n")}</span></>}
      </span>
      {/* over the slide's own page number, the one corner that every layout leaves free */}
      <b className="absolute bottom-1 end-1 rounded bg-black/55 px-1 text-[10px] font-medium leading-4 text-white" aria-hidden>{n}</b>
      {s.status !== "done" && <span className="absolute end-1.5 top-1.5 rounded bg-surface/90 px-1 text-[10px] text-muted">{t(`outline.status.${s.status}`)}</span>}
    </button>
  );
}

/** The canvas: slide actions above, the selected slide at full size in the deck's theme, speaker notes, the strip of
 *  every slide, and a status line. Layout and theme are chosen in the Design tab on the left. */
export function SlideView({ doc, index, resetKey, editable, canEditStructure, theme, wordsLabel, onSelect, onChange, onAdd, onDuplicate, onDelete, onData, onCompare }: {
  doc: Document;
  index: number;
  /** Changes whenever the slides were replaced from outside the canvas (undo, restore, an AI change). */
  resetKey: number;
  editable: boolean;
  canEditStructure: boolean;
  theme?: ThemeInfo;
  wordsLabel: string;
  onSelect: (i: number) => void;
  onChange: (id: string, patch: Partial<Section>) => void;
  onAdd: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onData: () => void;
  onCompare: () => void;
}) {
  const { t } = useTranslation("create");
  const [notes, setNotes] = useState(true);
  const { sections } = doc;
  const pos = Math.min(index, sections.length - 1);
  const drawn = useDrawnSlides(doc, sections, pos);
  useEffect(() => () => dropAssetUrls(doc.id), [doc.id]);
  const s = sections[pos];
  const content = useMemo<JSONContent>(() => (s ? sectionToContent(s) : { type: "doc", content: [{ type: "paragraph" }] }), [s?.id, resetKey]); // eslint-disable-line react-hooks/exhaustive-deps
  // A slide with no brief is the user's own: what they type on it is the slide, so it counts as written. A planned slide
  // keeps its status when only its title or notes change, and the AI still writes it.
  const own = s && !s.intent ? { status: "done" as const } : {};
  const sl = theme?.slides;
  const block = !!sl?.titleBlock;
  return (
    <section aria-label={t("studio.canvas")} className="flex min-h-0 min-w-0 flex-col bg-surface-2">
      <div className="flex shrink-0 flex-wrap items-center gap-0.5 px-4 pt-2.5">
        <ToolButton showLabel icon={Plus} label={t("ribbon.newSlide")} disabled={!canEditStructure} onClick={onAdd} />
        <ToolButton showLabel icon={Copy} label={t("ribbon.duplicate")} disabled={!canEditStructure || !s} onClick={onDuplicate} />
        <ToolButton showLabel icon={Trash2} label={t("ribbon.delete")} disabled={!canEditStructure || !s || sections.length < 2} onClick={onDelete} />
        <ToolSeparator />
        <ToolButton showLabel icon={BarChart3} label={t("editor.insertData")} disabled={!editable || !s} onClick={onData} />
        <ToolButton showLabel icon={GitCompare} label={t("compare.button")} onClick={onCompare} />
      </div>
      <div className="grid min-h-0 flex-1 place-items-center overflow-auto px-7 py-5">
        {s ? (
          <div className={cn("sd-sheet slide-sheet aspect-video w-full max-w-[min(1100px,calc((100vh-24rem)*16/9))] overflow-auto rounded shadow-float", !sl && "bg-white text-neutral-900")} style={sheetStyle(theme)}>
            <div className={cn(block ? "px-8 py-5" : "px-8 pt-8")} style={block && sl ? { background: sl.accent } : undefined}>
              <input aria-label={t("outline.sectionTitle")} disabled={!editable} value={s.title} onChange={(e) => onChange(s.id, { title: e.target.value, ...own })} dir="auto"
                className="w-full bg-transparent text-[1.7rem] font-semibold tracking-tight outline-none" style={sl ? { color: block ? sl.bg : sl.title, fontFamily: font(theme?.fonts.heading, "sans-serif") } : undefined} />
              {sl && !block && <span aria-hidden className="mt-1 block h-1 w-12 rounded-full" style={{ background: sl.accent }} />}
            </div>
            <div className="px-8 pb-8 pt-3">
              <SlideBlocksEditor key={`${s.id}:${resetKey}`} content={content} editable={editable} onChange={(json) => onChange(s.id, { blocks: contentToBlocks(json), status: "done" })} />
            </div>
          </div>
        ) : (
          <div className="relative grid aspect-video w-full max-w-[min(1100px,calc((100vh-24rem)*16/9))] place-items-center rounded p-8 text-center shadow-float" style={{ background: sl?.bg ?? "#fff", color: sl?.text ?? "#5d6863" }}>
            <div><b className="title-serif mb-1.5 block text-[22px] font-medium">{t("studio.emptyDeck")}</b><span className="text-[14px]">{t(canEditStructure ? "studio.emptyDeckBody" : "studio.emptyDeckPlanning")}</span>
              {canEditStructure && <Button size="sm" className="mx-auto mt-4 flex" onClick={onAdd}><Plus aria-hidden />{t("editor.addSlide")}</Button>}</div>
          </div>
        )}
      </div>
      {notes && s && (
        <label className="block shrink-0 border-t border-border bg-surface px-4 py-2 text-sm">
          <span className="mb-1 block text-[12px] font-medium text-muted">{t("editor.notes")}</span>
          <textarea aria-label={t("editor.notes")} disabled={!editable} placeholder={t("editor.notesPlaceholder")} value={s.notes ?? ""} onChange={(e) => onChange(s.id, { notes: e.target.value || null, ...own })}
            className="h-14 w-full resize-none rounded-lg border border-border bg-bg px-2.5 py-2 outline-none" />
        </label>
      )}
      <nav aria-label={t("studio.slideStrip")} className="sd-film flex shrink-0 gap-2.5 overflow-x-auto px-5 pb-3 pt-2.5 [justify-content:safe_center]">
        {sections.map((x, i) => {
          const html = x.status === "outline" ? undefined : drawn.slide(i)?.html; // a planned slide shows its plan
          return <Thumb key={x.id} s={x} n={i + 1} theme={theme} active={i === pos} onClick={() => onSelect(i)} drawing={html && <SlideFrame html={html} css={drawn.css} rtl={drawn.rtl} docId={doc.id} />} />;
        })}
        <button type="button" aria-label={t("editor.addSlide")} disabled={!canEditStructure} onClick={onAdd}
          className="grid aspect-video w-[90px] shrink-0 place-items-center rounded-md border border-dashed border-border-strong bg-surface text-muted hover:bg-surface-2 disabled:opacity-50"><Plus className="size-4" aria-hidden /></button>
      </nav>
      <div className="flex h-10 shrink-0 items-center gap-4 border-t border-border bg-surface px-4 text-[13px] text-text-2">
        <button type="button" aria-pressed={notes} onClick={() => setNotes((x) => !x)} className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 hover:bg-surface-2"><PenLine className="size-4" aria-hidden />{t("studio.notes")}</button>
        <span className="flex-1" />
        {theme && <span className="text-muted">{t(`export.themes.${theme.id}`, { defaultValue: theme.name })}</span>}
        <span className="tabular-nums text-muted">{wordsLabel}</span>
        {s && <span className="tabular-nums">{t("editor.slideOf", { n: pos + 1, total: sections.length })}</span>}
      </div>
    </section>
  );
}

export const newSlide = (): Section => ({ id: newId(), title: "", level: 1, layout: "title_bullets", blocks: [], notes: null, status: "outline", intent: "" });
/** A copy of a slide with fresh ids (section and blocks), since ids must stay unique in a document. */
export const copySlide = (s: Section): Section => ({ ...s, id: newId(), blocks: s.blocks.map((b) => ({ ...b, id: newId() })) });
