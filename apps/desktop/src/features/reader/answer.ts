import type { TFunction } from "i18next";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { streamJob } from "@/lib/sse";

export interface Answer { status: "idle" | "running" | "done" | "stopped" | "failed"; text: string; progress: number; message: string; error: string; result: Record<string, unknown> | null; /** When it was asked for. */ since: number }
const IDLE: Answer = { status: "idle", text: "", progress: 0, message: "", error: "", result: null, since: 0 };

/** Why it failed, when somebody wrote that down: not the browser's words for a lost connection, nor a bare status number. */
const reason = (e: unknown) => (e instanceof Error && !(e instanceof TypeError) && !/^(Request|job stream) failed/.test(e.message) ? e.message : "");

const cancel = (id: string) => void api().then((a) => a.POST("/api/v1/jobs/{job_id}/cancel", { params: { path: { job_id: id } } })).catch(() => {});

/** Something the AI writes here. One at a time: a new one ends the one before, Stop answers at once, and leaving the
 *  page stops it (the computer has better things to do than finish a text nobody will see). */
export function useAnswer({ keep = false }: { /** It is stored when it is done, so it goes on without the page. */ keep?: boolean } = {}) {
  const [state, setState] = useState(IDLE);
  const live = useRef<{ id: string | null; off: AbortController } | null>(null);
  const drop = useCallback(() => {
    const was = live.current;
    live.current = null;
    was?.off.abort();
    if (was?.id) cancel(was.id);
  }, []);
  const run = useCallback(async (start: () => Promise<string>): Promise<Answer> => {
    drop();
    const me: { id: string | null; off: AbortController } = { id: null, off: new AbortController() };
    live.current = me;
    let s: Answer = { ...IDLE, status: "running", since: Date.now() };
    const put = (p: Partial<Answer>) => { s = { ...s, ...p }; if (live.current === me) setState(s); };
    put({});
    try {
      me.id = await start();
      if (live.current !== me) { cancel(me.id); return s; } // stopped before it had begun
      await streamJob(me.id, {
        onProgress: (progress, message) => put({ progress, message }),
        onToken: (x) => put({ text: s.text + x }),
        onDone: (result) => put({ status: "done", progress: 1, result: result as Answer["result"] }),
        onError: (error, stopped) => put(stopped ? { status: "stopped" } : { status: "failed", error }),
      }, me.off.signal);
      if (s.status === "running") put({ status: "failed" }); // the connection ended before the answer did
    } catch (e) {
      if (s.status === "running") put({ status: "failed", error: reason(e) });
    }
    if (live.current === me) live.current = null;
    return s;
  }, [drop]);
  const stop = useCallback(() => { drop(); setState((s) => ({ ...s, status: "stopped" })); }, [drop]);
  /** Ends it without a word, because something else is shown now. */
  const end = useCallback(() => { drop(); setState(IDLE); }, [drop]);
  useEffect(() => () => { if (!keep) drop(); else live.current = null; }, [drop, keep]);
  return { ...state, run, stop, end };
}
export type Asked = ReturnType<typeof useAnswer>;

/** What the job does now, in the reader's words. The backend says it in English, for its log. */
export function doing(a: Answer, t: TFunction<"reader">): string {
  const part = /(\d+) of (\d+)/.exec(a.message);
  if (a.text) return t("doing.writing");
  if (part) return t("doing.part", { n: part[1], total: part[2] });
  return t(a.message === "Combining" ? "doing.combining" : "doing.reading");
}
