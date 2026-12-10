import { useState } from "react";
import { useTranslation } from "react-i18next";
import { MatrixTab } from "./MatrixTab";
import { PapersTab } from "./PapersTab";
import { QueueTab } from "./QueueTab";
import { ToolsTab } from "./ToolsTab";

const TABS = ["matrix", "tools", "papers", "queue"] as const;

export function ResearchPage() {
  const { t } = useTranslation("research");
  const [tab, setTab] = useState<(typeof TABS)[number]>("matrix");
  return (
    <div className="mx-auto max-w-5xl space-y-5 p-6">
      <div><h1 className="text-2xl font-semibold">{t("title")}</h1><p className="text-sm text-muted">{t("subtitle")}</p></div>
      <div role="tablist" aria-label={t("title")} className="flex gap-1 border-b border-border">
        {TABS.map((k) => (
          <button key={k} type="button" role="tab" id={`tab-${k}`} aria-selected={tab === k} aria-controls={`panel-${k}`} onClick={() => setTab(k)}
            className={`px-4 py-2 text-sm ${tab === k ? "border-b-2 border-accent font-medium" : "text-muted"}`}>{t(`tabs.${k}`)}</button>
        ))}
      </div>
      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
        {tab === "matrix" ? <MatrixTab /> : tab === "tools" ? <ToolsTab /> : tab === "papers" ? <PapersTab /> : <QueueTab />}
      </div>
    </div>
  );
}
