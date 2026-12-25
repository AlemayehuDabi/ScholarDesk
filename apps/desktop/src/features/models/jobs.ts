import { create } from "zustand";
import { api, unwrap } from "@/lib/api";
import { streamJob } from "@/lib/sse";
import { startImport, startJob } from "./hooks";

/* The one model job there is at a time: get a model and start it, start one, or copy a file in. It lives outside the
   page, so it is still shown when the person comes back from somewhere else, and cannot be started twice. */

export type Kind = "download" | "activate" | "import";
export interface ModelJob { kind: Kind; id: string; progress: number; message: string; jobId: string | null; stopping: boolean }
/** What went wrong with one model; `error` is null when the person stopped it. */
export interface Trouble { kind: Kind | "delete"; id: string; error: string | null }

export const useModelJobs = create<{ job: ModelJob | null; trouble: Trouble | null }>(() => ({ job: null, trouble: null }));
export const resetModelJobs = () => useModelJobs.setState({ job: null, trouble: null });

type Refresh = () => unknown;
const running = () => useModelJobs.getState().job;
const patch = (p: Partial<ModelJob>) => useModelJobs.setState((s) => ({ job: s.job && { ...s.job, ...p } }));
const done = () => useModelJobs.setState({ job: null });
const cancel = async (jobId: string) => { await (await api()).POST("/api/v1/jobs/{job_id}/cancel", { params: { path: { job_id: jobId } } }); };
const said = (e: unknown) => (e instanceof Error ? e.message : String(e));

export async function stopModelJob() {
  const job = running();
  if (!job) return;
  patch({ stopping: true });
  if (job.jobId) await cancel(job.jobId).catch(() => patch({ stopping: false }));
}

/** Follows one backend job to its end. Its result, or null when it failed or was stopped (then `trouble` says which). */
async function follow(kind: Kind, id: string, start: () => Promise<string>): Promise<{ result: unknown } | null> {
  useModelJobs.setState({ job: { kind, id, progress: 0, message: "", jobId: null, stopping: false }, trouble: null });
  let error: string | null = null, stopped = false, result: unknown = null;
  try {
    const jobId = await start();
    patch({ jobId });
    if (running()?.stopping) await cancel(jobId); // Stop was pressed before the job had a number
    await streamJob(jobId, {
      onProgress: (progress, message) => patch({ progress, message }),
      onDone: (r) => { result = r; },
      onError: (e, cancelled) => { error = e; stopped = cancelled; },
    });
  } catch (e) { error = said(e); }
  // a download stopped between two pieces comes back as an error
  if (error !== null && running()?.stopping) stopped = true;
  if (error === null && !stopped) return { result };
  useModelJobs.setState({ trouble: { kind, id, error: stopped ? null : error } });
  return null;
}

export async function startModel(id: string, refresh: Refresh) {
  await follow("activate", id, () => startJob("/api/v1/models/activate", id));
  await refresh();
  done();
}

/** Downloads a model, then starts it. */
export async function getModel(id: string, refresh: Refresh) {
  // Stop pressed while the file was being checked: it is kept, but not started
  if ((await follow("download", id, () => startJob("/api/v1/models/download", id))) && !running()?.stopping) return startModel(id, refresh);
  await refresh();
  done();
}

export async function importModel(path: string, name: string, refresh: Refresh): Promise<boolean> {
  const copied = await follow("import", "import", () => startImport(path, name || undefined));
  await refresh();
  done();
  return !!copied;
}

export async function removeModel(id: string, refresh: Refresh) {
  useModelJobs.setState({ trouble: null });
  try { unwrap(await (await api()).DELETE("/api/v1/models/{model_id}", { params: { path: { model_id: id } } })); }
  catch (e) { useModelJobs.setState({ trouble: { kind: "delete", id, error: said(e) } }); }
  await refresh();
}
