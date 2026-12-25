import { useQueryClient } from "@tanstack/react-query";
import { Download, MoreHorizontal, Plus, Trash2, X } from "lucide-react";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { ToolMenu } from "@/components/Menu";
import { Empty, Failed, Loading, useConfirm } from "@/components/page";
import { Select } from "@/components/Select";
import { Notice, Tip, ToolButton } from "@/components/tools";
import { Button } from "@/components/ui";
import { useDocs } from "@/features/library/hooks";
import { ChooseModel, ModelNotice, useModel } from "@/features/models/ChooseModel";
import { api, unwrap } from "@/lib/api";
import { saveExport } from "@/lib/saveExport";
import { when } from "@/lib/when";
import { useMatrices, useMatrix } from "./hooks";
import { useKept, useKeptJob } from "@/lib/kept";
import { useMatrixRows } from "./matrixRows";
import { MatrixTable } from "./MatrixTable";
import { EMPTY_FORM, NewMatrix, type Form, type Plan } from "./NewMatrix";
import { Busy } from "./parts";
import { ResearchFrame } from "./ResearchFrame";
import type { MatrixRow, SavedFile } from "./types";
import { useWhy } from "./why";

/** The matrix that is being made, before the engine has given it an id. */
const MADE = "made";
const notices = "shrink-0 [&>div]:pe-3 [&>div]:ps-5"; // in line with what stands above and below

/** Papers against questions: the table is the page. Every answer leads to the page of the paper it came from and can be
 *  corrected in its place. A matrix is made in the background, so it goes on while the person looks at something else. */
