import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionary";
import { fill } from "@/i18n/fill";
import { MAX_MEMORY, RAM_MODELS } from "./ram-models";
import { RamPicker, type RamOption } from "./ram-picker";

const TICKS = [8, 16, 24, MAX_MEMORY];

export function Ram({
  locale,
  t,
  title,
  lead,
}: {
  locale: Locale;
  t: Dictionary;
  title: string;
  lead: string;
}) {
  const labels = t.demos.ram;
  // The app writes Western digits in every language.
  const number = new Intl.NumberFormat(`${locale}-u-nu-latn`);
  const unit = (size: number) => fill(labels.unit, { size: number.format(size) });
  const options = RAM_MODELS.map(({ memory, model, size }): RamOption => ({
    memory,
    size,
    model,
    label: unit(memory),
    disk: fill(labels.once, { size: number.format(size) }),
    advice: labels.advice[memory],
  })) as [RamOption, ...RamOption[]];
  return (
    <RamPicker
      options={options}
      labels={{
        title,
        lead,
        group: labels.label,
        model: labels.model,
        disk: labels.disk,
        goodFor: labels.goodFor,
        ticks: ["0", ...TICKS.map(unit)],
      }}
    />
  );
}
