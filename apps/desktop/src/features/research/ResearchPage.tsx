import { useState } from "react";
import { useTranslation } from "react-i18next";
import { PageHeader } from "@/components/ui";
import { MatrixTab } from "./MatrixTab";
import { PapersTab } from "./PapersTab";
import { QueueTab } from "./QueueTab";
import { ToolsTab } from "./ToolsTab";

const TABS = ["matrix", "tools", "papers", "queue"] as const;

export function ResearchPage() {
  const { t } = useTranslation("research");
  const [tab, setTab] = useState<(typeof TABS)[number]>("matrix");
  return (
    <div className="mx-auto max-w-[1120px] space-y-6 px-10 pb-20 pt-9">
      <PageHeader className="mb-0" title={t("title")} description={t("subtitle")} />
      <div role="tablist" aria-label={t("title")} className="flex gap-6 border-b border-border">
        {TABS.map((k) => (
          <button key={k} type="button" role="tab" id={`tab-${k}`} aria-selected={tab === k} aria-controls={`panel-${k}`} onClick={() => setTab(k)}
            className={`-mb-px border-b-2 pb-3 pt-1 text-[15px] ${tab === k ? "border-brass font-medium text-text" : "border-transparent text-muted hover:text-text"}`}>{t(`tabs.${k}`)}</button>
        ))}
      </div>
      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
        {tab === "matrix" ? <MatrixTab /> : tab === "tools" ? <ToolsTab /> : tab === "papers" ? <PapersTab /> : <QueueTab />}
      </div>
    </div>
  );
}
