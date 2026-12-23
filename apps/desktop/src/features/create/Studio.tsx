import { ArrowLeft, ArrowUp, Check, FileText, ShieldCheck, X } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { Select } from "@/components/Select";
import { cn } from "@/lib/cn";
import { MiniPage, MiniSlide, PAGE_FOR_TEMPLATE, paletteOf } from "./minis";
import type { TemplateInfo } from "./hooks";
import { SourcePicker } from "./SourcePicker";
import { ThemeThumb, type ThemeInfo } from "./ThemeThumb";

export type StudioTab = "assistant" | "outline" | "design";

/** A document's top bar: back to Create, what this is, its title, then the page's own status and actions. */
export function StudioTopBar({ children }: { children: ReactNode }) {
  const { t } = useTranslation("create");
  return (
    <header className="flex h-14 shrink-0 items-center gap-2.5 border-b border-border bg-surface px-4">
      <Link to="/create" className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg px-2 text-sm text-muted hover:bg-surface-2 hover:text-text">
        <ArrowLeft className="size-4 rtl:scale-x-[-1]" aria-hidden />{t("studio.back")}
      </Link>
      <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-brass-rule bg-brass-wash px-2.5 py-0.5 text-xs font-semibold text-brass-ink">
        <FileText className="size-3.5" aria-hidden />{t("kinds.document")}
      </span>
      {children}
    </header>
  );
}

/** `fit` makes it as wide as its text, so that what stands next to it belongs to it. */
export function TitleField({ value, onChange, placeholder, disabled, fit }: { value: string; onChange: (v: string) => void; placeholder?: string; disabled?: boolean; fit?: boolean }) {
  const { t } = useTranslation("create");
  return (
    <input aria-label={t("editor.title")} title={fit ? value : undefined} size={fit ? Math.max(8, (value || placeholder || "").length) : undefined} value={value} placeholder={placeholder} disabled={disabled} onChange={(e) => onChange(e.target.value)} dir="auto"
      className={cn("rounded-lg border border-transparent bg-transparent px-2 py-1.5 text-[15px] font-semibold outline-none hover:border-border focus:border-border-strong focus:bg-bg", fit ? "min-w-0 max-w-[min(560px,38vw)] shrink truncate [field-sizing:content]" : "min-w-[200px] max-w-[560px] flex-1")} />
  );
}

/** Assistant, Outline, Design: the three things you do to a piece of work, as tabs over the left panel. */
export function StudioTabs({ tab, onTab }: { tab: StudioTab; onTab: (t: StudioTab) => void }) {
  const { t } = useTranslation("create");
  const tabs: StudioTab[] = ["assistant", "outline", "design"];
  return (
    <div role="tablist" aria-label={t("studio.panel")} className="flex shrink-0 gap-0.5 border-b border-border px-3.5 pt-2.5">
      {tabs.map((k) => (
        <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => onTab(k)}
          className={cn("-mb-px border-b-2 px-3 py-2 text-[14px] font-medium", tab === k ? "border-brass text-text" : "border-transparent text-muted hover:text-text")}>
          {t(`studio.${k}`)}
        </button>
      ))}
    </div>
  );
}

/** A centred invitation in an empty panel or canvas. */
export function Hello({ title, body, children }: { title: string; body: string; children?: ReactNode }) {
  return (
    <div className="m-auto px-2.5 pb-8 pt-2.5 text-center">
      <h2 className="title-serif mb-2 text-[28px] leading-tight">{title}</h2>
      <p className="text-[14.5px] leading-normal text-muted">{body}</p>
      {children}
    </div>
  );
}

const slideThemes = (themes: ThemeInfo[], keep?: string | null) => themes.filter((x) => x.kinds.length === 0 || x.kinds.includes("slides") || x.id === keep);

/** Themes as drawn slides (or pages), two columns. Choosing one never rewrites any text. */
export function ThemeGallery({ themes, value, onPick, slides, disabled }: { themes: ThemeInfo[]; value: string | null; onPick: (id: string) => void; slides: boolean; disabled?: boolean }) {
  const { t } = useTranslation("create");
  const list = slides ? slideThemes(themes, value) : themes.filter((x) => x.kinds.length === 0 || !x.kinds.every((k) => k === "slides") || x.id === value);
  return (
    <div role="radiogroup" aria-label={t("export.theme")} className="grid grid-cols-2 gap-2.5">
      {list.map((x) => {
        const name = t(`export.themes.${x.id}`, { defaultValue: x.name });
        const on = x.id === value;
        return (
          <button key={x.id} type="button" role="radio" aria-checked={on} aria-label={name} disabled={disabled} onClick={() => onPick(x.id)}
            className={cn("relative rounded-[10px] border-2 p-0.5 text-start disabled:opacity-50", on ? "border-brass" : "border-transparent hover:border-border-strong")}>
            {slides ? <MiniSlide p={paletteOf(x)} s={{ t: "title", title: name }} className="rounded-[7px] border border-border" /> : <ThemeThumb theme={x} slides={false} />}
            {on && <span className="absolute end-2 top-2 grid size-[22px] place-items-center rounded-full bg-brass text-white" aria-hidden><Check className="size-3.5" strokeWidth={3} /></span>}
            <small className="block truncate px-0.5 pt-1 text-[12px] text-muted" aria-hidden>{name}</small>
          </button>
        );
      })}
    </div>
  );
}