export function MatrixTab() {
  const { t, i18n } = useTranslation("research"), why = useWhy();
  const qc = useQueryClient(), navigate = useNavigate();
  const docs = useDocs(null), saved = useMatrices(), model = useModel();
  const { job, run, stop, forget } = useKeptJob<{ matrixId: string }, Plan & { known: string[] }>("matrix");
  const [open, setOpen] = useKept<string | null>("matrix:open", null);
  const [form, setForm] = useKept<Form>("matrix:form", EMPTY_FORM);
  const [adding, setAdding] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [note, setNote] = useState<{ text: string; kind?: "failed" | "model"; again?: () => void } | null>(null);
  const [ask, asking] = useConfirm();

  const list = saved.data ?? [], plan = job.about, running = job.status === "running" && !!job.jobId;
  // its record is there as soon as the first paper is being read
  const madeId = job.result?.matrixId ?? (plan && job.jobId ? list.find((m) => !plan.known.includes(m.id))?.id : undefined) ?? null;
  const wanted = open === MADE ? madeId ?? (running ? MADE : null) : open;
  const current = wanted === MADE || list.some((m) => m.id === wanted) ? wanted : list[0]?.id ?? (running ? MADE : null);
  const making = running && plan && (current === MADE || current === madeId) ? plan : null;
  const matrix = useMatrix(current === MADE ? null : current);
  const { readings, unsaved, readAgain, drop, correct, giveUp } = useMatrixRows(current ?? "");

  // each paper is in the saved table as soon as it was read
  const step = job.at[0] ?? 0;
  const refresh = useCallback(() => Promise.all([qc.invalidateQueries({ queryKey: ["matrices"] }), qc.invalidateQueries({ queryKey: ["matrix"] })]), [qc]);
  useEffect(() => { if (running) void refresh(); }, [running, step, refresh]);
  // the button that opened the window is off while a matrix is made, and Stop goes once it was pressed: the keyboard goes on from the table
  useEffect(() => { const at = document.activeElement; if (running && (!at || at === document.body || (at as HTMLButtonElement).disabled)) document.getElementById("matrix")?.focus({ preventScroll: true }); }, [running, job.stopping]);

  // what had the keyboard is gone (a notice with its buttons, a deleted matrix): it goes on from the table
  const goOn = () => setTimeout(() => { if (document.activeElement === document.body) (document.getElementById("matrix") ?? document.getElementById("new-matrix"))?.focus({ preventScroll: true }); });

  const make = async (what: Plan) => {
    setNote(null);
    const end = await run(async () => {
      const { jobId } = unwrap(await (await api()).POST("/api/v1/research/matrix", { body: { name: what.name, doc_ids: what.papers.map((p) => p.id), columns: what.columns, project_id: null } }));
      setAdding(false);
      setOpen(MADE);
      return jobId;
    }, { ...what, known: list.map((m) => m.id) }, refresh);
    if (end.status === "done") setForm((f) => ({ ...EMPTY_FORM, lines: f.lines })); // the questions are kept for the next one
    else goOn(); // stopped or failed before its first paper: the table that had the keyboard is gone
  };
  const exportAs = async (format: "csv" | "xlsx") => {
    if (!current) return;
    setNote(null); setExporting(true);
    try {
      const f = unwrap(await (await api()).POST("/api/v1/research/matrices/{mid}/export-file", { params: { path: { mid: current } }, body: { format } })) as unknown as SavedFile;
      const where = await saveExport(f.file, f.filename, f.format);
      if (where) setNote({ text: t("matrix.savedTo", { where }) });
    } catch (e) { setNote({ kind: "failed", text: t("matrix.exportFailed", { error: why(e) }), again: () => void exportAs(format) }); }
    setExporting(false);
  };
  const remove = async () => {
    const i = list.findIndex((m) => m.id === current), m = list[i];
    if (!m || !(await ask({ title: t("matrix.confirmDelete", { name: m.name }), body: t("matrix.deleteBody"), action: t("matrix.delete"), danger: true }))) return;
    setNote(null);
    try {
      unwrap(await (await api()).DELETE("/api/v1/research/matrices/{mid}", { params: { path: { mid: m.id } } }));
      if (m.id === madeId) forget(); // how it ended is not said of a matrix that is gone
      setOpen((list[i + 1] ?? list[i - 1])?.id ?? null);
      await qc.invalidateQueries({ queryKey: ["matrices"] });
      goOn();
    } catch (e) { setNote({ kind: "failed", text: t("matrix.deleteFailed", { error: why(e) }), again: () => void remove() }); }
  };
  const again = async (row: MatrixRow) => {
    setNote(model.none ? { kind: "model", text: t("matrix.noModel") } : null);
    if (model.none || (Object.values(row.cells).some((c) => c.edited) && !(await ask({ title: t("matrix.againAsk"), body: t("matrix.againBody"), action: t("matrix.again") })))) return;
    readAgain(row.docId);
  };

  const unstarted = job.status === "error" && !job.jobId; // said in the window, or on the page if that was closed meanwhile
  const start = <Button id="new-matrix" disabled={running} onClick={() => { setNote(null); setAdding(true); }}><Plus aria-hidden />{t("matrix.new")}</Button>;
  const page = (children: ReactNode, actions?: ReactNode) => (
    <ResearchFrame flush actions={actions}>
      {children}
      {adding && <NewMatrix form={form} onForm={setForm} model={model} starting={job.status === "running"} error={unstarted ? why(job.error) : null} onBuild={(p) => void make(p)} onClose={() => { setAdding(false); if (unstarted) forget(); }} />}
      {asking}
    </ResearchFrame>
  );
  const onward = (what: () => void) => () => { what(); goOn(); };
  const close = (what: () => void) => <ToolButton icon={X} label={t("common:actions.close")} onClick={onward(what)} />;
  const retry = (what: () => void) => <Button size="sm" variant="secondary" onClick={onward(what)}>{t("common:actions.retry")}</Button>;

  if (!saved.data) return page(<div className="px-5 py-4">{saved.isError ? <Failed onRetry={() => void saved.refetch()} /> : <Loading label={t("tabs.matrix")} />}</div>);
  // how the last one ended, until it was read about
  const failure = job.status === "error" && !(unstarted && adding) && <Notice tone="danger" action={<>{plan && !madeId && retry(() => void make(plan))}{close(forget)}</>}>{t("matrix.makeFailed", { error: why(job.error) })}</Notice>;
  if (!current) {
    const some = docs.data?.some((d) => d.status === "ready") ?? true;
    return page(<div className="min-h-0 flex-1 overflow-y-auto"><div className={notices}>{failure}</div><Empty title={t("matrix.firstTitle")} body={some ? t("matrix.first") : t("matrix.firstNoPapers")} action={some ? start : <Button onClick={() => navigate("/library")}>{t("matrix.toLibrary")}</Button>} /></div>);
  }

  const m = matrix.data ?? (making && !matrix.isError ? { id: "", name: making.name, columns: making.columns, rows: [] } : null);
  const name = m?.name ?? list.find((x) => x.id === current)?.name ?? "", failed = m?.rows.filter((r) => r.error).length ?? 0;
  const total = plan?.papers.length ?? 0, n = Math.max(1, step), read = m?.rows.length ?? 0;
  // the others say how many papers they hold, or their date where two have one name; this one's count stands beside it
  const more = (x: (typeof list)[number]) => (list.some((y) => y !== x && y.name === x.name) ? when(x.createdAt, i18n.language) : t("matrix.papers", { count: x.rows }));
  const options = [...(making && !madeId ? [{ value: MADE, label: making.name }] : []), ...list.map((x) => ({ value: x.id, label: x.id === current ? x.name : `${x.name}, ${more(x)}` }))];
  return page(
    <>
      <div className="flex h-12 shrink-0 items-center gap-3 border-b border-border pe-3 ps-5">
        {options.length > 1
          ? <Select aria-label={`${t("matrix.saved")}: ${name}`} value={current} onChange={(id) => { setNote(null); setOpen(id); }} options={options} className="title-serif -ms-2.5 h-8 max-w-[min(480px,56%)] border-transparent bg-transparent px-2.5 text-[1.0625rem] leading-6 hover:border-transparent hover:bg-fill [&>span>span]:[unicode-bidi:plaintext] [&>span]:min-w-0" />
          : <h2 dir="auto" title={name} className="title-serif min-w-0 truncate text-[1.0625rem] leading-6">{name}</h2>}
        {read > 0 && (
          <p className="flex shrink-0 gap-3 text-[0.8125rem] text-muted">
            {!making && <span>{t("matrix.papers", { count: read })}</span>}
            {failed > 0 && <span className="text-danger">{t("matrix.unread", { count: failed })}</span>}
          </p>
        )}
        {!making && (
          <div className="ms-auto flex shrink-0 items-center gap-1">
            {(!m || read > 0) && <ToolMenu label={t("matrix.export")} icon={Download} value={exporting ? t("matrix.exporting") : t("matrix.export")} align="end" items={[
              { key: "xlsx", label: t("matrix.xlsx"), disabled: exporting, onSelect: () => void exportAs("xlsx") }, { key: "csv", label: t("matrix.csv"), disabled: exporting, onSelect: () => void exportAs("csv") },
            ]} />}
            <ToolMenu label={t("common:actions.more")} icon={MoreHorizontal} align="end" items={[{ key: "delete", label: t("matrix.delete"), icon: Trash2, danger: true, onSelect: () => void remove() }]} />
          </div>
        )}
      </div>
      {/* under the name, so that the name stays where it is when a matrix is started */}
      {running && plan && (
        <Busy label={job.stopping ? t("matrix.stopping") : making ? t("matrix.reading", { n, total, title: plan.papers[n - 1]?.title ?? "" }) : t("matrix.readingFor", { name: plan.name, n, total })}
          since={job.since} value={job.progress} onStop={job.stopping ? undefined : () => void stop()} className="shrink-0 border-b border-border px-5 py-3" />
      )}
      <div className={notices}>
        {failure}
        {job.status === "cancelled" && current === madeId && read > 0 && <Notice action={close(forget)}>{t("matrix.stopped", { read, total })}</Notice>}
        {job.status === "done" && madeId && current !== madeId && plan && <Notice action={<><Button size="sm" variant="secondary" onClick={() => { setOpen(madeId); forget(); }}>{t("matrix.open")}</Button>{close(forget)}</>}>{t("matrix.ready", { name: plan.name })}</Notice>}
        {readings.map((r) => { // a paper that has no answers says it in its own row
          const row = r.state === "failed" && m?.rows.find((x) => x.docId === r.docId && !x.error);
          return row && <Notice key={r.docId} tone="danger" action={<>{retry(() => readAgain(r.docId))}{close(() => drop(r.docId))}</>}>{t("matrix.againFailed", { title: row.title, error: why(r.error) })}</Notice>;
        })}
        {note?.kind === "model" ? <ModelNotice model={model} text={note.text} className="rounded-none"><div className="flex gap-1"><ChooseModel model={model} /><Button size="sm" variant="ghost" onClick={onward(() => setNote(null))}>{t("common:actions.close")}</Button></div></ModelNotice>
          : note && <Notice tone={note.kind ? "danger" : "info"} action={<>{note.again && retry(note.again)}{close(() => setNote(null))}</>}>{note.text}</Notice>}
      </div>
      {!m ? <div className="px-5 py-4">{matrix.isError ? <Failed onRetry={() => void matrix.refetch()} /> : <Loading label={name} />}</div>
        : read === 0 && !making ? <Empty title={t("matrix.noRows")} body={t("matrix.noRowsHelp")} action={<Button variant="secondary" onClick={() => void remove()}>{t("matrix.delete")}</Button>} />
        : <MatrixTable m={m} coming={making?.papers.slice(read)} making={!!making} readings={readings} unsaved={unsaved} inLibrary={(id) => docs.data?.some((d) => d.id === id) ?? true} onAgain={(row) => void again(row)} onCorrect={correct} onGiveUp={giveUp} />}
    </>,
    running ? <Tip label={t("matrix.oneAtATime")}>{start}</Tip> : start,
  );
}
