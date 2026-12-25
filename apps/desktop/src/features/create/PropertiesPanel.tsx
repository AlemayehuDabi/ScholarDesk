import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Field, inputClass } from "@/components/fields";
import { Select } from "@/components/Select";
import type { DocSettings, Document } from "@/lib/document";

const TONES = ["neutral", "formal", "friendly", "persuasive"] as const;
const LEVELS = ["school", "undergrad", "graduate", "expert"] as const;
const FEWEST = 50, MOST = 100_000;

/** The length to aim for. It is saved when the field is left or with Enter, not while a number is still being typed. */
function Length({ id, value, disabled, onChange }: { id: string; value: number | null; disabled: boolean; onChange: (n: number) => void }) {
  const [text, setText] = useState(value ? String(value) : "");
  useEffect(() => setText(value ? String(value) : ""), [value]);
  const done = () => {
    const n = Math.round(Number(text));
    if (!text.trim() || !Number.isFinite(n)) { setText(value ? String(value) : ""); return; }
    const right = Math.min(MOST, Math.max(FEWEST, n));
    setText(String(right));
    if (right !== value) onChange(right);
  };
  return <input id={id} type="number" inputMode="numeric" min={FEWEST} max={MOST} step={50} placeholder="1200" value={text} disabled={disabled} className={`${inputClass} w-full`} onChange={(e) => setText(e.target.value)} onBlur={done} onKeyDown={(e) => { if (e.key === "Enter") done(); }} />;
}

/** Settings that guide how the AI writes: tone, reading level and length. */
export function PropertiesPanel({ doc, disabled, onChange }: { doc: Document; disabled: boolean; onChange: (patch: Partial<DocSettings>) => Promise<boolean> }) {
  const { t } = useTranslation("create");
  const [mine, setMine] = useState<Partial<DocSettings>>({}); // chosen here and on its way to the document
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const s = { ...doc.settings, ...mine };
  /** One after another: every save starts from the version that the one before it made. */
  const set = (patch: Partial<DocSettings>) => {
    setMine((m) => ({ ...m, ...patch }));
    queue.current = queue.current.then(() => onChange(patch)).then(() => setMine((m) => Object.fromEntries(Object.entries(m).filter(([k, v]) => patch[k as keyof DocSettings] !== v))));
  };
  return (
    <div className="space-y-4 px-4 pb-4 pt-1">
      <p className="text-[0.8125rem] leading-[1.1875rem] text-muted">{t("editor.settingsHint")}</p>
      <Field label={t("gallery.tone")}>{(p) => <Select {...p} className="w-full" disabled={disabled} value={s.tone ?? "neutral"} onChange={(tone) => set({ tone: tone as DocSettings["tone"] })} options={TONES.map((x) => ({ value: x as string, label: t(`tones.${x}`) }))} />}</Field>
      <Field label={t("gallery.level")}>{(p) => <Select {...p} className="w-full" disabled={disabled} value={s.readingLevel ?? "undergrad"} onChange={(l) => set({ readingLevel: l as DocSettings["readingLevel"] })} options={LEVELS.map((x) => ({ value: x as string, label: t(`levels.${x}`) }))} />}</Field>
      <Field label={t("gallery.targetWords")}>{(p) => <Length {...p} value={s.targetWords ?? null} disabled={disabled} onChange={(targetWords) => set({ targetWords })} />}</Field>
    </div>
  );
}
