import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { api, unwrap } from "@/lib/api";
import type { Document } from "@/lib/document";
import { useJob } from "@/lib/jobs";
import { NO_CONTROLS, type ProofResult, type Proposal, type QuickActionInfo, type RefineRequest, type RefineSelection } from "./types";

export const useQuickActions = () =>
  useQuery({ queryKey: ["refine-actions"], staleTime: Infinity, queryFn: async () => unwrap(await (await api()).GET("/api/v1/refine/actions")) as unknown as QuickActionInfo[] });

/** "conflict" = the document changed after the proposal was made, so it must be made again. */
export type ApplyProblem = { kind: "conflict" } | { kind: "error"; message: string };

interface Deps { docId: string; flush: () => Promise<boolean>; onDocument: (d: Document) => void }

interface Answer { ok: boolean; status: number; data: unknown; detail: string }
/** One decision at a time: a second click while the first is being saved does nothing. A lost connection is an answer too. */
function useDecide() {
  const { t } = useTranslation("create");
  const sending = useRef(false);
  return useCallback(async <T,>(otherwise: T, act: (send: typeof post) => Promise<T>): Promise<T> => {
    if (sending.current) return otherwise;
    sending.current = true;
    const send: typeof post = async (...a) => { try { return await post(...a); } catch { return { ok: false, status: 0, data: null, detail: t("trouble.noAnswer") }; } };
    try { return await act(send); } finally { sending.current = false; }
  }, [t]);
}

async function post(path: string, docId: string, body: unknown): Promise<Answer> {
  const res = await (await api()).POST(path as "/api/v1/documents/{doc_id}/refine/apply", { params: { path: { doc_id: docId } }, body: body as never });
  const detail = (res.error as { detail?: unknown } | undefined)?.detail;
  return { ok: res.error === undefined, status: res.response.status, data: res.data, detail: typeof detail === "string" ? detail : "" };
}

/** Propose -> review -> accept for refine. A proposal changes nothing; accepting writes one undoable version. */
export function useRefine({ docId, flush, onDocument }: Deps) {
  const qc = useQueryClient();
  const job = useJob();
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [problem, setProblem] = useState<ApplyProblem | null>(null);

  const run = useCallback(async (selection: RefineSelection, req: RefineRequest) => {
    if (!(await flush())) return;
    setProposal(null); setProblem(null);
    const state = await job.run(async () => unwrap(await (await api()).POST("/api/v1/documents/{doc_id}/refine", {
      params: { path: { doc_id: docId } },
      body: { selection, instruction: req.instruction?.trim() || null, action: req.action ?? null, params: req.params ?? {}, controls: req.controls ?? NO_CONTROLS, branch: "main" },
    })).jobId);
    if (state.status === "done") setProposal(state.result as Proposal);
    else if (state.status === "error") setProblem({ kind: "error", message: state.error ?? "" });
  }, [docId, flush, job]);

  const [branch, setBranch] = useState<string | null>(null);
  /** Resolves true once the change is written (to the document or to the branch). */
  const decide = useDecide();
  const accept = useCallback((blockIds: string[], toBranch?: string): Promise<boolean> => decide(false, async (send) => {
    if (!proposal) return false;
    const changes = proposal.changes.filter((c) => blockIds.includes(c.blockId)).map((c) => ({ blockId: c.blockId, after: c.after }));
    if (changes.length === 0) { setProposal(null); return false; }
    if (toBranch) {
      const made = await (await api()).POST("/api/v1/documents/{doc_id}/branches", { params: { path: { doc_id: docId } }, body: { name: toBranch, from_version: proposal.baseVersion } });
      if (made.error !== undefined) { setProblem({ kind: "error", message: String((made.error as { detail?: unknown }).detail ?? "") }); return false; }
    }
    const r = await send("/api/v1/documents/{doc_id}/refine/apply", docId, { selection: proposal.selection, changes, base_version: toBranch ? null : proposal.baseVersion, branch: toBranch ?? "main" });
    if (r.ok) {
      setProposal(null);
      if (toBranch) { setBranch(toBranch); void qc.invalidateQueries({ queryKey: ["branches", docId] }); } else onDocument(r.data as Document);
      return true;
    }
    setProblem(r.status === 409 ? { kind: "conflict" } : { kind: "error", message: r.detail });
    return false;
  }), [proposal, docId, onDocument, qc, decide]);

  const discard = useCallback(() => { setProposal(null); setProblem(null); job.reset(); }, [job]);
  return { job: job.state, cancel: job.cancel, running: job.state.status === "running", proposal, problem, branch, clearBranch: () => setBranch(null), run, accept, discard };
}

/** Same shape for the proofread pass. */
export function useProofread({ docId, flush, onDocument }: Deps) {
  const job = useJob();
  const [result, setResult] = useState<ProofResult | null>(null);
  const [problem, setProblem] = useState<ApplyProblem | null>(null);
  const [skipped, setSkipped] = useState(0);

  const run = useCallback(async () => {
    if (!(await flush())) return;
    setResult(null); setProblem(null); setSkipped(0);
    const state = await job.run(async () => unwrap(await (await api()).POST("/api/v1/documents/{doc_id}/proofread", { params: { path: { doc_id: docId } }, body: { section_ids: null, branch: "main" } })).jobId);
    if (state.status === "done") setResult(state.result as ProofResult);
    else if (state.status === "error") setProblem({ kind: "error", message: state.error ?? "" });
  }, [docId, flush, job]);

  const decide = useDecide();
  const accept = useCallback((ids: string[]): Promise<void> => decide(undefined, async (send) => {
    if (!result) return;
    const accepted = result.suggestions.filter((s) => ids.includes(s.id)).map((s) => ({ blockId: s.blockId, index: s.index, original: s.original, suggestion: s.suggestion }));
    if (accepted.length === 0) return;
    const r = await send("/api/v1/documents/{doc_id}/proofread/apply", docId, { accept: accepted, base_version: result.baseVersion, branch: "main" });
    if (r.ok) {
      const data = r.data as { document: Document; skipped: unknown[] };
      setSkipped(data.skipped.length);
      // the rest was found in the text that is saved now, so the next fix starts from there
      setResult({ ...result, baseVersion: data.document.version, suggestions: result.suggestions.filter((s) => !ids.includes(s.id)) });
      onDocument(data.document);
    } else setProblem(r.status === 409 ? { kind: "conflict" } : { kind: "error", message: r.detail });
  }), [result, docId, onDocument, decide]);

  /** Leave this one as it is. */
  const skip = useCallback((id: string) => setResult((r) => r && { ...r, suggestions: r.suggestions.filter((s) => s.id !== id) }), []);
  const discard = useCallback(() => { setResult(null); setProblem(null); job.reset(); }, [job]);
  return { job: job.state, cancel: job.cancel, running: job.state.status === "running", result, problem, skipped, run, accept, skip, discard };
}
