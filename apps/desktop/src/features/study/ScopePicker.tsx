import { useTranslation } from "react-i18next";
import { useScopeOptions } from "./hooks";

export function ScopePicker({ value, onChange, options }: { value: string; onChange: (v: string) => void; options: ReturnType<typeof useScopeOptions> }) {
  const { t } = useTranslation("study");
  return (
    <label className="block text-sm">
      <span className="mb-1 block font-medium">{t("scope.label")}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)} className="w-full rounded-md border border-border bg-surface px-2 py-2">
        <option value="all">{t("scope.all")}</option>
        {options.collections.map((c) => <option key={c.id} value={`col:${c.id}`}>{t("scope.collection", { name: c.name })}</option>)}
        {options.docs.map((d) => <option key={d.id} value={`doc:${d.id}`}>{t("scope.doc", { name: d.title })}</option>)}
      </select>
    </label>
  );
}
