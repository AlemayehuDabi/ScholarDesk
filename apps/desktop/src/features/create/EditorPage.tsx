import type { Editor } from "@tiptap/core";
import { useQueryClient } from "@tanstack/react-query";
import { BarChart3, Download, GitCompare, Redo2, Sparkles, Undo2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { RightPanel } from "@/components/RightPanel";
import { Button, ProgressBar } from "@/components/ui";
import { DocumentEditor } from "@/editor/DocumentEditor";
import { api, unwrap } from "@/lib/api";
import { applySectionUpdate, diffDocument, wordCount, type DocSettings, type Document, type Section } from "@/lib/document";
import { streamJob } from "@/lib/sse";
import { useUi } from "@/stores/ui";
import { DataDialog } from "./DataDialog";
import { ExportDialog } from "./ExportDialog";
import { CompareDialog } from "@/features/refine/CompareDialog";
import { ProofreadPanel } from "@/features/refine/ProofreadPanel";
import { RefinePanel } from "@/features/refine/RefinePanel";
import { SelectionToolbar } from "@/features/refine/SelectionToolbar";
import { sectionTarget, targetFromSelection, type RefineTarget } from "@/features/refine/target";
import { useProofread, useRefine } from "@/features/refine/useRefine";
import { SaveError, fetchDocument, postOps } from "./hooks";
import { OutlineEditor } from "./OutlineEditor";
import { PropertiesPanel } from "./PropertiesPanel";
import { newSlide, SlideView } from "./SlideView";
import { VersionsPanel } from "./VersionsPanel";

type SaveState = "saved" | "saving" | "error" | "conflict";
const AUTOSAVE_MS = 1200;

export function EditorPage() {
  const { t } = useTranslation("create");
  const { docId = "" } = useParams();
  const [params, setParams] = useSearchParams();
  const qc = useQueryClient();
  const [server, setServer] = useState<Document | null>(null); // last persisted
  const [local, setLocal] = useState<Document | null>(null); // what the editor shows
  const [resetKey, setResetKey] = useState(0);
  const [save, setSave] = useState<SaveState>("saved");
  const [saveMsg, setSaveMsg] = useState("");
  const [busy, setBusy] = useState<null | { label: string; progress: number }>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [slideIndex, setSlideIndex] = useState(0);
  const [panel, setPanel] = useState<"history" | "properties" | "refine">("history");
  const [editor, setEditor] = useState<Editor | null>(null);
  const [selTarget, setSelTarget] = useState<RefineTarget | null>(null);
  const [compare, setCompare] = useState<{ from?: number; to?: string } | null>(null);
  const [dataOpen, setDataOpen] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const jobId = useRef<string | null>(null);
  const serverRef = useRef<Document | null>(null);
  const localRef = useRef<Document | null>(null);
  serverRef.current = server;
  localRef.current = local;

  const adopt = useCallback((d: Document) => { setServer(d); setLocal(d); setResetKey((k) => k + 1); setSave("saved"); }, []);
  useEffect(() => { void fetchDocument(docId).then(adopt).catch(() => setFailed(t("editor.saveError"))); }, [docId, adopt, t]);

  // -- saving -----------------------------------------------------------------------------------------
  const flush = useCallback(async (): Promise<boolean> => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    const s = serverRef.current, l = localRef.current;
    if (!s || !l) return true;
    const ops = diffDocument(s, l);
    if (ops.length === 0) { setSave("saved"); return true; }
    setSave("saving");
    try {
      const saved = await postOps(docId, ops, s.version, true);
      setServer(saved);
      setLocal((cur) => (cur ? { ...cur, version: saved.version, updatedAt: saved.updatedAt } : cur));
      setSave("saved");
      void qc.invalidateQueries({ queryKey: ["documents"] });
      return true;
    } catch (e) {
      if (e instanceof SaveError && e.status === 409) setSave("conflict");
      else { setSave("error"); setSaveMsg(e instanceof Error ? e.message : ""); }
      return false;
    }
  }, [docId, qc]);

  const schedule = useCallback(() => {
    setSave("saving");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), AUTOSAVE_MS);
  }, [flush]);
  useEffect(() => () => { if (timer.current) { clearTimeout(timer.current); void flush(); } }, [flush]);

  const edit = useCallback((next: Document) => { setLocal(next); schedule(); }, [schedule]);
  const patchSection = (id: string, patch: Partial<Section>) => local && edit({ ...local, sections: local.sections.map((s) => (s.id === id ? { ...s, ...patch } : s)) });

  // -- AI jobs ----------------------------------------------------------------------------------------
  const runJob = useCallback(async (label: string, start: () => Promise<string>) => {
    if (!(await flush())) return;
    setFailed(null);
    setBusy({ label, progress: 0.02 });
    try {
      const id = await start();
      jobId.current = id;
      let error: string | null = null;
      await streamJob(id, {
        onProgress: (p, m) => setBusy({ label: m || label, progress: p }),
        onOp: (op) => {
          if (op.op === "replace_section" && op.section) {
            const sec = op.section as unknown as Section;
            const v = Number(op.version);
            const apply = (d: Document | null) => (d ? applySectionUpdate(d, sec, v) : d);
            setServer(apply); setLocal(apply); setResetKey((k) => k + 1);
          }
        },
        onDone: (result) => {
          const failedParts = (result as { failed?: unknown[] } | null)?.failed;
          if (failedParts?.length) setFailed(t("outline.failed", { count: failedParts.length }));
        },
        onError: (e, cancelled) => { if (!cancelled) error = e; },
      });
      if (error) setFailed(t("outline.genError", { error }));
    } catch (e) {
      setFailed(t("outline.genError", { error: e instanceof Error ? e.message : String(e) }));
    } finally {
      jobId.current = null;
      setBusy(null);
      try { adopt(await fetchDocument(docId)); } catch { /* keep what we have */ }
      void qc.invalidateQueries({ queryKey: ["versions", docId] });
    }
  }, [flush, docId, adopt, qc, t]);

  const startOutline = useCallback((request: string, sources: string[]) =>
    runJob(t("outline.planning"), async () => unwrap(await (await api()).POST("/api/v1/documents/{doc_id}/outline", { params: { path: { doc_id: docId } }, body: { request, doc_ids: sources.length ? sources : null, collection_id: null } })).jobId),
  [runJob, docId, t]);
  const startWrite = (sectionIds?: string[]) =>
    runJob(t("outline.writing"), async () => unwrap(await (await api()).POST("/api/v1/documents/{doc_id}/generate", { params: { path: { doc_id: docId } }, body: { section_ids: sectionIds ?? null, doc_ids: (params.get("src") ?? "").split(",").filter(Boolean).length ? (params.get("src") ?? "").split(",").filter(Boolean) : null, collection_id: null } })).jobId);
  const stop = async () => { if (jobId.current) await (await api()).POST("/api/v1/jobs/{job_id}/cancel", { params: { path: { job_id: jobId.current } } }); };

  // Documents created from the gallery arrive with ?request=… : plan them right away, once.
  const started = useRef(false);
  useEffect(() => {
    const request = params.get("request");
    if (!request || !server || started.current) return;
    started.current = true;
    const next = new URLSearchParams(params);
    next.delete("request");
    setParams(next, { replace: true });
    void startOutline(request, (params.get("src") ?? "").split(",").filter(Boolean));
  }, [server, params, setParams, startOutline]);

  // -- history ------------------------------------------------------------------------------------------
  const historyCall = async (kind: "undo" | "redo") => {
    if (!(await flush())) return;
    const res = unwrap(await (await api()).POST(kind === "undo" ? "/api/v1/documents/{doc_id}/undo" : "/api/v1/documents/{doc_id}/redo", { params: { path: { doc_id: docId } } })) as { changed: boolean; document: Document };
    if (res.changed) adopt(res.document);
    void qc.invalidateQueries({ queryKey: ["versions", docId] });
  };
  const restore = async (version: number) => {
    if (!(await flush())) return;
    adopt(unwrap(await (await api()).POST("/api/v1/documents/{doc_id}/revert", { params: { path: { doc_id: docId } }, body: { version } })) as unknown as Document);
  };

  // -- refine and proofread: AI proposals that are reviewed, then accepted as one undoable version -------------
  const takeDocument = useCallback((d: Document) => { adopt(d); void qc.invalidateQueries({ queryKey: ["versions", docId] }); }, [adopt, qc, docId]);
  const refine = useRefine({ docId, flush, onDocument: takeDocument });
  const proof = useProofread({ docId, flush, onDocument: takeDocument });
  const openRefine = useCallback(() => { useUi.getState().openRightPanel(); setPanel("refine"); }, []);
  useEffect(() => {
    if (!editor) return;
    const update = () => {
      const d = localRef.current;
      if (!d) return;
      const { from, to } = editor.state.selection;
      setSelTarget(targetFromSelection(editor.state.doc, from, to, d.sections));
    };
    setSelTarget(null); // nothing is selected until the user selects (the editor's initial cursor is not a choice)
    editor.on("selectionUpdate", update);
    return () => { editor.off("selectionUpdate", update); };
  }, [editor, resetKey]);

  const applySettings = async (patch: Partial<DocSettings>) => {
    if (!(await flush()) || !serverRef.current) return;
    const saved = await postOps(docId, [{ op: "set_meta", patch: { settings: patch } }], serverRef.current.version, false);
    setServer(saved);
    setLocal((cur) => (cur ? { ...cur, settings: saved.settings, version: saved.version } : cur));
  };

  const insertData = async (kind: "table" | "chart", text: string, chartType: "bar" | "line" | "pie" | "scatter") => {
    if (!(await flush()) || !serverRef.current) return;
    const d = serverRef.current;
    const sec = d.kind === "slides" ? d.sections[Math.min(slideIndex, d.sections.length - 1)] : d.sections[d.sections.length - 1];
    if (!sec) return;
    const res = await (await api()).POST("/api/v1/documents/{doc_id}/blocks/from-data", {
      params: { path: { doc_id: docId } },
      body: { section_id: sec.id, after_block_id: sec.blocks[sec.blocks.length - 1]?.id ?? null, kind, text, chart_type: chartType, caption: null, base_version: d.version },
    });
    if (res.error !== undefined || !res.data) { setDataError(String((res.error as { detail?: unknown } | undefined)?.detail ?? "")); return; }
    setDataOpen(false); setDataError(null);
    adopt(res.data as unknown as Document);
  };

  if (failed && !local) return <div className="p-8" role="alert">{failed}</div>;
  if (!local) return <div className="p-8" role="status">…</div>;

  const slides = local.kind === "slides";
  const planned = local.sections.length === 0 || local.sections.every((s) => s.status === "outline");
  const locked = busy !== null || save === "conflict" || refine.running || proof.running;
  const slideSection = slides ? local.sections[Math.min(slideIndex, local.sections.length - 1)] : undefined;
  const target = slides ? (slideSection ? sectionTarget(slideSection) : null) : selTarget;
  const wholeSection = target ? (() => { const sec = local.sections.find((x) => x.id === target.sectionId); return sec ? sectionTarget(sec) : null; })() : null;
  const written = local.sections.filter((s) => s.status === "done").length;

  return (
    <div className="flex h-full flex-col">
      <header className="flex flex-wrap items-center gap-2 border-b border-border bg-surface px-3 py-2">
        <Link to="/create" className="text-sm text-accent underline">{t("editor.back")}</Link>
        <input aria-label={t("editor.title")} disabled={locked} value={local.title} onChange={(e) => edit({ ...local, title: e.target.value })} className="min-w-40 flex-1 bg-transparent text-lg font-semibold outline-none" />
        <span role="status" aria-live="polite" className="text-xs text-muted">
          {save === "saving" ? t("editor.saving") : save === "saved" ? t("editor.saved") : save === "error" ? `${t("editor.saveError")} ${saveMsg}` : t("editor.conflict")}
        </span>
        {save === "conflict" && <Button size="sm" onClick={() => void fetchDocument(docId).then(adopt)}>{t("editor.reload")}</Button>}
        <span className="text-xs text-muted">{t("editor.words", { count: wordCount(local) })}</span>
        <Button size="icon" variant="ghost" aria-label={t("editor.undo")} disabled={locked} onClick={() => void historyCall("undo")}><Undo2 className="size-4" /></Button>
        <Button size="icon" variant="ghost" aria-label={t("editor.redo")} disabled={locked} onClick={() => void historyCall("redo")}><Redo2 className="size-4" /></Button>
        <Button size="sm" variant="secondary" disabled={locked || planned} onClick={() => setDataOpen(true)}><BarChart3 className="size-4" aria-hidden />{t("editor.insertData")}</Button>
        <Button size="sm" variant="secondary" disabled={locked || planned} onClick={() => void flush().then((ok) => ok && setExportOpen(true))}><Download className="size-4" aria-hidden />{t("export.button")}</Button>
        {!planned && written < local.sections.length && <Button size="sm" disabled={locked} onClick={() => void startWrite()}>{t("outline.write")}</Button>}
        <Button size="sm" variant="secondary" disabled={locked || planned} onClick={openRefine}><Sparkles className="size-4" aria-hidden />{t("refine.button")}</Button>
        <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => setCompare({})}><GitCompare className="size-4" aria-hidden />{t("compare.button")}</Button>
        <Button size="sm" variant="ghost" onClick={() => { useUi.getState().openRightPanel(); setPanel(panel === "history" ? "properties" : "history"); }}>{panel === "history" ? t("editor.properties") : t("history.title")}</Button>
      </header>

      {busy && (
        <div role="status" aria-live="polite" className="flex items-center gap-3 border-b border-border bg-surface-2 px-4 py-2 text-sm">
          <span className="min-w-0 flex-1 truncate">{busy.label}</span>
          <div className="w-48"><ProgressBar value={busy.progress} label={busy.label} /></div>
          <Button size="sm" variant="secondary" onClick={() => void stop()}>{t("outline.stop")}</Button>
        </div>
      )}
      {failed && <div role="alert" className="border-b border-danger bg-danger/10 px-4 py-2 text-sm text-danger">{failed}</div>}
      {busy && <p className="px-4 pt-2 text-xs text-muted">{t("editor.readOnlyWhileWriting")}</p>}

      <div className="min-h-0 flex-1 overflow-y-auto">
        {planned ? (
          <div className="mx-auto max-w-3xl space-y-4 p-6">
            <div><h2 className="text-lg font-semibold">{t("outline.title")}</h2><p className="text-sm text-muted">{t("outline.hint")}</p></div>
            <OutlineEditor sections={local.sections} slides={slides} editable={!locked} onChange={(sections) => edit({ ...local, sections })} />
            <Button disabled={locked || local.sections.length === 0 || local.sections.some((s) => !s.title.trim())} onClick={() => void startWrite()}>{busy ? t("outline.writing") : t("outline.write")}</Button>
          </div>
        ) : slides ? (
          <SlideView sections={local.sections} index={slideIndex} editable={!locked} onSelect={setSlideIndex} onChange={patchSection}
            onAdd={() => { edit({ ...local, sections: [...local.sections, newSlide()] }); setSlideIndex(local.sections.length); }} />
        ) : (
          <div className="mx-auto max-w-3xl px-6 py-4">
            <DocumentEditor doc={local} editable={!locked} resetKey={resetKey} onChange={edit} onReady={setEditor} />
            <SelectionToolbar editor={editor} disabled={locked} onAsk={openRefine} onQuick={(a) => { if (selTarget) { openRefine(); void refine.run({ sectionId: selTarget.sectionId, blockIds: selTarget.blockIds, snippet: selTarget.snippet }, { action: a }); } }} />
          </div>
        )}
      </div>

      {dataOpen && <DataDialog error={dataError} onClose={() => { setDataOpen(false); setDataError(null); }} onInsert={(k, text, ct) => void insertData(k, text, ct)} />}
      {compare && <CompareDialog docId={docId} current={server?.version ?? local.version} initialFrom={compare.from} initialTo={compare.to} onClose={() => setCompare(null)} />}
      {exportOpen && <ExportDialog doc={server ?? local} onClose={() => setExportOpen(false)} />}
      <RightPanel>
        <div className="flex border-b border-border text-sm" role="tablist">
          {(["history", "properties", "refine"] as const).map((p) => (
            <button key={p} type="button" role="tab" aria-selected={panel === p} onClick={() => setPanel(p)} className={`flex-1 px-3 py-2 ${panel === p ? "border-b-2 border-accent font-medium" : "text-muted"}`}>{p === "history" ? t("history.title") : p === "properties" ? t("editor.properties") : t("refine.tab")}</button>
          ))}
        </div>
        {panel === "history" ? <VersionsPanel docId={docId} current={server?.version ?? local.version} disabled={locked} onRestore={(v) => void restore(v)} onCompare={(v) => setCompare({ from: v })} onCompareBranch={(b) => setCompare({ to: b })} onMerged={() => void fetchDocument(docId).then(adopt)} />
          : panel === "properties" ? <PropertiesPanel doc={local} disabled={locked} onChange={(p) => void applySettings(p)} />
          : <><RefinePanel target={target} sectionTarget={wholeSection} rf={refine} disabled={locked && !refine.running} /><div className="border-t border-border p-3"><ProofreadPanel pf={proof} disabled={locked && !proof.running} /></div></>}
      </RightPanel>
    </div>
  );
}
