import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Badge, Button, ProgressBar } from "@/components/ui";
import { api, unwrap } from "@/lib/api";
import { useJob } from "@/lib/jobs";
import { saveExport } from "@/lib/saveExport";
import { useDocs, type DocRow } from "@/features/library/hooks";
import { useOnlineStatus, useRefs } from "./hooks";
import type { Citation, ExtractedTable, RefEntry, SavedFile } from "./types";

const authorsOf = (r: RefEntry): string => (r.csl.author ?? []).map((a) => a.family ?? a.literal ?? "").filter(Boolean).slice(0, 3).join(", ");

/** Tools that work on the papers already in the library (nothing here needs the internet). */
export function ToolsTab() {
  const { t } = useTranslation("research");
  const docs = useDocs(null);
  const ready = (docs.data ?? []).filter((d) => d.status === "ready");
  const [docId, setDocId] = useState<string>("");
  const doc = ready.find((d) => d.id === docId) ?? null;
  if (ready.length === 0) return <p className="text-sm text-muted">{t("matrix.noPapers")}</p>;
  return (
    <div className="space-y-8">
      <label className="block text-sm"><span className="mb-1 block font-medium">{t("tools.pickDoc")}</span>
        <select value={docId} onChange={(e) => setDocId(e.target.value)} className="h-9 w-full max-w-lg rounded-lg border border-border-strong bg-surface px-2.5">
          <option value="">{t("tools.choose")}</option>
          {ready.map((d) => <option key={d.id} value={d.id}>{d.title}</option>)}
        </select></label>
      {doc && <TablesSection doc={doc} />}
      {doc && <ReferencesSection doc={doc} />}
      <SynthesisSection docs={ready} />
    </div>
  );
}

async function saveFile(f: SavedFile): Promise<string | null> { return saveExport(f.file, f.filename, f.format); }

function TablesSection({ doc }: { doc: DocRow }) {
  const { t } = useTranslation("research");
  const job = useJob();
  const [msg, setMsg] = useState<string | null>(null);
  const tables = (job.state.result as { tables?: ExtractedTable[] } | null)?.tables;
  const isPdf = doc.mime === "application/pdf";
  const find = () => void job.run(async () => unwrap(await (await api()).POST("/api/v1/library/{doc_id}/tables/extract", { params: { path: { doc_id: doc.id } } })).jobId);
  const save = async (tb: ExtractedTable) => {
    try {
      const f = unwrap(await (await api()).POST("/api/v1/library/{doc_id}/tables/{page}/{index}/export-file", { params: { path: { doc_id: doc.id, page: tb.page, index: tb.index } } })) as unknown as SavedFile;
      const where = await saveFile(f);
      if (where) setMsg(t("matrix.savedTo", { where }));
    } catch (e) { setMsg(t("matrix.error", { error: e instanceof Error ? e.message : String(e) })); }
  };
  return (
    <section aria-label={t("tools.tables")} className="space-y-3">
      <h2 className="font-semibold">{t("tools.tables")}</h2>
      <p className="text-sm text-muted">{isPdf ? t("tools.tablesHelp") : t("tools.pdfOnly")}</p>
      <Button size="sm" variant="secondary" disabled={!isPdf || job.state.status === "running"} onClick={find}>{t("tools.findTables")}</Button>
      {job.state.status === "running" && <div role="status"><ProgressBar value={job.state.progress} label={t("tools.findTables")} /></div>}
      {job.state.status === "error" && <p role="alert" className="text-sm text-danger">{t("matrix.error", { error: job.state.error ?? "" })}</p>}
      {msg && <p role="status" className="text-sm text-muted">{msg}</p>}
      {tables && (tables.length === 0 ? <p role="status" className="text-sm text-muted">{t("tools.tablesNone")}</p> : (
        <ul className="space-y-3">
          {tables.map((tb) => (
            <li key={`${tb.page}-${tb.index}`} className="space-y-1 rounded-xl border border-border bg-surface p-3.5">
              <div className="flex items-center gap-2"><Badge>{t("matrix.page", { n: tb.page })}</Badge><span className="text-sm text-muted">{t("tools.tableSize", { rows: tb.rows.length, cols: tb.header.length })}</span>
                <Button size="sm" variant="secondary" className="ms-auto" onClick={() => void save(tb)}>{t("tools.saveCsv")}</Button></div>
              <div className="overflow-x-auto"><table className="text-sm"><thead><tr>{tb.header.map((h, i) => <th key={i} scope="col" className="border border-border px-2 py-1 text-start">{h}</th>)}</tr></thead>
                <tbody>{tb.rows.slice(0, 5).map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className="border border-border px-2 py-1">{c}</td>)}</tr>)}</tbody></table></div>
            </li>
          ))}
        </ul>
      ))}
    </section>
  );
}

