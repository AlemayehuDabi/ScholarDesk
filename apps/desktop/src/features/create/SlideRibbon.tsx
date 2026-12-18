import { BarChart3, Copy, GitCompare, Plus, Redo2, Sparkles, Trash2, Undo2, type LucideIcon } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Select } from "@/components/Select";
import { cn } from "@/lib/cn";
import type { Section, SlideLayout } from "@/lib/document";
import { ThemeThumb, type ThemeInfo } from "./ThemeThumb";

export const LAYOUTS: SlideLayout[] = ["title", "title_bullets", "two_column", "image_text", "chart", "quote", "section_header", "table"];
const TABS = ["home", "insert", "design"] as const;
type Tab = (typeof TABS)[number];

/** One large ribbon button: an icon over a short label (the way a desktop presentation app lays them out). */
function RibbonButton({ icon: Icon, label, onClick, disabled }: { icon: LucideIcon; label: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} className="flex min-w-[62px] flex-col items-center justify-center gap-1 rounded-md border border-transparent px-2 py-1.5 text-[12px] text-text-2 transition-colors hover:border-border hover:bg-surface disabled:cursor-not-allowed disabled:opacity-45 [&_svg]:size-[22px]">
      <Icon aria-hidden />
      <span className="max-w-[84px] text-center leading-tight">{label}</span>
    </button>
  );
}
const Group = ({ children }: { children: ReactNode }) => <div className="flex items-center gap-1 border-e border-border px-2.5 last:border-e-0">{children}</div>;

/** The ribbon for a slide deck: Home (slides, layout), Insert (data), Design (themes, live on the user's own slides) and
 *  the AI actions on Home. Everything here already exists elsewhere in the editor; the ribbon only gathers it. */
export function SlideRibbon({ disabled, slide, themes, themeId, canDelete, onUndo, onRedo, onNewSlide, onDuplicate, onDelete, onLayout, onTheme, onData, onRefine, onCompare }: {
  disabled: boolean;
  slide: Section | undefined;
  themes: ThemeInfo[];
  themeId: string;
  canDelete: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onNewSlide: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onLayout: (layout: SlideLayout) => void;
  onTheme: (id: string) => void;
  onData: () => void;
  onRefine: () => void;
  onCompare: () => void;
}) {
  const { t } = useTranslation("create");
  const [tab, setTab] = useState<Tab>("home");
  const uid = useId();
  const gallery = themes.filter((x) => x.kinds.length === 0 || x.kinds.includes("slides") || x.id === themeId);
  return (
    <div className="-mx-5 mt-1 border-t border-border bg-surface-2">
      <div role="tablist" aria-label={t("ribbon.label")} className="flex gap-0.5 px-4 pt-1.5">
        {TABS.map((k) => (
          <button key={k} type="button" role="tab" id={`${uid}-${k}`} aria-selected={tab === k} aria-controls={`${uid}-panel`} onClick={() => setTab(k)}
            className={cn("rounded-t-md px-3.5 py-1.5 text-[13px]", tab === k ? "bg-bg font-medium text-text" : "text-muted hover:bg-surface hover:text-text")}>
            {t(`ribbon.${k}`)}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`${uid}-panel`} aria-labelledby={`${uid}-${tab}`} className="flex min-h-[88px] items-stretch overflow-x-auto border-t border-border bg-bg px-2 py-2">
        {tab === "home" && (
          <>
            <Group>
              <RibbonButton icon={Undo2} label={t("editor.undo")} disabled={disabled} onClick={onUndo} />
              <RibbonButton icon={Redo2} label={t("editor.redo")} disabled={disabled} onClick={onRedo} />
            </Group>
            <Group>
              <RibbonButton icon={Plus} label={t("ribbon.newSlide")} disabled={disabled} onClick={onNewSlide} />
              <RibbonButton icon={Copy} label={t("ribbon.duplicate")} disabled={disabled || !slide} onClick={onDuplicate} />
              <RibbonButton icon={Trash2} label={t("ribbon.delete")} disabled={disabled || !slide || !canDelete} onClick={onDelete} />
            </Group>
            <Group>
              <label className="sr-only" htmlFor="slide-layout">{t("editor.layout")}</label>
              <Select id="slide-layout" size="sm" className="h-8 min-w-[10.5rem] text-sm" disabled={disabled || !slide} value={slide?.layout ?? "title_bullets"}
                onChange={(layout) => onLayout(layout as SlideLayout)} options={LAYOUTS.map((l) => ({ value: l as string, label: t(`layouts.${l}`) }))} />
            </Group>
            <Group>
              <RibbonButton icon={Sparkles} label={t("refine.button")} disabled={disabled} onClick={onRefine} />
              <RibbonButton icon={GitCompare} label={t("compare.button")} onClick={onCompare} />
            </Group>
          </>
        )}
        {tab === "insert" && <Group><RibbonButton icon={BarChart3} label={t("editor.insertData")} disabled={disabled} onClick={onData} /></Group>}
        {tab === "design" && (
          <div role="radiogroup" aria-label={t("export.theme")} className="flex items-start gap-2 px-1.5">
            {gallery.map((x) => {
              const name = t(`export.themes.${x.id}`, { defaultValue: x.name });
              const on = x.id === themeId;
              return (
                <button key={x.id} type="button" role="radio" aria-checked={on} aria-label={name} disabled={disabled} onClick={() => onTheme(x.id)}
                  className={cn("w-[88px] shrink-0 rounded-lg border-2 p-0.5 text-center disabled:opacity-50", on ? "border-brass" : "border-transparent hover:border-border-strong")}>
                  <ThemeThumb theme={x} slides />
                  <span className="mt-0.5 block truncate text-[11px] text-text-2" aria-hidden>{name}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
