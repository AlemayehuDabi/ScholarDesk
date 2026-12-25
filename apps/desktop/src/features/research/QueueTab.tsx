import { useQueryClient } from "@tanstack/react-query";
import { Download, MoreHorizontal, Search, Trash2 } from "lucide-react";
import { memo, useCallback, useContext, useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ToolMenu } from "@/components/Menu";
import { Empty, Failed, List, Loading, RowIcon } from "@/components/page";
import { Button, SectionHead } from "@/components/ui";
import { useDocs, type DocRow } from "@/features/library/hooks";
import { api, unwrap } from "@/lib/api";
import { when } from "@/lib/when";
import { ResearchTabs } from "./ResearchFrame";
import { useQueue } from "./hooks";
import { useKeptJob } from "@/lib/kept";
import { databaseNames, useConnected, useQueueActions } from "./online";
import { NotFetched, PaperRows } from "./PaperRow";
import { Busy, LinkButton, OnlineView, useHeldFocus, useOnce } from "./parts";
import { useSay } from "./say";
import type { OnlineStatus, Paper, QueueItem } from "./types";

/** "Fetch once, study forever": searches and downloads wait here until there is a connection. */
export function QueueTab() {
  const { t } = useTranslation("research");
  const off = ({ pending }: OnlineStatus) => [pending > 0 && t("queue.waiting", { count: pending }), t("queue.offBody")].filter(Boolean).join(" ");
  return <OnlineView label={t("tabs.queue")} off={off}>{(online) => <Queue online={online} />}</OnlineView>;
}

function Queue({ online }: { online: OnlineStatus }) {
  const { t } = useTranslation("research");
  const { setTab } = useContext(ResearchTabs);
  const qc = useQueryClient(), { add, remove, refresh } = useQueueActions(), connected = useConnected(), say = useSay(), why = useId();
  const { job, run, stop } = useKeptJob<{ offline: boolean }>("queue");
  const running = job.status === "running", queue = useQueue(true, running ? 1000 : undefined), items = queue.data;
  const docs = useDocs(null).data, box = useHeldFocus<HTMLDivElement>();
  const fetchAll = useCallback(() => run(
    async () => unwrap(await (await api()).POST("/api/v1/online/queue/run")).jobId, null,
    () => Promise.all([refresh(), qc.invalidateQueries({ queryKey: ["library"] })]),
  ), [run, refresh, qc]);

  // What waits is fetched by itself when this view opens, and when the connection comes back.
  const pending = items?.filter((i) => i.status === "pending").length ?? 0, began = useRef(false);
  useEffect(() => {
    if (!connected) began.current = false;
    else if (pending > 0 && !began.current) { began.current = true; void fetchAll(); }
  }, [connected, pending, fetchAll]);

  const again = useCallback(async (item: QueueItem) => { await add(item.kind, item.payload); await remove(item.id); if (connected) void fetchAll(); }, [add, remove, connected, fetchAll]);

  if (!items) return queue.isError ? <Failed onRetry={() => void queue.refetch()} /> : <Loading label={t("tabs.queue")} />;
  if (items.length === 0) return <Empty title={t("queue.empty")} body={t("queue.emptyBody")} action={<Button onClick={() => setTab("papers")}>{t("tabs.papers")}</Button>} />;

  // "running" without a run is what is left of one that was cut off, so it did not work
  const now = items.filter((i) => running && i.status === "running"), waiting = items.filter((i) => i.status === "pending");
  const failed = items.filter((i) => i.status === "error" || (!running && i.status === "running")).reverse(), done = items.filter((i) => i.status === "done").reverse();
  const [n, of] = job.at, part = job.message.startsWith("Item") ? 0 : job.progress; // each download counts from nothing again
  const away = !connected || job.result?.offline === true;
  const group = (title: string, of: QueueItem[]) => of.length > 0 && (
    <section className="mt-8">
      <SectionHead title={title} />
      <List label={title}>{of.map((i) => <Item key={i.id} item={i} doc={docs?.find((d) => d.id === i.result?.docId)} online={online} running={running} onAgain={again} onRemove={remove} />)}</List>
    </section>
  );
  return (
    <div ref={box}>
      {running ? <Busy takeFocus label={n && of ? t("queue.progress", { n, total: of }) : t("queue.running")} since={job.since} value={n && of ? (n - 1 + part) / of : 0} stopping={job.stopping} onStop={() => void stop()} className="min-h-9" /> : (
        <div className="flex min-h-9 items-center gap-4">
          <p id={why} role="status" className="min-w-0 flex-1 text-[0.875rem] leading-5">{pending === 0 ? t("queue.nothing") : away ? t("queue.offline", { count: pending }) : t("queue.waiting", { count: pending })}</p>
          {/* the computer can be wrong about its connection, so trying is always possible */}
          <Button variant={away ? "secondary" : "primary"} disabled={pending === 0} aria-describedby={why} onClick={() => void fetchAll()}>{t(away && pending > 0 ? "queue.anyway" : "queue.run")}</Button>
        </div>
      )}
      {job.status === "error" && <p role="alert" className="mt-1 text-[0.84375rem] leading-5 text-danger">{t("queue.runFailed")} {say(job.error)}</p>}
      {group(t("queue.status.running"), now)}
      {group(t("queue.status.pending"), waiting)}
      {group(t("queue.status.error"), failed)}
      {group(t("queue.status.done"), done)}
    </div>
  );
}

