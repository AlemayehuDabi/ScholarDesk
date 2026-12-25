import * as Popover from "@radix-ui/react-popover";
import { ChevronDown, SlidersHorizontal } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { NumberField } from "@/components/NumberField";
import { Select } from "@/components/Select";
import { Button } from "@/components/ui";
import { cn } from "@/lib/cn";
import type { DocSettings } from "@/lib/document";
import { controlsActive, NO_CONTROLS, type Controls } from "@/features/refine/types";

const STEPS = [-2, -1, 0, 1, 2] as const;
export const stepKey = (v: number) => (v < 0 ? `n${-v}` : v > 0 ? `p${v}` : "zero");
const LEVELS = ["school", "undergrad", "graduate", "expert"] as const;
const TONES = ["neutral", "formal", "friendly", "persuasive"] as const;

const Row = ({ name, children }: { name: string; children: ReactNode }) => (
  <label className="grid grid-cols-[104px_minmax(0,1fr)] items-center gap-2 text-[0.8125rem]"><span className="text-text-2">{name}</span>{children}</label>
);

/** How the assistant writes: for the next change to a slide, and for the slides it still has to write. */
export function StyleMenu({ controls, onControls, settings, onSettings, written, planned, disabled, onApply }: {
  controls: Controls; onControls: (c: Controls) => void;
  settings: DocSettings; onSettings: (patch: Partial<DocSettings>) => void;
  /** Some slides are written, so there is something to change. */
  written: boolean;
  /** There are slides already: their number is no longer a setting. */
  planned: boolean;
  disabled: boolean;
  /** Rewrite the open slide with only these choices, without a message. */
  onApply: (() => void) | null;
}) {
  const [open, setOpen] = useState(false);
  const { t } = useTranslation("create");
  const on = written && controlsActive(controls);
  const steps = (key: "formality" | "length") => STEPS.map((v) => ({ value: String(v), label: t(`refine.${key}Steps.${stepKey(v)}`) }));
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger className={cn("inline-flex h-tool items-center gap-1.5 rounded-tool px-2 text-[0.8125rem] text-text-2 hover:bg-fill hover:text-text data-[state=open]:bg-fill [&_svg]:size-4", on && "bg-brass-wash text-brass-ink hover:bg-brass-wash hover:text-brass-ink")}>
        <SlidersHorizontal aria-hidden />{t("assistant.style")}{on && <span className="sr-only">{t("assistant.styleOn")}</span>}<ChevronDown aria-hidden className="!size-3.5 opacity-70" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="start" side="top" sideOffset={8} collisionPadding={8} aria-label={t("assistant.style")}
          className="sd-menu z-50 max-h-[var(--radix-popover-content-available-height)] w-[304px] space-y-5 overflow-y-auto rounded-[10px] bg-surface p-4 shadow-float outline-none">
          {written && (
            <section className="space-y-2">
              <div className="flex min-h-5 items-baseline gap-2"><h3 className="font-sans text-[0.8125rem] font-semibold">{t("assistant.nextChange")}</h3>
                {on && <button type="button" onClick={() => onControls(NO_CONTROLS)} className="ms-auto rounded-sm text-[0.78125rem] text-muted underline underline-offset-[3px] hover:text-text">{t("refine.resetControls")}</button>}</div>
              <Row name={t("refine.formality")}><Select size="sm" className="w-full" aria-label={t("refine.formality")} value={String(controls.formality)} onChange={(v) => onControls({ ...controls, formality: Number(v) })} options={steps("formality")} /></Row>
              <Row name={t("refine.length")}><Select size="sm" className="w-full" aria-label={t("refine.length")} value={String(controls.length)} onChange={(v) => onControls({ ...controls, length: Number(v) })} options={steps("length")} /></Row>
              <Row name={t("refine.level")}><Select size="sm" className="w-full" aria-label={t("refine.level")} value={controls.level ?? ""} onChange={(v) => onControls({ ...controls, level: (v || null) as Controls["level"] })}
                options={[{ value: "", label: t("refine.levelKeep") }, ...LEVELS.map((l) => ({ value: l as string, label: t(`levels.${l}`) }))]} /></Row>
              {on && <Button size="sm" variant="secondary" className="w-full" disabled={disabled || !onApply} onClick={() => { setOpen(false); onApply?.(); }}>{t("assistant.rewriteSlide")}</Button>}
            </section>
          )}
          <section className="space-y-2">
            <h3 className="font-sans text-[0.8125rem] font-semibold">{t("assistant.newSlides")}</h3>
            <Row name={t("gallery.tone")}><Select size="sm" className="w-full" disabled={disabled} aria-label={t("gallery.tone")} value={settings.tone ?? "neutral"} onChange={(tone) => onSettings({ tone: tone as DocSettings["tone"] })} options={TONES.map((x) => ({ value: x as string, label: t(`tones.${x}`) }))} /></Row>
            <Row name={t("gallery.level")}><Select size="sm" className="w-full" disabled={disabled} aria-label={t("gallery.level")} value={settings.readingLevel ?? "undergrad"} onChange={(l) => onSettings({ readingLevel: l as DocSettings["readingLevel"] })} options={LEVELS.map((x) => ({ value: x as string, label: t(`levels.${x}`) }))} /></Row>
            {!planned && <Row name={t("gallery.slideCount")}><NumberField label={t("gallery.slideCount")} value={settings.slideCount ?? 10} min={1} max={100} onChange={(n) => onSettings({ slideCount: n })} /></Row>}
          </section>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
