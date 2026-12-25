import type { QueryClient } from "@tanstack/react-query";
import { create } from "zustand";
import { api, unwrap } from "@/lib/api";
import { streamJob } from "@/lib/sse";
import type { Chat, Cite } from "./hooks";

/** A message that was sent and the answer being written to it. */
export interface Turn {
  text: string;
  /** How many messages the chat had before this one: what is stored after them belongs to this turn. */
  after: number;
  since: number;
  /** `unsent`: the message never arrived, so its text goes back to the box. In every other state it is stored. */
  state: "sending" | "writing" | "stopping" | "stopped" | "failed" | "unsent" | "done";
  /** What is being done before the first word, as the engine puts it. */
  step: string;
  reply: string;
  citations: Cite[];
  /** Why it failed; `null` when the engine did not answer at all. */
  error: string | null;
  job: string | null;
}

/** The latest turn of each chat. It is kept outside the page: the answer goes on when another chat or page is opened,
 *  shows up only in its own chat, and is found again as it is when the person comes back. */
export const useTurns = create<Record<string, Turn>>()(() => ({}));
export const isBusy = (state: Turn["state"] | undefined): boolean => state === "sending" || state === "writing" || state === "stopping";

const now = (id: string): Turn | undefined => useTurns.getState()[id];
const put = (id: string, patch: Partial<Turn>) => { const turn = now(id); if (turn) useTurns.setState({ [id]: { ...turn, ...patch } }); };
export const forget = (id: string): void => useTurns.setState(({ [id]: _, ...rest }) => rest, true);

/** Why a request failed, in words for the person; `null` when nobody answered. */
export const reason = (e: unknown): string | null => (e instanceof TypeError ? null : e instanceof Error ? e.message : String(e));

/** Asks the engine to stop. Without an answer the writing simply goes on. */
const cancel = async (id: string, job: string) => {
  try { await (await api()).POST("/api/v1/jobs/{job_id}/cancel", { params: { path: { job_id: job } } }); } catch { if (now(id)?.state === "stopping") put(id, { state: "writing" }); }
};

/** Sends a message to a chat and follows the answer to its end. */
export async function send(qc: QueryClient, id: string, text: string): Promise<void> {
  if (isBusy(now(id)?.state)) return;
  const stored = () => qc.getQueryData<Chat | null>(["chat", id])?.messages ?? [];
  const after = stored().length;
  useTurns.setState({ [id]: { text, after, since: Date.now(), state: "sending", step: "", reply: "", citations: [], error: "", job: null } });
  try {
    const { jobId } = unwrap(await (await api()).POST("/api/v1/chats/{chat_id}/messages", { params: { path: { chat_id: id } }, body: { text } }));
    const early = now(id)?.state === "stopping"; // Stop was pressed before there was a job to stop
    put(id, { job: jobId, state: early ? "stopping" : "writing" });
    if (early) void cancel(id, jobId);
    void qc.invalidateQueries({ queryKey: ["chats"] }); // the first message gives a chat its name
    await streamJob(jobId, {
      onProgress: (_, step) => put(id, { step }),
      onToken: (piece) => put(id, { reply: (now(id)?.reply ?? "") + piece }),
      onDone: (result) => { const r = (result ?? {}) as { content?: string; citations?: Cite[] }; put(id, { state: "done", reply: r.content ?? now(id)?.reply ?? "", citations: r.citations ?? [] }); },
      onError: (error, cancelled) => put(id, cancelled ? { state: "stopped" } : { state: "failed", error }),
    });
    if (isBusy(now(id)?.state)) put(id, { state: "failed", error: null }); // it broke off without an end
  } catch (e) {
    const arrived = !!now(id)?.job;
    put(id, { state: arrived ? "failed" : "unsent", error: reason(e) });
    if (!arrived) return;
  }
  // From here the stored messages show the turn. Until they can be read, what arrived stays.
  await qc.refetchQueries({ queryKey: ["chat", id], type: "all" });
  if (now(id)?.state !== "stopped" && stored().slice(after).some((m) => m.role === "assistant")) forget(id);
}

export async function stop(id: string): Promise<void> {
  const turn = now(id);
  if (!turn || !isBusy(turn.state)) return;
  put(id, { state: "stopping" });
  if (turn.job) await cancel(id, turn.job);
}
