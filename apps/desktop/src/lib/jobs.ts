import { useCallback, useRef, useState } from "react";
import { api } from "./api";
import { streamJob } from "./sse";

export interface JobState {
  status: "idle" | "running" | "done" | "error" | "cancelled";
  progress: number;
  message: string;
  text: string; // streamed tokens so far
  error: string | null;
  result: unknown;
  jobId: string | null;
}

export const IDLE: JobState = { status: "idle", progress: 0, message: "", text: "", error: null, result: null, jobId: null };

/** Start a backend job and follow its SSE stream. `starter` returns the job id. */
export function useJob(): {
  state: JobState;
  run: (starter: () => Promise<string>) => Promise<JobState>;
  cancel: () => Promise<void>;
  reset: () => void;
} {
  const [state, setState] = useState<JobState>(IDLE);
  const ref = useRef<{ id: string | null; abort: AbortController | null }>({ id: null, abort: null });

  const run = useCallback(async (starter: () => Promise<string>): Promise<JobState> => {
    let current: JobState = { ...IDLE, status: "running" };
    const push = (patch: Partial<JobState>) => {
      current = { ...current, ...patch };
      setState(current);
    };
    setState(current);
    try {
      const id = await starter();
      ref.current = { id, abort: new AbortController() };
      push({ jobId: id });
      await streamJob(
        id,
        {
          onProgress: (progress, message) => push({ progress, message }),
          onToken: (t) => push({ text: current.text + t }),
          onDone: (result) => push({ status: "done", progress: 1, result }),
          onError: (error, cancelled) => push({ status: cancelled ? "cancelled" : "error", error: cancelled ? null : error }),
        },
        ref.current.abort?.signal,
      );
      if (current.status === "running") push({ status: "done" });
    } catch (e) {
      if (current.status === "running") push({ status: "error", error: e instanceof Error ? e.message : String(e) });
    }
    return current;
  }, []);

  const cancel = useCallback(async () => {
    const id = ref.current.id;
    if (!id) return;
    await (await api()).POST("/api/v1/jobs/{job_id}/cancel", { params: { path: { job_id: id } } });
  }, []);

  const reset = useCallback(() => setState(IDLE), []);
  return { state, run, cancel, reset };
}
