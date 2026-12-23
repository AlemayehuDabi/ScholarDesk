import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useProofread, useRefine } from "@/features/refine/useRefine";
import { api, unwrap } from "@/lib/api";
import { applySectionUpdate, diffDocument, type DocSettings, type Document, type Section } from "@/lib/document";
import { streamJob } from "@/lib/sse";
import type { JobOutcome } from "./AssistantChat";
import { SaveError, fetchDocument, postOps } from "./hooks";

export type SaveState = "saved" | "saving" | "error" | "conflict";
/** What the running job is doing. `step` is in the interface language, `sectionId` the part being written. */
export interface Busy { label: string; progress: number; step: string | null; sectionId: string | null }
/** Something done to the whole document that did not work, and the way to try it again. */
export interface Trouble { text: string; again: () => void }
export type DataKind = "table" | "chart";
export type ChartKind = "bar" | "line" | "pie" | "scatter";
const AUTOSAVE_MS = 1200;

/** Why something failed, for people: a server that does not answer has no words of its own. */
export const reason = (e: unknown, t: (key: string) => string): string => (e instanceof TypeError ? t("trouble.noAnswer") : e instanceof Error ? e.message : String(e));

/** An open document: its text, saving, undo and versions, the AI jobs that write it, and proposals to change it.
 *  The page for documents and the slide editor share it; how it looks is theirs. */
