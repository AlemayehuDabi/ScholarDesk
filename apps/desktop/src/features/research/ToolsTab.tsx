import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { SearchBox } from "@/components/fields";
import { FileGlyph } from "@/components/FileGlyph";
import { Empty, Failed, Loading } from "@/components/page";
import { Segmented } from "@/components/tools";
import { useDocs } from "@/features/library/hooks";
import { cn } from "@/lib/cn";
import { isolate } from "@/lib/bidi";
import { ResearchFrame } from "./ResearchFrame";
import { CompareForm, Comparison } from "./ComparePapers";
import { bylineOf, namesOf } from "./csl";
import { useRefs } from "./hooks";
import { useKept } from "@/lib/kept";
import { PaperReferences } from "./PaperReferences";
import { PaperTables } from "./PaperTables";
import { LinkButton } from "./parts";
import type { LibraryPaper } from "./types";

/** The most papers one comparison can hold, as the engine counts it. */
const MOST = 12;
const NONE: string[] = [];

/** What can be done with the papers already in the library: take the tables or the references out of one, or compare
 *  several. The papers stand on the one side, what comes of them on the other. Nothing here needs the internet. */
export function ToolsTab() {
  const { t } = useTranslation("research");
  const docs = useDocs(null);
  const ready = useMemo(() => (docs.data ?? []).filter((d) => d.status === "ready") as LibraryPaper[], [docs.data]);
  if (ready.length > 0) return <ResearchFrame flush><Tools papers={ready} /></ResearchFrame>;
  return (
    <ResearchFrame>
      {docs.data ? <Empty title={t("tools.none")} body={t(docs.data.length ? "tools.noneReady" : "tools.noneBody")} action={<LinkButton primary to="/library">{t("papers.openLibrary")}</LinkButton>} />
        : docs.isError ? <Failed onRetry={() => void docs.refetch()} /> : <Loading label={t("tabs.tools")} />}
    </ResearchFrame>
  );
}

function Tools({ papers }: { papers: LibraryPaper[] }) {
  const { t } = useTranslation("research");
  const [mode, setMode] = useKept<"one" | "many">("tools:mode", "one");
  const [one, setOne] = useKept<string | null>("tools:paper", null);
  const [many, setMany] = useKept("tools:papers", NONE);
  const [find, setFind] = useState("");
  const several = mode === "many", paper = papers.find((d) => d.id === one), picked = papers.filter((d) => many.includes(d.id));
  const words = find.trim().toLowerCase();
  const shown = words ? papers.filter((d) => [d.title, d.original_name ?? "", ...namesOf(d.csl)].join(" ").toLowerCase().includes(words)) : papers;
  const pick = (id: string, yes: boolean) => setMany((now) => (yes ? [...now, id] : now.filter((x) => x !== id)));
  return (
    <div className="flex min-h-0 flex-1">
      {/* in a low window with large text the whole side scrolls, so the list of papers never shrinks to nothing */}
      <section aria-label={t("tools.papers")} className="flex w-[19rem] max-w-[38%] shrink-0 flex-col overflow-y-auto border-e border-border max-[1000px]:w-[16rem]">
        <div className="space-y-2 p-3">
          <Segmented label={t("tools.what")} value={mode} onChange={setMode} options={[{ value: "one", label: t("tools.one") }, { value: "many", label: t("tools.many") }]} className="flex w-full [&>button]:flex-1" />
          <SearchBox label={t("tools.find")} value={find} onChange={setFind} />
        </div>
        <ul aria-label={t(several ? "tools.pickMany" : "tools.pickOne")} className="min-h-[10rem] flex-1 overflow-y-auto px-2 pb-3 pt-0.5">
          {shown.map((d) => <Pick key={d.id} paper={d} several={several} on={several ? many.includes(d.id) : d.id === one} full={several && picked.length >= MOST} onPick={(yes) => (several ? pick(d.id, yes) : setOne(d.id))} />)}
          {shown.length === 0 && <li className="px-2 py-3 text-[0.84375rem] leading-5 text-muted">{t("tools.notFound", { words: isolate(find.trim()) })}</li>}
        </ul>
        {several && <CompareForm papers={picked} most={MOST} />}
      </section>
      <div className="min-w-0 flex-1 overflow-y-auto">
        <div className="max-w-[1080px] px-8 pb-16 pt-6 max-[1000px]:px-5">
          {several ? <Comparison papers={picked} onRemove={(id) => pick(id, false)} /> : paper ? <Paper key={paper.id} paper={paper} /> : <Empty title={t("tools.chooseTitle")} body={t("tools.chooseBody")} />}
        </div>
      </div>
    </div>
  );
}