/** One thing in the queue. It is drawn again only when something of its own changed: the list is read every second. */
const Item = memo(function Item({ item, doc, online, running, onAgain, onRemove }: { item: QueueItem; doc: DocRow | undefined; online: OnlineStatus; running: boolean; onAgain: (i: QueueItem) => Promise<void>; onRemove: (id: string) => Promise<void> }) {
  const { t, i18n } = useTranslation(["research", "common"]);
  const say = useSay(), once = useOnce(), found = useId();
  const [open, setOpen] = useState(false);
  const [trouble, setTrouble] = useState("");
  const p = item.payload as { query?: string; providers?: string[] | null; paper?: Paper }, search = item.kind === "search";
  const papers = item.status === "done" ? item.result?.papers : undefined, failed = item.status === "error" || (item.status === "running" && !running);
  const does = (failed: string, act: () => Promise<void>) => () => void once(failed, async () => {
    setTrouble("");
    try { await act(); } catch (e) { setTrouble(`${t(failed)} ${say(e)}`); }
  });
  const error = item.error ? say(item.error) : t("errors.item");
  const says = item.status === "done" ? (papers ? t("queue.results", { count: papers.length }) : t(!doc ? "queue.fetched" : doc.status === "ready" ? "papers.inLibrary" : doc.status === "error" ? "papers.unreadable" : "papers.preparing"))
    : item.status === "running" && running ? <span className="text-brass-ink">{t(search ? "queue.searching" : "papers.downloading")}</span>
    : !search ? t("queue.download") : p.providers?.length ? t("queue.searchIn", { names: databaseNames(p.providers, online, i18n.language) }) : t("queue.searchAll");
  return (
    <li className="px-2 py-2 text-[0.8125rem] leading-[1.125rem]">
      <div className="flex min-h-10 items-center gap-3">
        <span className="shrink-0"><RowIcon icon={search ? Search : Download} /></span>
        <div className="min-w-0 flex-1">
          <p className="line-clamp-2 text-[0.90625rem] font-medium leading-5 [overflow-wrap:anywhere]"><bdi>{search ? p.query : p.paper?.title}</bdi></p>
          <p className="text-muted">{says}<span className="ms-3.5">{when(item.createdAt, i18n.language)}</span></p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {failed && <Button variant="secondary" onClick={does("papers.notQueued", () => onAgain(item))}>{t("common:actions.retry")}</Button>}
          {!!papers?.length && <Button variant="secondary" aria-expanded={open} aria-controls={open ? found : undefined} onClick={() => setOpen(!open)}>{t(open ? "queue.hide" : "queue.show")}</Button>}
          {doc?.status === "ready" && <LinkButton to={`/reader/${doc.id}`} aria-label={`${t("papers.open")}: ${p.paper?.title ?? doc.title}`}>{t("papers.open")}</LinkButton>}
          {doc?.status === "error" && <LinkButton to="/library">{t("papers.openLibrary")}</LinkButton>}
          <ToolMenu icon={MoreHorizontal} label={t("common:actions.more")} align="end" items={[{ key: "remove", label: t("queue.remove"), icon: Trash2, danger: true, onSelect: does("queue.notRemoved", () => onRemove(item.id)) }]} />
        </div>
      </div>
      {(failed || trouble || (open && papers)) && (
        <div className="pb-1.5 ps-11 pt-1 leading-5">
          {failed && (p.paper ? <NotFetched paper={p.paper} error={error} online={online} /> : <p role="alert" className="text-danger">{error}</p>)}
          {trouble && <p role="alert" className="text-danger">{trouble}</p>}
          {open && papers && <div id={found}><PaperRows label={t("queue.results", { count: papers.length })} papers={papers} online={online} className="border-b-0" /></div>}
        </div>
      )}
    </li>
  );
});
