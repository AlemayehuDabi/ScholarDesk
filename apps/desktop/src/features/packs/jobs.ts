import { create } from "zustand";
import { api, unwrap } from "@/lib/api";
import { streamJob } from "@/lib/sse";

/* Downloads and imports of packs. They live outside the page, so they are still shown when the person comes back from
   somewhere else, and one cannot be started twice. Keyed by pack id, and "import" for a file being copied in. */

export interface PackJob { progress: number; message: string }
export const usePackJobs = create<{ jobs: Record<string, PackJob>; errors: Record<string, string> }>(() => ({ jobs: {}, errors: {} }));
export const resetPackJobs = () => usePackJobs.setState({ jobs: {}, errors: {} });

type Refresh = () => unknown;
const without = <T,>(map: Record<string, T>, key: string) => Object.fromEntries(Object.entries(map).filter(([k]) => k !== key));
const put = (key: string, job: PackJob) => usePackJobs.setState((s) => ({ jobs: { ...s.jobs, [key]: job } }));
export const forget = (key: string) => usePackJobs.setState((s) => ({ errors: without(s.errors, key) }));
const fail = (key: string, e: unknown) => usePackJobs.setState((s) => ({ errors: { ...s.errors, [key]: e instanceof Error ? e.message : String(e) } }));

/** Follows one backend job to its end. True when it worked; otherwise `errors[key]` says why. */
async function follow(key: string, start: () => Promise<string>, refresh: Refresh): Promise<boolean> {
  if (usePackJobs.getState().jobs[key]) return false;
  forget(key);
  put(key, { progress: 0, message: "" });
  let ok = true;
  try {
    await streamJob(await start(), {
      onProgress: (progress, message) => put(key, { progress, message }),
      onError: (e, cancelled) => { ok = false; if (!cancelled) fail(key, e); },
    });
  } catch (e) { ok = false; fail(key, e); }
  await refresh();
  usePackJobs.setState((s) => ({ jobs: without(s.jobs, key) }));
  return ok;
}

export const getPack = (id: string, refresh: Refresh) =>
  follow(id, async () => unwrap(await (await api()).POST("/api/v1/packs/download", { body: { id } })).jobId, refresh);

export const importPack = (path: string, refresh: Refresh) =>
  follow("import", async () => unwrap(await (await api()).POST("/api/v1/packs/import", { body: { path } })).jobId, refresh);

export async function removePack(id: string, refresh: Refresh): Promise<boolean> {
  forget(id);
  let ok = true;
  try { unwrap(await (await api()).DELETE("/api/v1/packs/{pack_id}", { params: { path: { pack_id: id } } })); }
  catch (e) { ok = false; fail(id, e); }
  await refresh();
  return ok;
}