/** Document templates as drawn pages, plus Blank. */
export function TemplateGallery({ templates, value, onPick }: { templates: TemplateInfo[]; value: string | null; onPick: (t: TemplateInfo | null) => void }) {
  const { t } = useTranslation("create");
  const label = (x: TemplateInfo) => t(`templates.${x.id}.label`, { defaultValue: x.label });
  const tile = (key: string, name: string, on: boolean, art: ReactNode, pick: () => void) => (
    <button key={key} type="button" aria-pressed={on} onClick={pick} className={cn("relative rounded-[10px] border-2 p-1 text-start", on ? "border-brass" : "border-transparent hover:border-border-strong")}>
      {art}
      {on && <span className="absolute start-2 top-2 grid size-[22px] place-items-center rounded-full bg-brass text-white" aria-hidden><Check className="size-3.5" strokeWidth={3} /></span>}
      <small className="block truncate px-0.5 pt-1.5 text-[12.5px] text-text-2">{name}</small>
    </button>
  );
  return (
    <div className="grid grid-cols-2 gap-2.5">
      {tile("blank", t("gallery.blank"), value === null, <span className="sd-paper" aria-hidden style={{ boxShadow: "0 0 0 1px var(--border)" }} />, () => onPick(null))}
      {templates.map((x) => tile(x.id, label(x), value === x.id, <MiniPage v={PAGE_FOR_TEMPLATE[x.id] ?? "report"} title={label(x)} />, () => onPick(x)))}
    </div>
  );
}

/** Where you describe what you want: what is attached (template, sources), the text, and the few settings that
 *  shape the draft. Enter sends; Shift+Enter starts a new line. */
export function Composer({ value, onChange, placeholder, onSend, sendLabel, busy, attached, chosen, onSources, settings }: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  onSend: () => void;
  sendLabel: string;
  busy?: boolean;
  attached?: ReactNode;
  chosen: string[];
  onSources: (ids: string[]) => void;
  settings?: ReactNode;
}) {
  const { t } = useTranslation("create");
  const can = value.trim().length > 0 && !busy;
  return (
    <div className="relative mx-4 mb-3 rounded-[14px] border-[1.5px] border-border-strong bg-surface px-3 pb-2 pt-2.5 transition-[border-color,box-shadow] focus-within:border-brass focus-within:shadow-[0_0_0_3px_var(--brass-wash)]">
      {attached && <div className="mb-2 flex flex-wrap gap-2">{attached}</div>}
      <label className="block">
        <span className="sr-only">{t("gallery.describe")}</span>
        <textarea rows={2} value={value} placeholder={placeholder} disabled={busy} dir="auto" onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); if (can) onSend(); } }}
          className="sd-bare block min-h-[46px] w-full resize-none border-0 bg-transparent leading-[1.45] shadow-none outline-none focus:shadow-none" />
      </label>
      <div className="mt-0.5 flex items-center gap-1">
        <SourcePicker compact chosen={chosen} onChange={onSources} disabled={busy} />
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-0.5">{settings}</div>
        <button type="button" aria-label={sendLabel} title={sendLabel} disabled={!can} onClick={onSend}
          className="grid size-[34px] shrink-0 place-items-center rounded-full bg-accent text-accent-contrast hover:bg-accent-hover disabled:bg-surface-2 disabled:text-muted">
          <ArrowUp className="size-4" aria-hidden />
        </button>
      </div>
    </div>
  );
}

/** A small attached thing in the composer (a template, a source) that can be taken off again. */
export function Chip({ children, onRemove, removeLabel }: { children: ReactNode; onRemove: () => void; removeLabel: string }) {
  return (
    <span className="flex max-w-full items-center gap-2 rounded-[9px] border border-border bg-bg py-1 pe-1.5 ps-1 text-[12px]">
      {children}
      <button type="button" aria-label={removeLabel} onClick={onRemove} className="grid rounded p-0.5 text-muted hover:text-text"><X className="size-3.5" aria-hidden /></button>
    </span>
  );
}

/** A quiet dropdown for the composer's settings row. */
export function MiniSelect<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return <Select size="sm" aria-label={label} value={value} onChange={onChange} options={options} className="gap-1 border-transparent bg-transparent px-1 hover:border-border" />;
}

export function Privacy() {
  const { t } = useTranslation("create");
  return <p className="flex items-center gap-1.5 px-[18px] pb-3 text-[12px] text-muted"><ShieldCheck className="size-3.5 shrink-0" aria-hidden />{t("studio.privacy")}</p>;
}
