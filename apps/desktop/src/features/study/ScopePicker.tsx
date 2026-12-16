import { Select } from "@/components/Select";
import { useTranslation } from "react-i18next";
import { useScopeOptions } from "./hooks";

export function ScopePicker({ value, onChange, options }: { value: string; onChange: (v: string) => void; options: ReturnType<typeof useScopeOptions> }) {
  const { t } = useTranslation("study");
  return (
    <label className="block text-sm">
      <span className="mb-1.5 block font-medium text-text-2">{t("scope.label")}</span>
      <Select
        value={value} onChange={onChange} className="w-full"
        options={[
          { value: "all", label: t("scope.all") },
          ...options.collections.map((c) => ({ value: `col:${c.id}`, label: t("scope.collection", { name: c.name }) })),
          ...options.docs.map((d) => ({ value: `doc:${d.id}`, label: t("scope.doc", { name: d.title }) })),
        ]}
      />
    </label>
  );
}