function ReferencesSection({ doc }: { doc: DocRow }) {
  const { t } = useTranslation("research");
  const qc = useQueryClient();
  const job = useJob();
  const refs = useRefs(doc.id);
  const status = useOnlineStatus();
  const [msg, setMsg] = useState<string | null>(null);
  const extract = async () => {
    const s = await job.run(async () => unwrap(await (await api()).POST("/api/v1/research/references/extract", { body: { doc_id: doc.id, project_id: null } })).jobId);
    if (s.status === "done") await qc.invalidateQueries({ queryKey: ["refs", doc.id] });
  };
  const exportBib = async () => {
    try {
      const f = unwrap(await (await api()).POST("/api/v1/research/references/export-file", { params: { query: { doc_id: doc.id } }, body: { format: "bibtex" } })) as unknown as SavedFile;
      const where = await saveFile(f);
      if (where) setMsg(t("matrix.savedTo", { where }));
    } catch (e) { setMsg(t("matrix.error", { error: e instanceof Error ? e.message : String(e) })); }
  };
  const findOnline = async (r: RefEntry) => {
    await (await api()).POST("/api/v1/online/queue", { body: { kind: "search", payload: { query: r.csl.title ?? "", providers: null, limit: 5 } } });
    setMsg(t("tools.queuedSearch"));
    void qc.invalidateQueries({ queryKey: ["online-queue"] });
  };
  const summary = job.state.result as { found: number; added: number; duplicates: number; failed: number } | null;
  return (
    <section aria-label={t("tools.references")} className="space-y-3">
      <h2 className="font-semibold">{t("tools.references")}</h2>
      <p className="text-sm text-muted">{t("tools.refsHelp")}</p>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" disabled={job.state.status === "running"} onClick={() => void extract()}>{t("tools.extractRefs")}</Button>
        <Button size="sm" variant="ghost" disabled={!refs.data?.length} onClick={() => void exportBib()}>{t("tools.exportBib")}</Button>
      </div>
      {job.state.status === "running" && <div role="status" aria-live="polite" className="space-y-1 text-sm"><p>{job.state.message}</p><ProgressBar value={job.state.progress} label={t("tools.extractRefs")} /></div>}
      {job.state.status === "error" && <p role="alert" className="text-sm text-danger">{t("matrix.error", { error: job.state.error ?? "" })}</p>}
      {summary && <p role="status" className="text-sm text-muted">{t("tools.refsSummary", { added: summary.added, duplicates: summary.duplicates, failed: summary.failed })}</p>}
      {msg && <p role="status" className="text-sm text-muted">{msg}</p>}
      {refs.data && refs.data.length > 0 && (
        <ol aria-label={t("tools.references")} className="space-y-2">
          {refs.data.map((r) => (
            <li key={r.id} className="rounded-xl border border-border bg-surface p-3.5 text-sm">
              <p className="read text-[1.05rem] font-medium">{r.csl.title}</p>
              <p className="text-muted">{[authorsOf(r), r.csl.issued?.["date-parts"]?.[0]?.[0], r.csl["container-title"]].filter(Boolean).join(" · ")}</p>
              <div className="mt-1 flex flex-wrap items-center gap-2">
                {r.csl.DOI && <Badge>{r.csl.DOI}</Badge>}
                {r.libraryDocId ? <Badge tone="ok">{t("tools.inLibrary")}</Badge>
                  : status.data?.enabled && <Button size="sm" variant="ghost" onClick={() => void findOnline(r)}>{t("tools.findOnline")}</Button>}
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function SynthesisSection({ docs }: { docs: DocRow[] }) {
  const { t } = useTranslation("research");
  const job = useJob();
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [question, setQuestion] = useState("");
  const toggle = (id: string) => setPicked((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const result = job.state.status === "done" ? (job.state.result as { text: string; citations: Citation[] } | null) : null;
  return (
    <section aria-label={t("tools.synthesis")} className="space-y-3">
      <h2 className="font-semibold">{t("tools.synthesis")}</h2>
      <p className="text-sm text-muted">{t("tools.synthHelp")}</p>
      <ul aria-label={t("tools.synthPick")} className="max-h-40 space-y-1 overflow-y-auto rounded border border-border p-2">
        {docs.map((d) => <li key={d.id}><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={picked.has(d.id)} onChange={() => toggle(d.id)} />{d.title}</label></li>)}
      </ul>
      <input aria-label={t("tools.synthQuestion")} value={question} onChange={(e) => setQuestion(e.target.value)} placeholder={t("tools.synthQuestion")} className="h-9 w-full rounded-lg border border-border-strong bg-surface px-3 text-sm" />
      <Button size="sm" disabled={picked.size < 2 || job.state.status === "running"} onClick={() => void job.run(async () => unwrap(await (await api()).POST("/api/v1/research/synthesis", { body: { doc_ids: [...picked], question: question.trim() || null } })).jobId)}>{t("tools.synthRun")}</Button>
      {picked.size === 1 && <p className="text-xs text-muted">{t("tools.synthMin")}</p>}
      {job.state.status === "running" && <div role="status" aria-live="polite" className="space-y-1"><ProgressBar value={job.state.progress} label={t("tools.synthesising")} /><p className="whitespace-pre-wrap text-sm">{job.state.text}</p></div>}
      {job.state.status === "error" && <p role="alert" className="text-sm text-danger">{t("matrix.error", { error: job.state.error ?? "" })}</p>}
      {result && (
        <div className="space-y-2 rounded-xl border border-border bg-surface p-4">
          <p className="read whitespace-pre-wrap text-[1.1rem]">{result.text}</p>
          <ol aria-label={t("tools.sources")} className="space-y-0.5 text-xs text-muted">{result.citations.map((c) => <li key={c.n}>[{c.n}] {c.title}{c.label ? ` — ${c.label}` : ""}</li>)}</ol>
        </div>
      )}
    </section>
  );
}
