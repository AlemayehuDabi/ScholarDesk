import { useQueryClient } from "@tanstack/react-query";
import { Bookmark, BookmarkCheck, ChevronDown, Clock, MoreHorizontal, Plus } from "lucide-react";
import { memo, useId, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { ToolMenu, type MenuItem } from "@/components/Menu";
import { List } from "@/components/page";
import { ToolButton } from "@/components/tools";
import { Button, ProgressBar } from "@/components/ui";
import { api, unwrap } from "@/lib/api";
import { cn } from "@/lib/cn";
import { useKeptJob } from "@/lib/kept";
import { databaseNames, useConnected, useKnown, useQueueActions, type Known } from "./online";
import { LinkButton, linkClass, useHeldFocus, useOnce } from "./parts";
import { useSay } from "./say";
import type { OnlineStatus, Paper } from "./types";

/** Papers that were found online: what each one is, whether it is free to read, and the way into the library. */
export const PaperRows = memo(function PaperRows({ label, papers, online, className }: { label: string; papers: Paper[]; online: OnlineStatus; className?: string }) {
  const known = useKnown();
  return <List label={label} className={className}>{papers.map((p) => <PaperRow key={p.id} paper={p} known={known(p)} online={online} />)}</List>;
});

/** Why a paper could not be fetched, and how to get it all the same. */
export function NotFetched({ paper, error, online }: { paper: Paper; error: string; online: OnlineStatus }) {
  const { t } = useTranslation("research");
  const noEmail = !paper.pdf_url && !!paper.doi && !online.contactEmailSet; // the search for free copies asks for an address
  return (
    <div role="alert" className="max-w-[80ch] text-[0.84375rem] leading-5">
      <p className="text-danger">{error}</p>
      <p className="text-text-2">{t("papers.addHelp")}{noEmail && ` ${t("papers.emailHelp")}`}</p>
      <p className="mt-1 flex flex-wrap gap-x-4">
        {paper.url && <a href={paper.url} target="_blank" rel="noreferrer" className={linkClass}>{t("papers.openPage")}</a>}
        <Link to="/library" className={linkClass}>{t("papers.openLibrary")}</Link>
        {noEmail && <Link to="/settings/online" className={linkClass}>{t("papers.goSettings")}</Link>}
      </p>
    </div>
  );
}

function PaperRow({ paper, known, online }: { paper: Paper; known: Known; online: OnlineStatus }) {
  const { t, i18n } = useTranslation(["research", "common"]);
  const qc = useQueryClient(), queue = useQueueActions(), connected = useConnected(), say = useSay(), more = useId();
  const { job, run, stop, forget } = useKeptJob(`add:${paper.id}`);
  const once = useOnce(), actions = useHeldFocus<HTMLDivElement>();
  const [open, setOpen] = useState(false);
  const [trouble, setTrouble] = useState("");

  const add = async () => {
    setTrouble("");
    const end = await run(async () => unwrap(await (await api()).POST("/api/v1/online/fetch", { body: { paper, collection_id: null } })).jobId, null, () => qc.invalidateQueries({ queryKey: ["library"] }));
    if (end.status === "done") forget(); // from here on the library says whether it is there
  };
  const does = (failed: string, act: () => Promise<unknown>) => () => void once(failed, async () => {
    setTrouble("");
    try { await act(); } catch (e) { setTrouble(`${t(failed)} ${say(e)}`); }
  });
  const later = does("papers.notQueued", () => queue.add("download", { paper }));
  const keep = does("papers.notKept", async () => {
    unwrap(await (await api()).POST("/api/v1/research/references", { body: { csl: paper.csl ?? { title: paper.title }, project_id: null, raw: null } }));
    await qc.invalidateQueries({ queryKey: ["refs"] });
  });

  const adding = job.status === "running", here = known.doc;
  const toAdd: MenuItem = { key: "add", label: t("papers.add"), icon: Plus, onSelect: () => void add() };
  const toQueue: MenuItem = { key: "later", label: t(known.waiting ? "papers.queued" : "papers.queue"), icon: Clock, disabled: known.waiting, onSelect: later };
  // without a connection a download can only wait, so that is what the button does then
  const [main, other] = connected ? [toAdd, toQueue] : [toQueue, toAdd], waits = known.waiting && !connected && !adding;
  const kept = t(known.kept ? "papers.refSaved" : "papers.saveRef");

  const title = <bdi>{paper.title}</bdi>, state = (key: string) => <span key={key} role="status">{t(key)}</span>;
  const facts = (xs: ReactNode[]) => <p className="mt-0.5 flex flex-wrap gap-x-3.5 text-[0.8125rem] leading-5 text-muted [overflow-wrap:anywhere]">{xs}</p>;
  return (
    <li className="px-2 py-3.5">
      {/* with little room, as with large text, the buttons go under the paper instead of squeezing its title */}
      <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
        <div className="min-w-[min(24rem,100%)] flex-1">
          <h3 className="title-serif text-pretty text-[1.0625rem] leading-[1.4375rem] [overflow-wrap:anywhere]">
            {paper.url ? <a href={paper.url} target="_blank" rel="noreferrer" title={t("papers.openPage")} className="decoration-border-strong underline-offset-[3px] hover:underline">{title}</a> : title}
          </h3>
          {facts([paper.authors.length > 0 && <span key="who"><bdi>{paper.authors.slice(0, 3).join(", ")}</bdi>{paper.authors.length > 3 && ` ${t("papers.etAl")}`}</span>, paper.year && <span key="year">{paper.year}</span>, paper.venue && <bdi key="venue" className="font-serif text-[0.90625rem] italic">{paper.venue}</bdi>])}
          {facts([
            paper.pdf_url && <span key="free" className="font-medium text-ok">{t("papers.openAccess")}</span>,
            <span key="from">{databaseNames(paper.sources.length ? paper.sources : [paper.source], online, i18n.language)}</span>,
            known.waiting && !waits && state("papers.queued"),
            known.kept && state("papers.refSaved"),
            (paper.abstract || paper.doi) && (
              <button key="more" type="button" aria-expanded={open} aria-controls={open ? more : undefined} onClick={() => setOpen(!open)} className="inline-flex items-center gap-1 rounded-sm text-text-2 hover:text-text">
                {t(paper.abstract ? "papers.abstract" : "papers.details")}<ChevronDown aria-hidden className={cn("size-3.5 transition-transform", open && "rotate-180")} />
              </button>
            ),
          ].filter(Boolean))}
        </div>
        <div ref={actions} className="ms-auto flex shrink-0 items-center gap-1">
          {adding && (
            <div className="me-2 w-[10.75rem] space-y-1.5">
              <p className="flex gap-2 text-[0.8125rem] leading-[1.125rem]"><span role="status" className="min-w-0 flex-1 truncate">{t(job.stopping ? "stopping" : job.progress < 0.1 ? "papers.looking" : "papers.downloading")}</span><span className="tabular-nums text-muted">{new Intl.NumberFormat(i18n.language, { style: "percent" }).format(job.progress)}</span></p>
              <ProgressBar value={job.progress} label={t("papers.downloading")} />
            </div>
          )}
          {here && !adding ? (
            <>
              <span role="status" className="px-1.5 text-[0.8125rem] text-muted">{t(here.status === "ready" ? "papers.inLibrary" : here.status === "error" ? "papers.unreadable" : "papers.preparing")}</span>
              {here.status === "ready" ? <LinkButton to={`/reader/${here.id}`} aria-label={`${t("papers.open")}: ${paper.title}`}>{t("papers.open")}</LinkButton>
                : here.status === "error" && <LinkButton to="/library">{t("papers.openLibrary")}</LinkButton>}
            </>
          ) : waits ? <span className="px-1.5 text-[0.8125rem] text-muted">{state("papers.queued")}</span> : (
            // one button, so the focus stays; the second click of a double click must not stop what the first began
            <Button variant="secondary" disabled={adding && job.stopping} onClick={adding ? () => { if (Date.now() - job.since > 400) void stop(); } : main.onSelect}>{adding ? t("common:actions.stop") : main.label}</Button>
          )}
          {/* a saved reference stays where it was and says so, instead of turning grey */}
          <ToolButton icon={known.kept ? BookmarkCheck : Bookmark} label={kept} aria-disabled={known.kept || undefined} onClick={known.kept ? undefined : keep} />
          {/* its room stays, so that the buttons of all rows stand under each other */}
          {here || adding ? <span aria-hidden className="w-tool" /> : <ToolMenu icon={MoreHorizontal} label={t("common:actions.more")} align="end" items={[other]} />}
        </div>
      </div>
      {job.status === "error" && <div className="mt-2"><NotFetched paper={paper} error={`${t("papers.notAdded")} ${say(job.error)}`} online={online} /></div>}
      {trouble && <p role="alert" className="mt-2 text-[0.84375rem] leading-5 text-danger">{trouble}</p>}
      {open && (
        <div id={more} className="mt-2.5 max-w-[76ch] pb-1">
          {paper.abstract && <p dir="auto" className="read text-[0.9375rem] !leading-6 text-text-2 [overflow-wrap:anywhere]">{paper.abstract}</p>}
          {paper.doi && <p className="mt-1.5 text-[0.8125rem] leading-5 text-muted">{t("papers.doi")} <span dir="ltr" className="select-all text-text-2 [overflow-wrap:anywhere]">{paper.doi}</span></p>}
        </div>
      )}
    </li>
  );
}