/** A paper in the list. A real radio button or tick box, so the arrow keys and the space bar work as everywhere. */
function Pick({ paper, several, on, full, onPick }: { paper: LibraryPaper; several: boolean; on: boolean; full: boolean; onPick: (yes: boolean) => void }) {
  const { t } = useTranslation("research");
  const off = full && !on, by = bylineOf(paper.csl, t("papers.etAl"));
  return (
    <li>
      <label title={paper.title} className={cn("relative flex cursor-pointer items-start gap-2.5 rounded-tool px-2 py-2 transition-colors hover:bg-fill has-focus-visible:outline-2 has-focus-visible:-outline-offset-2 has-focus-visible:outline-brass", on && !several && "bg-accent-wash hover:bg-accent-wash", off && "cursor-not-allowed opacity-50")}>
        <input type={several ? "checkbox" : "radio"} name="paper" checked={on} disabled={off} onChange={(e) => onPick(e.target.checked)} className={several ? "mt-0.5 size-4 shrink-0" : "absolute inset-0 size-full cursor-pointer opacity-0"} />
        {!several && <FileGlyph name={paper.original_name ?? ""} small />}
        <span className="min-w-0">
          {/* each name runs its own way, so that its dots stand at its end, and lines up as the interface does */}
          <span dir="auto" className="line-clamp-2 text-[0.84375rem] font-medium leading-[1.125rem] [overflow-wrap:anywhere] [text-align:-webkit-match-parent]">{paper.title}</span>
          {by && <span className="block truncate text-[0.78125rem] leading-[1.125rem] text-muted">{by}</span>}
        </span>
      </label>
    </li>
  );
}

/** One paper, and what can be taken out of it. */
function Paper({ paper }: { paper: LibraryPaper }) {
  const { t } = useTranslation("research");
  const [view, setView] = useKept<"tables" | "refs">("tools:view", "tables");
  const refs = useRefs(paper.id).data?.length ?? 0;
  const venue = paper.csl?.["container-title"], facts = [bylineOf(paper.csl, t("papers.etAl")), venue && isolate(venue), paper.pages && t("library:pages", { count: paper.pages })].filter(Boolean);
  return (
    <>
      <div className="flex items-start gap-4">
        <div className="min-w-0 flex-1">
          <h2 className="title-serif text-pretty text-[1.3125rem] leading-7 [overflow-wrap:anywhere]"><bdi>{paper.title}</bdi></h2>
          <p className="mt-0.5 flex flex-wrap gap-x-3.5 text-[0.8125rem] leading-5 text-muted [overflow-wrap:anywhere]">{facts.map((x) => <span key={x}>{x}</span>)}</p>
        </div>
        <LinkButton to={`/reader/${paper.id}`}>{t("papers.open")}</LinkButton>
      </div>
      <Segmented label={t("tools.take")} value={view} onChange={setView} options={[{ value: "tables", label: t("tools.tables") }, { value: "refs", label: refs ? t("tools.referencesOf", { n: refs }) : t("tools.references") }]} className="mb-5 mt-4" />
      {view === "tables" ? <PaperTables paper={paper} /> : <PaperReferences paper={paper} />}
    </>
  );
}
