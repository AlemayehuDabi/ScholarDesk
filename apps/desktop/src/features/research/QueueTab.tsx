import { useQueryClient } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { Badge, Button, ProgressBar } from "@/components/ui";
import { api, unwrap } from "@/lib/api";
import { useJob } from "@/lib/jobs";
import { useOnlineStatus, useQueue } from "./hooks";
import { PaperCard } from "./PaperCard";
import type { QueueItem } from "./types";

/** "Fetch once, study forever": searches and downloads wait here until there is a connection. */
export function QueueTab() {
  const { t } = useTranslation("research");
  const qc = useQueryClient();
  const status = useOnlineStatus();
  const enabled = status.data?.enabled ?? false;
  const queue = useQueue(enabled);
  const job = useJob();
  const ran = useRef(false);

  const run = async () => {
    const s = await job.run(async () => unwrap(await (await api()).POST("/api/v1/online/queue/run")).jobId);
    void qc.invalidateQueries({ queryKey: ["online-queue"] });
    void qc.invalidateQueries({ queryKey: ["online-status"] });
    void qc.invalidateQueries({ queryKey: ["library"] });
    return s;
  };
  // Waiting items start by themselves when the page opens and whenever the connection comes back.
  const pending = queue.data?.filter((i) => i.status === "pending").length ?? 0;
  useEffect(() => {
    if (enabled && pending > 0 && !ran.current) { ran.current = true; void run(); }
  }, [enabled, pending]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const on = () => { if (enabled) void run(); };
    window.addEventListener("online", on);
    return () => window.removeEventListener("online", on);
  }, [enabled]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!status.data) return <p role="status" className="text-sm text-muted">…</p>;
  if (!enabled) return <p className="rounded-lg border border-border bg-surface p-5 text-sm text-muted">{t("papers.offBody")} <Link to="/settings" className="text-accent underline">{t("papers.goSettings")}</Link></p>;
  const items = queue.data ?? [];
  const result = job.state.result as { offline?: boolean; remaining?: number } | null;
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <h2 className="font-semibold">{t("queue.title")}</h2>
        <Button size="sm" disabled={pending === 0 || job.state.status === "running"} onClick={() => void run()}>{t("queue.run")}</Button>
      </div>
      {job.state.status === "running" && <div role="status" aria-live="polite" className="space-y-1 text-sm"><p>{job.state.message || t("queue.running")}</p><ProgressBar value={job.state.progress} label={t("queue.running")} /></div>}
      {result?.offline && <p role="status" className="text-sm text-muted">{t("queue.offline", { count: result.remaining ?? 0 })}</p>}
      {items.length === 0 ? <p className="text-sm text-muted">{t("queue.empty")}</p> : (
        <ul className="space-y-2">
          {items.map((i) => <QueueRow key={i.id} item={i} onRemove={async () => { await (await api()).DELETE("/api/v1/online/queue/{item_id}", { params: { path: { item_id: i.id } } }); void qc.invalidateQueries({ queryKey: ["online-queue"] }); }} />)}
        </ul>
      )}
    </div>
  );
}

function QueueRow({ item, onRemove }: { item: QueueItem; onRemove: () => void }) {
  const { t } = useTranslation("research");
  const p = item.payload as { query?: string; paper?: { title?: string } };
  const label = item.kind === "search" ? t("queue.search", { query: p.query ?? "" }) : t("queue.download", { title: p.paper?.title ?? "" });
  return (
    <li className="space-y-2 rounded-lg border border-border bg-surface p-3">
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1 truncate">{label}</span>
        <Badge className={item.status === "done" ? "border-ok text-ok" : item.status === "error" ? "border-danger text-danger" : ""}>{t(`queue.status.${item.status}`)}</Badge>
        <Button size="icon" variant="ghost" aria-label={t("queue.remove")} onClick={onRemove}><Trash2 className="size-4" /></Button>
      </div>
      {item.error && <p role="alert" className="text-sm text-danger">{item.error}</p>}
      {item.kind === "search" && item.status === "done" && item.result?.papers && (
        <details><summary className="cursor-pointer text-sm text-accent">{t("queue.results", { count: item.result.papers.length })}</summary>
          <ul className="mt-2 space-y-2">{item.result.papers.map((paper) => <PaperCard key={paper.id} paper={paper} />)}</ul></details>
      )}
    </li>
  );
}
