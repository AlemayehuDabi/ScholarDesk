import { Check, X } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import { MiniSlide, paletteOf } from "./minis";
import type { ThemeInfo } from "./ThemeThumb";

/** `fit` makes it as wide as its text, so that what stands next to it belongs to it. */
export function TitleField({ value, onChange, placeholder, disabled, fit }: { value: string; onChange: (v: string) => void; placeholder?: string; disabled?: boolean; fit?: boolean }) {
  const { t } = useTranslation("create");
  return (
    <input aria-label={t("editor.title")} title={fit ? value : undefined} size={fit ? Math.max(8, (value || placeholder || "").length) : undefined} value={value} placeholder={placeholder} disabled={disabled} onChange={(e) => onChange(e.target.value)} dir="auto"
      className={cn("rounded-lg border border-transparent bg-transparent px-2 py-1.5 text-[0.9375rem] font-semibold outline-none hover:border-border focus:border-border-strong focus:bg-bg", fit ? "min-w-0 max-w-[min(560px,38vw)] shrink truncate [field-sizing:content]" : "min-w-[200px] max-w-[560px] flex-1")} />
  );
}

/** The themes for presentations as drawn slides, two columns. Choosing one never rewrites any text. */
export function ThemeGallery({ themes, value, onPick, disabled }: { themes: ThemeInfo[]; value: string | null; onPick: (id: string) => void; /** Always: documents choose theirs in `pages/PagePicker`. */ slides: true; disabled?: boolean }) {
  const { t } = useTranslation("create");
  const list = themes.filter((x) => x.kinds.length === 0 || x.kinds.includes("slides") || x.id === value);
  return (
    <div role="radiogroup" aria-label={t("export.theme")} className="grid grid-cols-2 gap-2.5">
      {list.map((x) => {
        const name = t(`export.themes.${x.id}`, { defaultValue: x.name });
        const on = x.id === value;
        return (
          <button key={x.id} type="button" role="radio" aria-checked={on} aria-label={name} disabled={disabled} onClick={() => onPick(x.id)}
            className={cn("relative rounded-[10px] border-2 p-0.5 text-start disabled:opacity-50", on ? "border-brass" : "border-transparent hover:border-border-strong")}>
            <MiniSlide p={paletteOf(x)} s={{ t: "title", title: name }} className="rounded-[7px] border border-border" />
            {on && <span className="absolute end-2 top-2 grid size-[22px] place-items-center rounded-full bg-brass text-white" aria-hidden><Check className="size-3.5" strokeWidth={3} /></span>}
            <small className="block truncate px-0.5 pt-1 text-[0.78125rem] text-muted" aria-hidden>{name}</small>
          </button>
        );
      })}
    </div>
  );
}

/** A small attached thing (a source) that can be taken off again. */
export function Chip({ children, onRemove, removeLabel }: { children: ReactNode; onRemove: () => void; removeLabel: string }) {
  return (
    <span className="flex max-w-full items-center gap-2 rounded-[9px] border border-border bg-bg py-1 pe-1.5 ps-1 text-[0.78125rem]">
      {children}
      <button type="button" aria-label={removeLabel} onClick={onRemove} className="grid rounded p-0.5 text-muted hover:text-text"><X className="size-3.5" aria-hidden /></button>
    </span>
  );
}
