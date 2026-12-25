import { useTranslation } from "react-i18next";
import { Field } from "@/components/fields";
import { Select } from "@/components/Select";
import type { useScopeOptions } from "./hooks";

/** What to study: the whole library, a collection or one document. The name comes first, so typing finds it in the open list. */
export function ScopePicker({ value, onChange, options }: { value: string; onChange: (v: string) => void; options: ReturnType<typeof useScopeOptions> }) {
  const { t } = useTranslation("study");
  return (
    <Field label={t("scope.label")}>{({ id }) => (
      <Select
        id={id} value={value} onChange={onChange} className="w-full"
        options={[
          { value: "all", label: t("scope.all") },
          ...options.collections.map((c) => ({ value: `col:${c.id}`, label: t("scope.collection", { name: c.name }) })),
          ...options.docs.map((d) => ({ value: `doc:${d.id}`, label: d.title })),
        ]}
      />
    )}</Field>
  );
}
