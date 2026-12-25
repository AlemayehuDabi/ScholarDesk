import * as Popover from "@radix-ui/react-popover";
import { ChevronDown, SlidersHorizontal } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Select } from "@/components/Select";
import { Button } from "@/components/ui";
import { cn } from "@/lib/cn";
import { controlsActive, NO_CONTROLS, type Controls } from "./types";

const LEVELS = ["school", "undergrad", "graduate", "expert"] as const;
const stepKey = (v: number) => (v < 0 ? `n${-v}` : v > 0 ? `p${v}` : "zero");

/** Tone, length and reading level of the next change (PRODUCT 4.2), in a small sheet at the message box. */
export function ControlsEditor({ value, onChange, onApply }: { value: Controls; onChange: (c: Controls) => void; /** Rewrite with only these choices, without a message. */ onApply: (() => void) | null }) {
  const { t } = useTranslation("create");
  const [open, setOpen] = useState(false), on = controlsActive(value);
  const row = (name: string, now: string, options: { value: string; label: string }[], pick: (v: string) => void) => (
    <label className="grid grid-cols-[104px_minmax(0,1fr)] items-center gap-2 text-[0.8125rem]"><span className="text-text-2">{name}</span><Select size="sm" className="w-full" aria-label={name} value={now} onChange={pick} options={options} /></label>
  );
  const steps = (key: "formality" | "length") => row(t(`refine.${key}`), String(value[key]), [-2, -1, 0, 1, 2].map((v) => ({ value: String(v), label: t(`refine.${key}Steps.${stepKey(v)}`) })), (v) => onChange({ ...value, [key]: Number(v) }));
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger className={cn("inline-flex h-tool items-center gap-1.5 rounded-tool px-2 text-[0.8125rem] text-text-2 hover:bg-fill hover:text-text data-[state=open]:bg-fill [&_svg]:size-4", on && "bg-brass-wash text-brass-ink hover:bg-brass-wash hover:text-brass-ink")}>
        <SlidersHorizontal aria-hidden />{t("assistant.style")}{on && <span className="sr-only">{t("assistant.styleOn")}</span>}<ChevronDown aria-hidden className="!size-3.5 opacity-70" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="start" side="top" sideOffset={8} collisionPadding={8} aria-label={t("refine.controls")} className="sd-menu z-50 w-[304px] space-y-2 rounded-[10px] bg-surface p-4 shadow-float outline-none">
          <div className="flex min-h-5 items-baseline gap-2"><h3 className="font-sans text-[0.8125rem] font-semibold">{t("assistant.nextChange")}</h3>
            {on && <button type="button" onClick={() => onChange(NO_CONTROLS)} className="ms-auto rounded-sm text-[0.78125rem] text-muted underline underline-offset-[3px] hover:text-text">{t("refine.resetControls")}</button>}</div>
          {steps("formality")}
          {steps("length")}
          {row(t("refine.level"), value.level ?? "", [{ value: "", label: t("refine.levelKeep") }, ...LEVELS.map((l) => ({ value: l as string, label: t(`levels.${l}`) }))], (v) => onChange({ ...value, level: (v || null) as Controls["level"] }))}
          {on && <Button size="sm" variant="secondary" className="w-full" disabled={!onApply} onClick={() => { setOpen(false); onApply?.(); }}>{t("refine.applyControls")}</Button>}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
