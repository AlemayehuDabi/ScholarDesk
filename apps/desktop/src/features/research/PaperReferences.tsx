import { useQueryClient } from "@tanstack/react-query";
import { useContext, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { Empty, Failed, List, Loading } from "@/components/page";
import { Button } from "@/components/ui";
import { ChooseModel, ModelNotice, useModel } from "@/features/models/ChooseModel";
import { api, unwrap } from "@/lib/api";
import { saveExport } from "@/lib/saveExport";
import { isolate } from "@/lib/bidi";
import { ResearchTabs } from "./ResearchFrame";
import { bylineOf } from "./csl";
import { useOnlineStatus, useRefs } from "./hooks";
import { useKeptJob } from "@/lib/kept";
import { useQueueActions, useWaits } from "./online";
import { Busy, Done, linkClass, useHeldFocus, useOnce } from "./parts";
import { useSay } from "./say";
import type { LibraryPaper, RefEntry, SavedFile } from "./types";

interface Read { added: number; duplicates: number; failed: number }

/** The reference list of a paper as entries: which ones are in the library, and a file for a reference manager. */
export function PaperReferences({ paper }: { paper: LibraryPaper }) {
  const { t } = useTranslation(["research", "common"]);
  const qc = useQueryClient(), say = useSay(), model = useModel(), refs = useRefs(paper.id);
  const { job, run, stop } = useKeptJob<Read>(`refs:${paper.id}`);
  const [save, setSave] = useState<{ busy?: boolean; where?: string; error?: string }>({});
  const box = useHeldFocus<HTMLDivElement>(), why = useId();
  // what was read before a stop is kept as well
  const read = () => void run(async () => unwrap(await (await api()).POST("/api/v1/research/references/extract", { body: { doc_id: paper.id, project_id: null } })).jobId, null, () => qc.invalidateQueries({ queryKey: ["refs"] }));
  const store = async () => {
    if (save.busy) return;
    setSave({ busy: true });
    try {
      const f = unwrap(await (await api()).POST("/api/v1/research/references/export-file", { params: { query: { doc_id: paper.id } }, body: { format: "bibtex" } })) as unknown as SavedFile;
      setSave({ where: (await saveExport(f.file, f.filename, f.format)) ?? undefined });
    } catch (e) { setSave({ error: say(e) }); }
  };

  if (!refs.data) return refs.isError ? <Failed onRetry={() => void refs.refetch()} /> : <Loading label={t("tools.references")} />;
  const running = job.status === "running", some = refs.data.length > 0, [from, to, of] = job.at;
  const busy = running && <Busy takeFocus label={of ? t("tools.readingRefs", { from, to, total: of }) : t("tools.findingRefs")} since={job.since} value={job.progress} stopping={job.stopping} onStop={() => void stop()} className={some ? "mb-5" : ""} />;
  const failed = job.status === "error" && <p role="alert" className="w-full text-[0.84375rem] leading-5 text-danger">{t("tools.refsNotRead")} {say(job.error)}</p>;
  const noModel = <ModelNotice model={model} text={t("tools.refsModel")} className="text-start"><ChooseModel model={model} /></ModelNotice>;
  if (!some) return (
    <div ref={box}>
      {busy || <Empty title={t("tools.refsTitle")} body={t("tools.refsHelp")} action={<>{model.none ? noModel : <Button onClick={read}>{t("tools.extractRefs")}</Button>}{failed}</>} />}
    </div>
  );
  return (
    <div ref={box}>
      {busy}
      {/* the buttons go under the count when both do not fit: long words, large text */}
      <div className="mb-2.5 flex flex-wrap items-center gap-x-3 gap-y-1">
        <h2 className="title-serif text-[1.0625rem] leading-6">{t("tools.refsCount", { count: refs.data.length })}</h2>
        <div className="ms-auto flex flex-wrap items-center gap-1">
          {!running && <Button variant="ghost" disabled={model.none} title={model.none ? t("tools.refsModel") : undefined} aria-describedby={model.none ? why : undefined} onClick={read}>{t("tools.readAgain")}</Button>}
          {model.none && <span id={why} className="sr-only">{t("tools.refsModel")}</span>}
          <Button variant="secondary" aria-busy={save.busy} onClick={() => void store()}>{t("tools.exportBib")}</Button>
        </div>
      </div>
      <div className="space-y-1 pb-2.5 empty:hidden">
        {job.status === "done" && job.result && <Done>{[t("tools.refsAdded", { count: job.result.added }), job.result.duplicates > 0 && t("tools.refsBefore", { count: job.result.duplicates }), job.result.failed > 0 && t("tools.refsFailed", { count: job.result.failed })].filter(Boolean).join(" ")}</Done>}
        {save.where && <Done>{t("tools.savedTo", { where: isolate(save.where) })}</Done>}
        {save.error && <p role="alert" className="text-[0.84375rem] leading-5 text-danger">{t("tools.notSaved")} {save.error}</p>}
        {failed}
      </div>
      <List label={t("tools.references")}>{refs.data.map((r) => <Reference key={r.id} entry={r} />)}</List>
    </div>
  );
}

function Reference({ entry }: { entry: RefEntry }) {
  const { t } = useTranslation("research");
  const { setTab } = useContext(ResearchTabs);
  const online = useOnlineStatus().data?.enabled ?? false, queue = useQueueActions(), waits = useWaits(online), say = useSay();
  const once = useOnce(), box = useHeldFocus<HTMLLIElement>(), name = useId();
  const [trouble, setTrouble] = useState("");
  const { csl, libraryDocId } = entry, title = csl.title ?? "", by = bylineOf(csl, t("papers.etAl")), venue = csl["container-title"];
  const later = () => void once("later", async () => {
    setTrouble("");
    try { await queue.add("search", { query: title, providers: null, limit: 5 }); } catch (e) { setTrouble(`${t("papers.notQueued")} ${say(e)}`); }
  });
  return (
    <li ref={box} className="flex flex-wrap items-start gap-x-4 gap-y-1.5 px-2 py-3">
      <div className="min-w-[min(20rem,100%)] flex-1">
        <p id={name} className="title-serif text-pretty text-[0.96875rem] leading-[1.3125rem] [overflow-wrap:anywhere]"><bdi>{title}</bdi></p>
        <p className="mt-0.5 flex flex-wrap gap-x-3.5 text-[0.8125rem] leading-5 text-muted [overflow-wrap:anywhere]">
          {by && <span>{by}</span>}{venue && <bdi>{venue}</bdi>}{csl.DOI && <span dir="ltr" className="select-all">{csl.DOI}</span>}
        </p>
        {trouble && <p role="alert" className="mt-1 text-[0.8125rem] leading-5 text-danger">{trouble}</p>}
      </div>
      {libraryDocId ? <Link to={`/reader/${libraryDocId}`} className={`${linkClass} shrink-0 text-[0.8125rem] leading-[1.3125rem]`}>{t("papers.inLibrary")}</Link>
        : waits(title) ? <button type="button" onClick={() => setTab("queue")} className={`${linkClass} shrink-0 text-[0.8125rem] leading-[1.3125rem]`}>{t("papers.queued")}</button>
        : online && title.length > 1 && <Button variant="ghost" size="sm" className="-my-1 shrink-0 text-text-2" aria-describedby={name} onClick={later}>{t("tools.findOnline")}</Button>}
    </li>
  );
}
