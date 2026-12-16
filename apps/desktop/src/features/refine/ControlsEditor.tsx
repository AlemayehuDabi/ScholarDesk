import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui";
import { NO_CONTROLS, controlsActive, type Controls } from "./types";

const LEVELS = ["school", "undergrad", "graduate", "expert"] as const;
const step = (v: number) => (v < 0 ? `n${-v}` : v > 0 ? `p${v}` : "zero");

/** Tone, length and reading-level controls (PRODUCT 4.2). The middle of each slider means "leave as is". */
export function ControlsEditor({ value, onChange, disabled }: { value: Controls; onChange: (c: Controls) => void; disabled?: boolean }) {
  const { t } = useTranslation("create");
  const slider = (key: "formality" | "length") => (
    <label className="block text-sm">
      <span className="mb-1 flex justify-between"><span className="font-medium text-text-2">{t(`refine.${key}`)}</span><span className="text-brass-ink">{t(`refine.${key}Steps.${step(value[key])}`)}</span></span>
      <input type="range" aria-label={t(`refine.${key}`)} min={-2} max={2} step={1} disabled={disabled} value={value[key]} aria-valuetext={t(`refine.${key}Steps.${step(value[key])}`)}
        onChange={(e) => onChange({ ...value, [key]: Number(e.target.value) })} className="w-full accent-accent" />
    </label>
  );
  return (
    <fieldset className="space-y-4">
      <legend className="sr-only">{t("refine.controls")}</legend>
      {slider("formality")}
      {slider("length")}
      <label className="block text-sm"><span className="mb-1.5 block font-medium text-text-2">{t("refine.level")}</span>
        <select disabled={disabled} value={value.level ?? ""} onChange={(e) => onChange({ ...value, level: (e.target.value || null) as Controls["level"] })} className="h-9 w-full rounded-lg border border-border-strong bg-surface px-3 text-sm">
          <option value="">{t("refine.levelKeep")}</option>
          {LEVELS.map((l) => <option key={l} value={l}>{t(`levels.${l}`)}</option>)}
        </select></label>
      {controlsActive(value) && <Button size="sm" variant="ghost" disabled={disabled} onClick={() => onChange(NO_CONTROLS)}>{t("refine.resetControls")}</Button>}
    </fieldset>
  );
}