export function useDocumentSession(docId: string, sources: string[]) {
  const { t } = useTranslation("create");
  const qc = useQueryClient();
  const [server, setServer] = useState<Document | null>(null); // last persisted
  const [local, setLocal] = useState<Document | null>(null); // what the editor shows
  const [resetKey, setResetKey] = useState(0);
  const [save, setSave] = useState<SaveState>("saved");
  const [saveMsg, setSaveMsg] = useState("");
  const [busy, setBusy] = useState<Busy | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [lost, setLost] = useState(false); // the document could not be opened
  const [trouble, setTrouble] = useState<Trouble | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const jobId = useRef<string | null>(null);
  const serverRef = useRef<Document | null>(null);
  const localRef = useRef<Document | null>(null);
  /** States that must become versions of their own, oldest first, so that one undo takes back one step. */
  const marks = useRef<{ doc: Document; coalesce: boolean }[]>([]);
  const fresh = useRef(false); // the next typing starts a new version
  const saving = useRef<Promise<boolean>>(Promise.resolve(true));

  const putServer = useCallback((d: Document) => { serverRef.current = d; setServer(d); }, []);
  const putLocal = useCallback((d: Document) => { localRef.current = d; setLocal(d); }, []);
  const adopt = useCallback((d: Document) => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    marks.current = [];
    fresh.current = true; // typing never joins what was there before, such as a slide added just before the deck was closed
    putServer(d); putLocal(d); setResetKey((k) => k + 1); setSave("saved");
  }, [putServer, putLocal]);
  const reload = useCallback(async () => {
    setLost(false); setFailed(null);
    try { adopt(await fetchDocument(docId)); } catch { setLost(true); setFailed(t("editor.saveError")); }
  }, [docId, adopt, t]);
  useEffect(() => { void reload(); }, [reload]);

  // -- saving -----------------------------------------------------------------------------------------
  const saveAll = useCallback(async (): Promise<boolean> => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    let wrote = false;
    try {
      for (;;) {
        const s = serverRef.current, mark = marks.current[0], to = mark?.doc ?? localRef.current;
        if (!s || !to) return true;
        const ops = diffDocument(s, to);
        if (ops.length > 0) {
          setSave("saving");
          const saved = await postOps(docId, ops, s.version, mark ? mark.coalesce : !fresh.current);
          if (!mark) fresh.current = false;
          putServer(saved);
          if (localRef.current) putLocal({ ...localRef.current, version: saved.version, updatedAt: saved.updatedAt });
          wrote = true;
        }
        if (!mark) break;
        marks.current.shift();
      }
      setSave(timer.current ? "saving" : "saved"); // typing went on while this was saved: the next save is on its way
      if (wrote) void qc.invalidateQueries({ queryKey: ["documents"] });
      return true;
    } catch (e) {
      if (e instanceof SaveError && e.status === 409) setSave("conflict");
      else { setSave("error"); setSaveMsg(e instanceof Error ? e.message : ""); }
      return false;
    }
  }, [docId, qc, putServer, putLocal]);
  /** Save everything now. Saves run one after another, so two of them never claim the same version. */
  const flush = useCallback((): Promise<boolean> => (saving.current = saving.current.then(saveAll, saveAll)), [saveAll]);

  const schedule = useCallback(() => {
    setSave("saving");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), AUTOSAVE_MS);
  }, [flush]);
  useEffect(() => () => { if (timer.current) { clearTimeout(timer.current); void flush(); } }, [flush]);

  /** Typing: saved after a short pause, and grouped into one version. */
  const edit = useCallback((next: Document) => { putLocal(next); schedule(); }, [putLocal, schedule]);
  /** One action (a slide added, moved or deleted, a layout chosen): saved at once, and one undo takes back only this. */
  const step = useCallback((next: Document) => {
    if (localRef.current) marks.current.push({ doc: localRef.current, coalesce: !fresh.current });
    marks.current.push({ doc: next, coalesce: false });
    fresh.current = true;
    putLocal(next);
    void flush();
  }, [putLocal, flush]);
  const patchSection = useCallback((id: string, patch: Partial<Section>, how: "type" | "step" = "type") => {
    const d = localRef.current;
    if (d) (how === "step" ? step : edit)({ ...d, sections: d.sections.map((s) => (s.id === id ? { ...s, ...patch } : s)) });
  }, [edit, step]);

  // -- AI jobs ----------------------------------------------------------------------------------------
  const runJob = useCallback(async (label: string, start: () => Promise<string>): Promise<JobOutcome> => {
    const outcome: JobOutcome = { status: "done", error: null, failedParts: 0, doc: null };
    if (!(await flush())) return { ...outcome, status: "error", error: t("editor.saveError") };
    setFailed(null);
    setBusy({ label, progress: 0.02, step: null, sectionId: null });
    try {
      const id = await start();
      jobId.current = id;
      let error: string | null = null;
      await streamJob(id, {
        onProgress: (p, m) => setBusy((b) => ({ label: m || label, progress: p, step: b?.step ?? null, sectionId: b?.sectionId ?? null })),
        onOp: (op) => {
          if (op.op === "section_status" && op.status === "generating") {
            const all = localRef.current?.sections ?? [];
            const i = all.findIndex((x) => x.id === op.sectionId);
            const sec = all[i];
            if (sec) {
              const now = t(all.length && localRef.current?.kind === "slides" ? "assistant.writingSlide" : "assistant.writingSection", { n: i + 1, total: all.length, title: sec.title || t("refine.untitled") });
              setBusy((b) => (b ? { ...b, step: now, sectionId: sec.id } : b));
            }
          }
          if (op.op === "replace_section" && op.section) {
            const sec = op.section as unknown as Section;
            const v = Number(op.version);
            if (serverRef.current) putServer(applySectionUpdate(serverRef.current, sec, v));
            if (localRef.current) putLocal(applySectionUpdate(localRef.current, sec, v));
            setResetKey((k) => k + 1);
          }
        },
        onDone: (result) => {
          const failedParts = (result as { failed?: unknown[] } | null)?.failed;
          outcome.failedParts = failedParts?.length ?? 0;
          if (failedParts?.length) setFailed(t("outline.failed", { count: failedParts.length }));
        },
        onError: (e, cancelled) => { if (cancelled) outcome.status = "cancelled"; else error = e; },
      });
      if (error) { setFailed(t("outline.genError", { error })); outcome.status = "error"; outcome.error = error; }
    } catch (e) {
      const error = e instanceof Error ? e.message : String(e);
      setFailed(t("outline.genError", { error }));
      outcome.status = "error"; outcome.error = error;
    } finally {
      jobId.current = null;
      setBusy(null);
      try { outcome.doc = await fetchDocument(docId); adopt(outcome.doc); } catch { /* keep what we have */ }
      void qc.invalidateQueries({ queryKey: ["versions", docId] });
    }
    return outcome;
  }, [flush, docId, adopt, qc, t, putServer, putLocal]);

  const startOutline = useCallback((request: string, from: string[]) =>
    runJob(t("outline.planning"), async () => unwrap(await (await api()).POST("/api/v1/documents/{doc_id}/outline", { params: { path: { doc_id: docId } }, body: { request, doc_ids: from.length ? from : null, collection_id: null } })).jobId),
  [runJob, docId, t]);
  const startWrite = (sectionIds?: string[]) =>
    runJob(t("outline.writing"), async () => unwrap(await (await api()).POST("/api/v1/documents/{doc_id}/generate", { params: { path: { doc_id: docId } }, body: { section_ids: sectionIds ?? null, doc_ids: sources.length ? sources : null, collection_id: null } })).jobId);
  const stop = async () => { if (jobId.current) await (await api()).POST("/api/v1/jobs/{job_id}/cancel", { params: { path: { job_id: jobId.current } } }); };

  /** Do something to the whole document. When it fails the document stays as it was, and the screen says so. */
  const attempt = async (what: "undo" | "redo" | "restore" | "theme" | "settings", act: () => Promise<void>): Promise<boolean> => {
    setTrouble(null);
    try { await act(); return true; } catch (e) {
      if (e instanceof SaveError && e.status === 409) setSave("conflict");
      else setTrouble({ text: `${t(`trouble.${what}`)} ${reason(e, t)}`, again: () => void attempt(what, act) });
      return false;
    }
  };

  // -- history ------------------------------------------------------------------------------------------
  const history = (kind: "undo" | "redo") => attempt(kind, async () => {
    if (!(await flush())) return;
    const res = unwrap(await (await api()).POST(kind === "undo" ? "/api/v1/documents/{doc_id}/undo" : "/api/v1/documents/{doc_id}/redo", { params: { path: { doc_id: docId } } })) as { changed: boolean; document: Document };
    if (res.changed) adopt(res.document);
    void qc.invalidateQueries({ queryKey: ["versions", docId] });
  });
  const restore = (version: number) => attempt("restore", async () => {
    if (!(await flush())) return;
    adopt(unwrap(await (await api()).POST("/api/v1/documents/{doc_id}/revert", { params: { path: { doc_id: docId } }, body: { version } })) as unknown as Document);
  });

  // -- refine and proofread: AI proposals that are reviewed, then accepted as one undoable version -------------
  const takeDocument = useCallback((d: Document) => { adopt(d); void qc.invalidateQueries({ queryKey: ["versions", docId] }); }, [adopt, qc, docId]);
  const refine = useRefine({ docId, flush, onDocument: takeDocument });
  const proof = useProofread({ docId, flush, onDocument: takeDocument });

  const setMeta = async (patch: Record<string, unknown>, take: (saved: Document) => Partial<Document>) => {
    if (!(await flush()) || !serverRef.current) return;
    const saved = await postOps(docId, [{ op: "set_meta", patch }], serverRef.current.version, false);
    putServer(saved);
    if (localRef.current) putLocal({ ...localRef.current, ...take(saved), version: saved.version });
  };
  const applySettings = (patch: Partial<DocSettings>) => attempt("settings", () => setMeta({ settings: patch }, (d) => ({ settings: d.settings })));
  const applyTheme = (themeId: string) => attempt("theme", async () => {
    await setMeta({ themeId }, (d) => ({ themeId: d.themeId }));
    void qc.invalidateQueries({ queryKey: ["versions", docId] });
  });

  /** The document with pasted rows as a table or chart at the end of a section, or what is wrong with them. */
  const withData = async (sectionId: string | null, kind: DataKind, text: string, chartType: ChartKind, dryRun: boolean): Promise<Document | string> => {
    if (!(await flush()) || !serverRef.current) return t("editor.saveError");
    const d = serverRef.current;
    const sec = d.sections.find((s) => s.id === sectionId) ?? d.sections[d.sections.length - 1];
    if (!sec) return "";
    try {
      return unwrap(await (await api()).POST("/api/v1/documents/{doc_id}/blocks/from-data", {
        params: { path: { doc_id: docId } },
        body: { section_id: sec.id, after_block_id: sec.blocks[sec.blocks.length - 1]?.id ?? null, kind, text, chart_type: chartType, caption: null, base_version: d.version, dry_run: dryRun },
      })) as unknown as Document;
    } catch (e) { return reason(e, t); }
  };
  /** How it would look. Nothing is saved. */
  const tryData = (sectionId: string | null, kind: DataKind, text: string, chartType: ChartKind) => withData(sectionId, kind, text, chartType, true);
  /** Resolves to a problem to show, or null when it is in. */
  const insertData = async (sectionId: string | null, kind: DataKind, text: string, chartType: ChartKind): Promise<string | null> => {
    const done = await withData(sectionId, kind, text, chartType, false);
    if (typeof done === "string") return done;
    adopt(done);
    return null;
  };

  return {
    server, local, localRef, resetKey, save, saveMsg, busy, failed, lost, clearFailed: () => setFailed(null),
    locked: busy !== null || save === "conflict" || refine.running || proof.running,
    adopt, reload, flush, edit, step, patchSection, startOutline, startWrite, stop, history, restore, refine, proof, applySettings, applyTheme, tryData, insertData,
    trouble, clearTrouble: () => setTrouble(null),
  };
}
export type DocumentSession = ReturnType<typeof useDocumentSession>;
