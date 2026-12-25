import { useMemo, useRef, useState } from "react";
import { MatrixTab } from "./MatrixTab";
import { PapersTab } from "./PapersTab";
import { QueueTab } from "./QueueTab";
import { ResearchTabs, type ResearchTab } from "./ResearchFrame";
import { ToolsTab } from "./ToolsTab";

const VIEWS = { matrix: MatrixTab, tools: ToolsTab, papers: PapersTab, queue: QueueTab } as const;

/** Research: four views of one page. Each draws itself inside `ResearchFrame`. */
export function ResearchPage() {
  const [tab, setTab] = useState<ResearchTab>("matrix"), moved = useRef(false);
  const View = VIEWS[tab];
  return <ResearchTabs.Provider value={useMemo(() => ({ tab, moved, setTab: (to) => { moved.current = to !== tab; setTab(to); } }), [tab])}><View /></ResearchTabs.Provider>;
}
