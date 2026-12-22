import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useState } from "react";
import { api, unwrap } from "@/lib/api";
import type { Document } from "@/lib/document";
import { useJob } from "@/lib/jobs";
import { NO_CONTROLS, type ProofResult, type Proposal, type QuickActionInfo, type RefineRequest, type RefineSelection } from "./types";

export const useQuickActions = () =>
  useQuery({ queryKey: ["refine-actions"], staleTime: Infinity, queryFn: async () => unwrap(await (await api()).GET("/api/v1/refine/actions")) as unknown as QuickActionInfo[] });

/** "conflict" = the document changed after the proposal was made, so it must be made again. */
export type ApplyProblem = { kind: "conflict" } | { kind: "error"; message: string };

interface Deps { docId: string; flush: () => Promise<boolean>; onDocument: (d: Document) => void }

async function post(path: string, docId: string, body: unknown): Promise<{ ok: boolean; status: number; data: unknown; detail: string }> {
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
  const accept = useCallback(async (blockIds: string[], toBranch?: string): Promise<boolean> => {
    if (!proposal) return false;
    const changes = proposal.changes.filter((c) => blockIds.includes(c.blockId)).map((c) => ({ blockId: c.blockId, after: c.after }));
    if (changes.length === 0) { setProposal(null); return false; }
    if (toBranch) {
      const made = await (await api()).POST("/api/v1/documents/{doc_id}/branches", { params: { path: { doc_id: docId } }, body: { name: toBranch, from_version: proposal.baseVersion } });
      if (made.error !== undefined) { setProblem({ kind: "error", message: String((made.error as { detail?: unknown }).detail ?? "") }); return false; }
    }
    const r = await post("/api/v1/documents/{doc_id}/refine/apply", docId, { selection: proposal.selection, changes, base_version: toBranch ? null : proposal.baseVersion, branch: toBranch ?? "main" });
    if (r.ok) {
      setProposal(null);
      if (toBranch) { setBranch(toBranch); void qc.invalidateQueries({ queryKey: ["branches", docId] }); } else onDocument(r.data as Document);
      return true;
    }
    setProblem(r.status === 409 ? { kind: "conflict" } : { kind: "error", message: r.detail });
    return false;
  }, [proposal, docId, onDocument, qc]);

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

  const accept = useCallback(async (ids: string[]) => {
    if (!result) return;
    const accepted = result.suggestions.filter((s) => ids.includes(s.id)).map((s) => ({ blockId: s.blockId, index: s.index, original: s.original, suggestion: s.suggestion }));
    if (accepted.length === 0) return;
    const r = await post("/api/v1/documents/{doc_id}/proofread/apply", docId, { accept: accepted, base_version: result.baseVersion, branch: "main" });
    if (r.ok) {
      const data = r.data as { document: Document; skipped: unknown[] };
      setSkipped(data.skipped.length);
      setResult({ ...result, suggestions: result.suggestions.filter((s) => !ids.includes(s.id)) });
      onDocument(data.document);
    } else setProblem(r.status === 409 ? { kind: "conflict" } : { kind: "error", message: r.detail });
  }, [result, docId, onDocument]);

  const discard = useCallback(() => { setResult(null); setProblem(null); job.reset(); }, [job]);
  return { job: job.state, cancel: job.cancel, running: job.state.status === "running", result, problem, skipped, run, accept, discard };
}
