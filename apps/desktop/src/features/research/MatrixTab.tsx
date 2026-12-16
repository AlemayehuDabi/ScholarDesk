import { useQueryClient } from "@tanstack/react-query";
import { Download, RefreshCw, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Badge, Button, ProgressBar } from "@/components/ui";
import { api, unwrap } from "@/lib/api";
import { useJob } from "@/lib/jobs";
import { saveExport } from "@/lib/saveExport";
import { useDocs } from "@/features/library/hooks";
import { useMatrices, useMatrix, useMatrixDefaults } from "./hooks";
import type { Matrix, MatrixColumn, MatrixRow, SavedFile } from "./types";

const slug = (label: string, taken: Set<string>): string => {
  const base = label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").replace(/^[0-9]+/, "");
  let key = base ? base.slice(0, 20) : "col";
  for (let n = 2; taken.has(key); n++) key = `${base || "col"}_${n}`.slice(0, 24);
  return key;
};

/** Papers x questions. Every cell points at a page of the paper it came from; cells can be corrected by hand. */
export function MatrixTab() {
  const { t } = useTranslation("research");
  const qc = useQueryClient();
  const docs = useDocs(null);
  const defaults = useMatrixDefaults();
  const saved = useMatrices();
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [name, setName] = useState("");
  const [columns, setColumns] = useState<MatrixColumn[] | null>(null);
  const [newCol, setNewCol] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const job = useJob();
  const matrix = useMatrix(openId);
  const cols = columns ?? defaults.data ?? [];
  const ready = (docs.data ?? []).filter((d) => d.status === "ready");

  useEffect(() => { if (!openId && saved.data?.length) setOpenId(saved.data[0]!.id); }, [saved.data, openId]);

  const toggle = (id: string) => setPicked((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const build = async () => {
    setNotice(null);
    const state = await job.run(async () => unwrap(await (await api()).POST("/api/v1/research/matrix", {
      body: { name: name.trim() || t("matrix.defaultName"), doc_ids: [...picked], columns: cols, project_id: null },
    })).jobId);
    if (state.status === "done") {
      const id = (state.result as { matrixId: string }).matrixId;
      await qc.invalidateQueries({ queryKey: ["matrices"] });
      await qc.invalidateQueries({ queryKey: ["matrix", id] });
      setOpenId(id);
    }
  };
  const addColumn = () => {
    const label = newCol.trim();
    if (!label || cols.length >= 10) return;
    setColumns([...cols, { key: slug(label, new Set(cols.map((c) => c.key))), label }]);
    setNewCol("");
  };
  const exportAs = async (format: "csv" | "xlsx") => {
    if (!openId) return;
    try {
      const f = unwrap(await (await api()).POST("/api/v1/research/matrices/{mid}/export-file", { params: { path: { mid: openId } }, body: { format } })) as unknown as SavedFile;
      const where = await saveExport(f.file, f.filename, f.format);
      if (where) setNotice(t("matrix.savedTo", { where }));
    } catch (e) { setNotice(t("matrix.error", { error: e instanceof Error ? e.message : String(e) })); }
  };
  const remove = async () => {
    if (!openId || !window.confirm(t("matrix.confirmDelete"))) return;
    await (await api()).DELETE("/api/v1/research/matrices/{mid}", { params: { path: { mid: openId } } });
    setOpenId(null);
    await qc.invalidateQueries({ queryKey: ["matrices"] });
  };

  return (
    <div className="space-y-6">
      <section aria-label={t("matrix.new")} className="space-y-3 rounded-xl border border-border bg-surface p-5">
        <h2 className="font-semibold">{t("matrix.new")}</h2>
        <p className="text-sm text-muted">{t("matrix.intro")}</p>
        {ready.length === 0 ? <p className="text-sm text-muted">{t("matrix.noPapers")}</p> : (
          <ul aria-label={t("matrix.pick")} className="max-h-48 space-y-1 overflow-y-auto rounded-lg border border-border p-2.5">
            {ready.map((d) => (
              <li key={d.id}><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={picked.has(d.id)} onChange={() => toggle(d.id)} />{d.title}</label></li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={t("matrix.columns")}>
          {cols.map((c) => (
            <Badge key={c.key} className="gap-1">{c.label}
              <button type="button" aria-label={t("matrix.removeColumn", { name: c.label })} disabled={cols.length <= 1} onClick={() => setColumns(cols.filter((x) => x.key !== c.key))} className="text-muted hover:text-danger">×</button>
            </Badge>
          ))}
          <input aria-label={t("matrix.columnLabel")} value={newCol} onChange={(e) => setNewCol(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") addColumn(); }} placeholder={t("matrix.columnPlaceholder")} className="h-7 rounded-lg border border-border-strong bg-surface px-2 text-sm" />
          <Button size="sm" variant="secondary" disabled={!newCol.trim() || cols.length >= 10} onClick={addColumn}>{t("matrix.addColumn")}</Button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input aria-label={t("matrix.name")} value={name} onChange={(e) => setName(e.target.value)} placeholder={t("matrix.defaultName")} className="h-9 min-w-48 flex-1 rounded-lg border border-border-strong bg-surface px-3 text-sm" />
          <Button disabled={picked.size === 0 || job.state.status === "running"} onClick={() => void build()}>{t("matrix.build", { count: picked.size })}</Button>
        </div>
        {job.state.status === "running" && (
          <div role="status" aria-live="polite" className="space-y-1 text-sm"><p>{job.state.message || t("matrix.building")}</p><ProgressBar value={job.state.progress} label={t("matrix.building")} />
            <Button size="sm" variant="secondary" onClick={() => void job.cancel()}>{t("matrix.stop")}</Button></div>
        )}
        {job.state.status === "error" && <p role="alert" className="text-sm text-danger">{t("matrix.error", { error: job.state.error ?? "" })}</p>}
      </section>

      {(saved.data?.length ?? 0) > 0 && (
        <section aria-label={t("matrix.saved")} className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <label className="text-sm font-medium" htmlFor="matrix-pick">{t("matrix.saved")}</label>
            <select id="matrix-pick" value={openId ?? ""} onChange={(e) => setOpenId(e.target.value)} className="h-8 rounded-lg border border-border-strong bg-surface px-2 text-sm">
              {saved.data!.map((m) => <option key={m.id} value={m.id}>{m.name} ({m.rows})</option>)}
            </select>
            <Button size="sm" variant="secondary" onClick={() => void exportAs("csv")}><Download className="size-4" aria-hidden />{t("matrix.exportCsv")}</Button>
            <Button size="sm" variant="secondary" onClick={() => void exportAs("xlsx")}><Download className="size-4" aria-hidden />{t("matrix.exportXlsx")}</Button>
            <Button size="icon" variant="ghost" aria-label={t("matrix.delete")} onClick={() => void remove()}><Trash2 className="size-4" /></Button>
          </div>
          {notice && <p role="status" className="text-sm text-muted">{notice}</p>}
          {matrix.data && <MatrixTable m={matrix.data} />}
        </section>
      )}
    </div>
  );
}

function MatrixTable({ m }: { m: Matrix }) {
  const { t } = useTranslation("research");
  const qc = useQueryClient();
  const [editing, setEditing] = useState<{ docId: string; key: string; text: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: ["matrix", m.id] });
  const saveCell = async () => {
    if (!editing) return;
    await (await api()).PUT("/api/v1/research/matrices/{mid}/cell", { params: { path: { mid: m.id } }, body: { doc_id: editing.docId, key: editing.key, text: editing.text } });
    setEditing(null);
    await refresh();
  };
  const redo = async (row: MatrixRow) => {
    setBusy(row.docId);
    try {
      const id = unwrap(await (await api()).POST("/api/v1/research/matrices/{mid}/rows/{doc_id}/regenerate", { params: { path: { mid: m.id, doc_id: row.docId } } })).jobId;
      const { streamJob } = await import("@/lib/sse");
      await streamJob(id, {});
    } finally { setBusy(null); await refresh(); }
  };
  return (
    <div className="overflow-x-auto rounded-xl border border-border bg-surface">
      <table className="min-w-full border-separate border-spacing-0 text-sm">
        <caption className="sr-only">{m.name}</caption>
        <thead><tr>
          <th scope="col" className="sticky start-0 z-10 border-b border-border bg-surface px-3.5 py-2.5 text-start text-[13px] font-medium text-muted">{t("matrix.paper")}</th>
          {m.columns.map((c) => <th key={c.key} scope="col" className="border-b border-border bg-surface px-3.5 py-2.5 text-start text-[13px] font-medium text-muted">{c.label}</th>)}
          <th scope="col" className="border-b border-border bg-surface p-2"><span className="sr-only">{t("matrix.redo")}</span></th>
        </tr></thead>
        <tbody>
          {m.rows.map((r) => (
            <tr key={r.docId} className="align-top">
              <th scope="row" className="read sticky start-0 z-10 min-w-56 border-b border-border bg-surface px-3.5 py-3 text-start text-[1.05rem] font-medium leading-snug">{r.title}<div className="font-sans text-[13px] font-normal text-muted">{[r.authors, r.year].filter(Boolean).join(" · ")}</div></th>
              {r.error ? <td colSpan={m.columns.length} className="border-b border-border px-3.5 py-3 text-danger" role="alert">{t("matrix.failedRow", { error: r.error })}</td>
                : m.columns.map((c) => {
                  const cell = r.cells[c.key];
                  const open = editing?.docId === r.docId && editing.key === c.key;
                  return (
                    <td key={c.key} className="min-w-44 border-b border-border px-3.5 py-3">
                      {open ? (
                        <div className="space-y-1">
                          <textarea aria-label={t("matrix.editCell", { column: c.label })} rows={3} value={editing.text} onChange={(e) => setEditing({ ...editing, text: e.target.value })} className="w-full rounded-lg border-2 border-brass bg-surface p-2" />
                          <div className="flex gap-1"><Button size="sm" onClick={() => void saveCell()}>{t("matrix.save")}</Button><Button size="sm" variant="ghost" onClick={() => setEditing(null)}>{t("matrix.cancel")}</Button></div>
                        </div>
                      ) : (
                        <button type="button" onClick={() => setEditing({ docId: r.docId, key: c.key, text: cell?.text ?? "" })} aria-label={t("matrix.editCell", { column: c.label })} className="w-full rounded text-start hover:bg-surface-2">
                          <span className={cell?.text === "Not reported" ? "text-muted" : ""}>{cell?.text ?? ""}</span>
                          {cell?.page ? <Badge tone="brass" className="ms-1 h-[18px] rounded px-1.5">{t("matrix.page", { n: cell.page })}</Badge> : null}
                          {cell?.edited ? <Badge tone="outline" className="ms-1 h-[18px]">{t("matrix.edited")}</Badge> : null}
                        </button>
                      )}
                    </td>
                  );
                })}
              <td className="border-b border-border px-2 py-3"><Button size="icon" variant="ghost" aria-label={t("matrix.redoRow", { title: r.title })} disabled={busy === r.docId} onClick={() => void redo(r)}><RefreshCw className="size-4" /></Button></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
