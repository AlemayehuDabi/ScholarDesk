import { Select } from "@/components/Select";
import { useTranslation } from "react-i18next";
import { NumberField } from "@/components/NumberField";
import type { DocSettings, Document } from "@/lib/document";

const TONES = ["neutral", "formal", "friendly", "persuasive"] as const;
const LEVELS = ["school", "undergrad", "graduate", "expert"] as const;

/** Document settings that guide generation: tone, reading level and length. */
export function PropertiesPanel({ doc, disabled, onChange }: { doc: Document; disabled: boolean; onChange: (patch: Partial<DocSettings>) => void }) {
  const { t } = useTranslation("create");
  const s = doc.settings;
  const slides = doc.kind === "slides";
  return (
    <div className="space-y-4 p-[18px]">
      <label className="block text-sm"><span className="mb-1.5 block font-medium text-text-2">{t("gallery.tone")}</span>
        <Select
          className="w-full" disabled={disabled} value={s.tone ?? "neutral"} onChange={(tone) => onChange({ tone: tone as DocSettings["tone"] })}
          options={TONES.map((x) => ({ value: x as string, label: t(`tones.${x}`) }))}
        /></label>
      <label className="block text-sm"><span className="mb-1.5 block font-medium text-text-2">{t("gallery.level")}</span>
        <Select
          className="w-full" disabled={disabled} value={s.readingLevel ?? "undergrad"} onChange={(readingLevel) => onChange({ readingLevel: readingLevel as DocSettings["readingLevel"] })}
          options={LEVELS.map((x) => ({ value: x as string, label: t(`levels.${x}`) }))}
        /></label>
      {slides ? (
        <label className="block text-sm"><span className="mb-1.5 block font-medium text-text-2">{t("gallery.slideCount")}</span><NumberField label={t("gallery.slideCount")} value={s.slideCount ?? 10} min={1} max={100} onChange={(n) => onChange({ slideCount: n })} /></label>
      ) : (
        <label className="block text-sm"><span className="mb-1.5 block font-medium text-text-2">{t("gallery.targetWords")}</span><NumberField label={t("gallery.targetWords")} value={s.targetWords ?? 1200} min={50} max={100000} onChange={(n) => onChange({ targetWords: n })} /></label>
      )}
    </div>
  );
}
