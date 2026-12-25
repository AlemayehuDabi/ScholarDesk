import { Info, MoreHorizontal, Trash2 } from "lucide-react";
import { memo, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { FileGlyph } from "@/components/FileGlyph";
import { ToolMenu } from "@/components/Menu";
import { Button, ProgressBar } from "@/components/ui";
import { cn } from "@/lib/cn";
import { when } from "@/lib/when";
import { isBusy, type DocRow } from "./hooks";
import { sayError, sayStep, sayWarnings, tellsMore } from "./text";
import { useWork, type Step } from "./work";

export interface DocActions { onAsk: (d: DocRow) => void; onDelete: (d: DocRow) => void; onRetry: (d: DocRow) => void }

/** Reading ends with the app: a file that was still on its way when this window opened has no job any more. */
const cutOff = (d: DocRow) => (isBusy(d) ? Date.parse(d.created_at) < performance.timeOrigin : /^(Job)?Cancelled\b/.test(d.error ?? ""));
const stateOf = (d: DocRow, step: Step | undefined, stopped: boolean) => (step ? "reading" : (stopped && d.status !== "ready") || cutOff(d) ? "stopped" : isBusy(d) ? "reading" : d.status);

/** Rows and their column names share one grid, so facts stand under each other whatever the language or the state. */
const line = "col-span-full grid grid-cols-subgrid items-center px-2";
/** A title is as wide as its words: an Arabic one in an English page still begins next to its file, and is cut at its own end. */
const name = "block w-fit max-w-full truncate text-[0.90625rem] font-medium leading-5";

const Doc = memo(function Doc({ d, leaving, on }: { d: DocRow; leaving: boolean; on: DocActions }) {
  const { t, i18n } = useTranslation("library");
  const step = useWork((s) => s.reading[d.id]), stopped = useWork((s) => !!s.stopped[d.id]);
  const state = stateOf(d, step, stopped), ready = state === "ready", title = d.title || d.original_name || "";
  const says = sayStep(step?.message ?? "", d.status, t), waiting = step ? !step.message : d.status === "queued";
  // Said aloud when a reading fails before your eyes, not for every old failure each time the library opens.
  const [watched, setWatched] = useState(false);
  if (state === "reading" && !watched) setWatched(true);
  const under: ReactNode = leaving ? t("deleting")
    : ready ? tellsMore(title, d.original_name) && <bdi>{d.original_name}</bdi>
    : state === "error" ? <span role={watched ? "alert" : undefined} className="block whitespace-normal text-pretty text-danger">{sayError(d.error, t)}</span>
    : state === "stopped" ? <span className="block whitespace-normal">{t("stopped")}</span>
    : waiting ? t("status.queued")
    : !step ? says // read by a job that was not started here: it is known what it does, not how far it is
    : <span className="flex items-center gap-2.5"><span className="w-28 shrink-0 [&>div]:bg-fill-strong"><ProgressBar value={step.value} label={says} /></span><span className="min-w-0 truncate">{says}</span></span>;
  return (
    <li data-doc={d.id} aria-busy={leaving || undefined} className={cn(line, "relative min-h-14 py-2 transition-colors", ready && "hover:bg-fill", leaving && "pointer-events-none opacity-50")}>
      <span className={cn("me-0.5", !ready && "opacity-50")}><FileGlyph name={d.original_name ?? title} /></span>
      <div className="min-w-0">
        {ready ? <Link to={`/reader/${d.id}`} dir="auto" title={title} className={cn(name, "text-text outline-offset-4 after:absolute after:inset-0")}>{title}</Link>
          : <span dir="auto" title={title} className={name}>{title}</span>}
        {under && <div className="truncate text-[0.8125rem] leading-[1.125rem] text-muted">{under}</div>}
        {ready && sayWarnings(d.warnings, t, i18n.language).map((w) => <p key={w} className="flex items-start gap-1.5 text-pretty text-[0.8125rem] leading-[1.125rem] text-text-2"><Info aria-hidden className="mt-0.5 size-3.5 shrink-0 text-muted" />{w}</p>)}
      </div>
      <span className="text-end text-[0.8125rem] tabular-nums text-muted">{!!d.pages && <><span className="sr-only">{t("pages", { count: d.pages })}</span><span aria-hidden>{d.pages}</span></>}</span>
      <span className="ps-2 text-end text-[0.8125rem] tabular-nums text-muted"><span className="sr-only">{t("col.added")} </span><time dateTime={d.created_at} className="inline-block first-letter:uppercase">{when(d.created_at, i18n.language)}</time></span>
      <div className="relative z-10 flex items-center justify-end gap-0.5 ps-1">
        {ready && <Button size="sm" variant="ghost" aria-label={t("askAbout", { title })} onClick={() => on.onAsk(d)}>{t("ask")}</Button>}
        {(state === "error" || state === "stopped") && <Button size="sm" variant="secondary" className="me-1" aria-label={`${t("common:actions.retry")}: ${title}`} onClick={() => on.onRetry(d)}>{t("common:actions.retry")}</Button>}
        <span role="group" aria-label={title}><ToolMenu icon={MoreHorizontal} label={t("common:actions.more")} align="end" items={[{ key: "delete", label: t("deleteDoc.action"), icon: Trash2, danger: true, onSelect: () => on.onDelete(d) }]} /></span>
      </div>
    </li>
  );
});

/** The documents, newest first. A row says how its file is only when it is not simply ready; the whole row opens it. */
export const DocList = memo(function DocList({ docs, leaving, on }: { docs: DocRow[]; /** Being deleted. */ leaving: string | null; on: DocActions }) {
  const { t } = useTranslation("library");
  return (
    <div className="grid grid-cols-[auto_minmax(0,1fr)_auto_auto_auto] gap-x-3">
      {/* for the eye: each row names its own facts for a screen reader */}
      <div aria-hidden className={cn(line, "sticky top-0 z-20 h-9 border-b border-border bg-bg text-[0.78125rem] text-muted")}>
        <span className="col-start-2">{t("col.title")}</span><span className="text-end">{t("col.pages")}</span><span className="ps-2 text-end">{t("col.added")}</span>
      </div>
      <ul aria-label={t("documents")} className="col-span-full grid grid-cols-subgrid divide-y divide-border border-b border-border">
        {docs.map((d) => <Doc key={d.id} d={d} leaving={leaving === d.id} on={on} />)}
      </ul>
    </div>
  );
});
