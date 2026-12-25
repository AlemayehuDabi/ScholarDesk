import { createContext, useContext, useLayoutEffect, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Page, PageBar, Tabs } from "@/components/page";
import { useOnlineStatus } from "./hooks";

export const TABS = ["matrix", "tools", "papers", "queue"] as const;
export type ResearchTab = (typeof TABS)[number];
/** Which view of Research is open, and how to open another one. `moved`: it was opened with its tab just now. */
export const ResearchTabs = createContext<{ tab: ResearchTab; setTab: (tab: ResearchTab) => void; moved: { current: boolean } }>({ tab: "matrix", setTab: () => undefined, moved: { current: false } });

/** The frame of every Research view: its four tabs in the bar, and the buttons of the open one at the end. */
export function ResearchFrame({ actions, panel, flush, children }: { actions?: ReactNode; panel?: ReactNode; flush?: boolean; children: ReactNode }) {
  const { t } = useTranslation("research");
  const { tab, setTab, moved } = useContext(ResearchTabs);
  const waiting = useOnlineStatus().data?.pending;
  // each view brings its own frame, so the tab that was pressed is a new one: the keyboard goes on from there
  useLayoutEffect(() => { if (moved.current) { moved.current = false; document.getElementById(`tab-${tab}`)?.focus({ preventScroll: true }); } }, [tab, moved]);
  const tabs = <Tabs label={t("title")} value={tab} onChange={setTab} items={TABS.map((k) => ({ value: k, label: t(`tabs.${k}`), count: k === "queue" ? waiting : undefined }))} />;
  return (
    <Page bar={<PageBar title={t("title")} tabs={tabs}>{actions}</PageBar>} panel={panel} flush={flush}>
      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} className={flush ? "flex min-h-0 flex-1 flex-col" : undefined}>{children}</div>
    </Page>
  );
}
