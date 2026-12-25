import type { Editor } from "@tiptap/core";
import { useEditorState } from "@tiptap/react";
import * as Popover from "@radix-ui/react-popover";
import { BarChart3, Bold, Captions, ChartLine, ChartPie, ChartScatter, ChevronDown, Columns3, Ellipsis, FileSpreadsheet, Image, ImageUp, Italic, LayoutTemplate, List, ListOrdered, Rows3, Sparkles, Square, Table, TableProperties, Trash2, Type, type LucideIcon } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useQuickActions } from "@/features/refine/useRefine";
import { ToolMenu, type MenuItems } from "@/components/Menu";
import { ToolButton, ToolSeparator } from "@/components/tools";
import type { Block, ChartSpec, SlideLayout } from "@/lib/document";
import { useSeconds } from "@/lib/seconds";
import type { TableChange } from "./fields";
import { LayoutPicker } from "./LayoutPicker";
import { KIND_ICONS, KIND_LABELS, type InsertKind } from "./SlideSlashMenu";
import { kindOf, setKind, type TextKind } from "./text";

/** The floating bar above the slide. What it holds follows what is chosen on the slide. */
export const Bar = ({ label, children }: { label: string; children: ReactNode }) => (
  <div role="toolbar" aria-label={label} className="flex h-9 max-w-full items-center gap-px overflow-x-auto rounded-lg bg-surface px-0.5 shadow-[0_0_0_1px_var(--border)] [scrollbar-width:none]">{children}</div>
);

export const PICTURE_TYPES = "image/png,image/jpeg,image/gif,image/webp";

