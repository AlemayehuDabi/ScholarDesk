import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useCallback, useMemo, useSyncExternalStore } from "react";
import { api, unwrap } from "@/lib/api";
import { IDLE, type JobState } from "@/lib/jobs";
import { streamJob } from "@/lib/sse";

/* What pages remember while the app is open, by name: a view that was left is found again as it was, and
   a job goes on and ends without the page that started it. Nothing is stored. It belongs to the app's own data (its
   query client), so it goes when that goes. */
interface Memory { values: Map<string, unknown>; watchers: Set<() => void> }
const memories = new WeakMap<QueryClient, Memory>();
function memoryOf(qc: QueryClient): Memory {
  const m = memories.get(qc) ?? { values: new Map<string, unknown>(), watchers: new Set<() => void>() };
  memories.set(qc, m);
  return m;
}
interface Place<T> { get: () => T; set: (next: T | ((now: T) => T)) => void }

function usePlace<T>(name: string, first: T): [T, Place<T>] {
  const memory = memoryOf(useQueryClient());
  const place = useMemo<Place<T>>(() => {
    const get = () => (memory.values.has(name) ? (memory.values.get(name) as T) : first);
    return { get, set: (next) => { memory.values.set(name, typeof next === "function" ? (next as (now: T) => T)(get()) : next); memory.watchers.forEach((w) => w()); } };
  }, [memory, name]); // eslint-disable-line react-hooks/exhaustive-deps -- `first` only counts the first time
  const watch = useCallback((w: () => void) => { memory.watchers.add(w); return () => void memory.watchers.delete(w); }, [memory]);
  return [useSyncExternalStore(watch, place.get), place];
}

/** `useState` for what should still be there after a look at another paper, tab or page. */
export function useKept<T>(name: string, first: T): [T, Place<T>["set"]] {
  const [value, place] = usePlace(name, first);
  return [value, place.set];
}

export interface KeptJob<R, A> extends Omit<JobState, "result"> {
  result: R | null;
  /** The numbers in the last message that had any ("Paper 2 of 5" is [2, 5]): the messages themselves are in English. */
  at: number[];
  since: number;
  /** Stop was pressed, and the job has not ended yet. */
  stopping: boolean;
  /** What it was started for. */
  about: A | null;
  leave: () => void;
}
const NEW = { ...IDLE, result: null, at: [], since: 0, stopping: false, about: null, leave: () => undefined };
const cancel = async (id: string) => { unwrap(await (await api()).POST("/api/v1/jobs/{job_id}/cancel", { params: { path: { job_id: id } } })); };

/** A job by name, like `useJob`, that goes on while the person looks at something else. One at a time for each name. */
export function useKeptJob<R, A = null>(name: string) {
  const [job, place] = usePlace<KeptJob<R, A>>(`job:${name}`, NEW);
  /** `settle` loads again what the job has changed: it counts as over only when the page can show that. */
  const run = useCallback(async (start: () => Promise<string>, about: A | null = null, settle?: () => Promise<unknown>): Promise<KeptJob<R, A>> => {
    if (place.get().status === "running") return place.get();
    const left = new AbortController();
    const push = (patch: Partial<KeptJob<R, A>>) => { if (!left.signal.aborted) place.set((now) => ({ ...now, ...patch })); };
    let end: Partial<KeptJob<R, A>> = { status: "done" };
    place.set({ ...NEW, status: "running", since: Date.now(), about, leave: () => left.abort() });
    try {
      const jobId = await start();
      push({ jobId });
      if (place.get().stopping) await cancel(jobId); // stopped before it had begun
      await streamJob(jobId, {
        onProgress: (progress, message) => push({ progress, message, at: message.match(/\d+/g)?.map(Number) ?? place.get().at }),
        onToken: (text) => push({ text: place.get().text + text }),
        onDone: (result) => { end = { status: "done", progress: 1, result: result as R }; },
        onError: (error, cancelled) => { end = cancelled ? { status: "cancelled" } : { status: "error", error }; },
      }, left.signal);
    } catch (e) { end = { status: "error", error: e instanceof Error ? e.message : String(e) }; }
    await settle?.();
    push(end);
    return place.get();
  }, [place]);
  /** `now` does not wait for the job to notice: for work that leaves nothing behind. */
  const stop = useCallback(async (now = false) => {
    const { jobId, leave } = place.get();
    place.set((job) => ({ ...job, stopping: true }));
    if (now) { leave(); place.set((job) => ({ ...job, status: "cancelled" })); }
    // A stop the engine did not take is not left saying "Stopping…": the button comes back.
    if (jobId) await cancel(jobId).catch(() => { if (!now) place.set((job) => ({ ...job, stopping: false })); });
  }, [place]);
  /** Back to the beginning, once its result is kept somewhere better. */
  const forget = useCallback(() => place.set(NEW), [place]);
  return { job, run, stop, forget };
}
