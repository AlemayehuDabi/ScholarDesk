import { Dialog } from "@/components/Dialog";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui";

/** Paste rows from a spreadsheet or CSV to insert a table or chart (PRODUCT 4.1). */
export function DataDialog({ onInsert, onClose, error }: {
  onInsert: (kind: "table" | "chart", text: string, chartType: "bar" | "line" | "pie" | "scatter") => void;
  onClose: () => void;
  error: string | null;
}) {
  const { t } = useTranslation("create");
  const [kind, setKind] = useState<"table" | "chart">("table");
  const [chartType, setChartType] = useState<"bar" | "line" | "pie" | "scatter">("bar");
  const [text, setText] = useState("");
  return (
    <Dialog label={t("editor.dataTitle")} onClose={onClose} className="sd-rise w-full max-w-lg space-y-4 rounded-2xl bg-surface p-7 shadow-float">
        <h2 className="title-serif text-[1.4rem]">{t("editor.dataTitle")}</h2>
        <p className="text-sm text-muted">{t("editor.dataHelp")}</p>
        <div role="radiogroup" aria-label={t("editor.dataTitle")} className="flex gap-2">
          <Button role="radio" aria-checked={kind === "table"} size="sm" variant={kind === "table" ? "primary" : "secondary"} onClick={() => setKind("table")}>{t("editor.dataAsTable")}</Button>
          <Button role="radio" aria-checked={kind === "chart"} size="sm" variant={kind === "chart" ? "primary" : "secondary"} onClick={() => setKind("chart")}>{t("editor.dataAsChart")}</Button>
          {kind === "chart" && (
            <select aria-label={t("block.chartType")} value={chartType} onChange={(e) => setChartType(e.target.value as typeof chartType)} className="ms-auto h-7 rounded-lg border border-border-strong bg-surface px-2 text-sm">
              {(["bar", "line", "pie", "scatter"] as const).map((x) => <option key={x} value={x}>{t(`block.chart_${x}`)}</option>)}
            </select>
          )}
        </div>
        <textarea aria-label={t("editor.dataLabel")} rows={8} value={text} onChange={(e) => setText(e.target.value)} placeholder={t("editor.dataPlaceholder")} className="w-full rounded-lg border border-border-strong bg-surface p-3 font-mono text-sm" dir="ltr" />
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>{t("editor.dataCancel")}</Button>
          <Button disabled={!text.trim()} onClick={() => onInsert(kind, text, chartType)}>{t("editor.dataInsert")}</Button>
        </div>
      </Dialog>
  );
}