/** A small sheet under a toolbar button. */
function Drop({ label, icon: Icon, value, width, disabled, children }: { label: string; icon: LucideIcon; value: string; width: string; disabled?: boolean; children: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger disabled={disabled} aria-label={`${label}: ${value}`} className="inline-flex h-tool shrink-0 items-center gap-1.5 whitespace-nowrap rounded-tool px-2.5 text-[0.8125rem] text-text-2 transition-colors hover:bg-fill hover:text-text disabled:opacity-40 data-[state=open]:bg-fill [&_svg]:size-4">
        <Icon aria-hidden /><span className="@max-[37.5rem]/stage:hidden">{value}</span><ChevronDown aria-hidden className="!size-3.5 text-muted" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="end" sideOffset={8} collisionPadding={8} aria-label={label} style={{ width }}
          className="sd-menu z-50 max-h-[var(--radix-popover-content-available-height)] overflow-y-auto rounded-[10px] bg-surface p-3 shadow-float outline-none">{children(() => setOpen(false))}</Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** Nothing chosen: put something on the slide, or change its layout. */
export function InsertTools({ layout, onLayout, onText, onInsert, onPicture }: {
  layout: SlideLayout; onLayout: (l: SlideLayout) => void; onText: (kind: TextKind) => void; onInsert: (kind: InsertKind) => void; onPicture: () => void;
}) {
  const { t } = useTranslation("create");
  const more: MenuItems = [
    ...(["quote", "callout", "equation", "diagram"] as const).map((k) => ({ key: k, label: t(KIND_LABELS[k]), icon: KIND_ICONS[k], onSelect: () => onText(k) })),
    null, { key: "data", label: t("editor.insertData"), icon: FileSpreadsheet, onSelect: () => onInsert("data") },
  ];
  const item = (icon: LucideIcon, label: string, onClick: () => void) => <ToolButton icon={icon} label={label} showLabel="wide" onClick={onClick} />;
  return (
    <Bar label={t("slide.insertTools")}>
      {item(Type, t("slash.text"), () => onText("paragraph"))}
      {item(List, t("slide.list"), () => onText("bullets"))}
      {item(Table, t("slash.table"), () => onInsert("table"))}
      {item(BarChart3, t("slash.chart"), () => onInsert("chart"))}
      {item(Image, t("slash.picture"), onPicture)}
      <ToolMenu label={t("slide.more")} icon={Ellipsis} items={more} align="center" />
      <ToolSeparator />
      <Drop label={t("editor.layout")} icon={LayoutTemplate} value={t(`layouts.${layout}`)} width="360px">
        {(close) => <LayoutPicker value={layout} onPick={(l) => { onLayout(l); close(); }} />}
      </Drop>
    </Bar>
  );
}

const KINDS: TextKind[] = ["paragraph", "heading", "bullets", "numbered", "quote", "callout"];

/** Text is being edited. `blocks` offers kinds of text; a single line has only bold and italic. */
export function TextTools({ editor, blocks, rich, onRewrite }: { editor: Editor; blocks: boolean; rich: boolean; onRewrite: ((action: string | null) => void) | null }) {
  const { t } = useTranslation("create");
  const now = useEditorState({ editor, selector: ({ editor: e }) => ({ kind: kindOf(e), bold: e.isActive("bold"), italic: e.isActive("italic") }) });
  const actions = useQuickActions();
  const hold = (e: React.MouseEvent) => e.preventDefault(); // the caret stays in the text
  const rewrite: MenuItems = [
    ...(actions.data ?? []).filter((a) => !a.needs.includes("language")).map((a) => ({ key: a.key, label: t(`refine.actions.${a.key}`, { defaultValue: a.label }), onSelect: () => onRewrite?.(a.key) })),
    null, { key: "ask", label: t("slide.sayWhat"), icon: Sparkles, onSelect: () => onRewrite?.(null) },
  ];
  return (
    <Bar label={t("slide.textTools")}>
      {blocks && <>
        <ToolMenu label={t("slide.kind")} value={t(KIND_LABELS[now.kind])} className="min-w-[116px] justify-between" items={KINDS.map((k) => ({ key: k, label: t(KIND_LABELS[k]), icon: KIND_ICONS[k], checked: k === now.kind, onSelect: () => { if (k !== now.kind) setKind(editor, k); } }))} />
        <ToolSeparator />
      </>}
      {rich && <>
        <ToolButton icon={Bold} label={t("slide.bold")} keys="mod+b" pressed={now.bold} onMouseDown={hold} onClick={() => editor.chain().focus().toggleBold().run()} />
        <ToolButton icon={Italic} label={t("slide.italic")} keys="mod+i" pressed={now.italic} onMouseDown={hold} onClick={() => editor.chain().focus().toggleItalic().run()} />
      </>}
      {blocks && <>
        <ToolSeparator />
        <ToolButton icon={List} label={t("slash.bullets")} pressed={now.kind === "bullets"} onMouseDown={hold} onClick={() => setKind(editor, "bullets")} />
        <ToolButton icon={ListOrdered} label={t("slash.numbered")} pressed={now.kind === "numbered"} onMouseDown={hold} onClick={() => setKind(editor, "numbered")} />
      </>}
      {onRewrite && <>{(blocks || rich) && <ToolSeparator />}<ToolMenu label={t("slide.rewrite")} icon={Sparkles} value={t("slide.rewrite")} items={rewrite} /></>}
    </Bar>
  );
}

/** A table cell is being edited. */
export function TableTools({ rows, columns, header, onChange, onDelete }: { rows: number; columns: number; header: boolean; onChange: (what: TableChange) => void; onDelete: () => void }) {
  const { t } = useTranslation("create");
  const item = (what: TableChange, disabled = false) => ({ key: what, label: t(`slide.table.${what}`), disabled, onSelect: () => onChange(what) });
  return (
    <Bar label={t("slide.tableTools")}>
      <ToolMenu label={t("slide.table.row")} icon={Rows3} value={t("slide.table.row")} items={[item("rowAbove"), item("rowBelow"), null, { ...item("deleteRow", header || rows < 2), danger: true }]} />
      <ToolMenu label={t("slide.table.column")} icon={Columns3} value={t("slide.table.column")} items={[item("columnBefore"), item("columnAfter"), null, { ...item("deleteColumn", columns < 2), danger: true }]} />
      <ToolSeparator />
      <ToolButton icon={Trash2} label={t("slide.table.delete")} onClick={onDelete} />
    </Bar>
  );
}

export const CHART_ICONS: Record<ChartSpec["type"], LucideIcon> = { bar: BarChart3, line: ChartLine, pie: ChartPie, scatter: ChartScatter };

export function ChartTools({ chart, dataOpen, onType, onData, onDelete }: { chart: ChartSpec; dataOpen: boolean; onType: (type: ChartSpec["type"]) => void; onData: () => void; onDelete: () => void }) {
  const { t } = useTranslation("create");
  return (
    <Bar label={t("slide.chartTools")}>
      <ToolMenu label={t("block.chartType")} icon={CHART_ICONS[chart.type]} value={t(`block.chart_${chart.type}`)}
        items={(Object.keys(CHART_ICONS) as ChartSpec["type"][]).map((k) => ({ key: k, label: t(`block.chart_${k}`), icon: CHART_ICONS[k], checked: k === chart.type, onSelect: () => onType(k) }))} />
      <ToolSeparator />
      <ToolButton icon={TableProperties} label={t("slide.editData")} showLabel pressed={dataOpen} onClick={onData} />
      <ToolSeparator />
      <ToolButton icon={Trash2} label={t("slide.deleteChart")} keys="Delete" onClick={onDelete} />
    </Bar>
  );
}

type Picture = Extract<Block, { type: "image" }>;
export function PictureTools({ picture, busy, onReplace, onChange, onDelete }: { picture: Picture; busy: boolean; onReplace: () => void; onChange: (patch: Partial<Picture>) => void; onDelete: () => void }) {
  const { t } = useTranslation("create");
  return (
    <Bar label={t("slide.pictureTools")}>
      <ToolButton icon={ImageUp} label={t(busy ? "block.uploading" : "block.replaceImage")} showLabel disabled={busy} onClick={onReplace} />
      <ToolSeparator />
      <Drop label={t("slide.describe")} icon={Captions} value={t("slide.describe")} width="300px">
        {(close) => (
          <form className="space-y-3 text-[0.8125rem]" onSubmit={(e) => { e.preventDefault(); close(); }}>
            <label className="block"><span className="mb-1 block font-medium">{t("block.caption")}</span><input value={picture.caption ?? ""} dir="auto" onChange={(e) => onChange({ caption: e.target.value || null })} className="h-9 w-full rounded-tool border px-2.5" /></label>
            <label className="block"><span className="mb-1 block font-medium">{t("slide.forScreenReaders")}</span><textarea rows={3} value={picture.alt} dir="auto" onChange={(e) => onChange({ alt: e.target.value })} className="w-full resize-none rounded-tool border px-2.5 py-1.5" /></label>
            <button type="submit" className="sr-only">{t("export.close")}</button>
          </form>
        )}
      </Drop>
      <ToolSeparator />
      <ToolButton icon={Trash2} label={t("slide.deletePicture")} keys="Delete" onClick={onDelete} />
    </Bar>
  );
}

/** The AI is writing: what it is doing, how far it is, and Stop. */
const Seconds = ({ since }: { since: number }) => { const { t } = useTranslation("create"); return <span aria-hidden className="shrink-0 text-[0.78125rem] tabular-nums text-muted">{t("assistant.seconds", { count: useSeconds(since) })}</span>; };

export function WritingTools({ label, progress, since, onStop }: { label: string; /** From 0 to 1, or null when nothing says how far it is. */ progress: number | null; /** Show how long it has been going on. */ since?: number; onStop: () => void }) {
  const { t } = useTranslation("create");
  const turn = 2 * Math.PI * 8, asked = useRef(false);
  const [stopping, setStopping] = useState(false);
  return (
    <div className="flex h-9 max-w-full items-center gap-3 rounded-lg bg-surface ps-3 pe-0.5 shadow-[0_0_0_1px_var(--border)]">
      {progress !== null && <svg viewBox="0 0 20 20" className="size-5 shrink-0 -rotate-90" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}>
        <circle cx="10" cy="10" r="8" fill="none" strokeWidth="3" className="stroke-border-strong" />
        <circle cx="10" cy="10" r="8" fill="none" strokeWidth="3" strokeLinecap="round" className="stroke-brass transition-[stroke-dashoffset] duration-500" strokeDasharray={turn} strokeDashoffset={turn * (1 - Math.max(0.04, Math.min(1, progress)))} />
      </svg>}
      <span role="status" aria-live="polite" dir="auto" className="min-w-0 truncate text-[0.84375rem]">{stopping ? t("slide.stopping") : label}</span>
      {since !== undefined && <Seconds since={since} />}
      <ToolButton icon={Square} label={t("outline.stop")} showLabel disabled={stopping} className="[&_svg]:size-3 [&_svg]:fill-current shadow-[inset_0_0_0_1px_var(--border-strong)]" onClick={() => { if (asked.current) return; asked.current = true; setStopping(true); onStop(); }} />
    </div>
  );
}
