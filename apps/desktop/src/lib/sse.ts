import { getBackendInfo } from "./backend";

export interface SseEvent {
  id?: string;
  event: string;
  data: unknown;
}

/** Incremental text/event-stream parser (pure, so it is easy to test). */
export function createSseParser(onEvent: (e: SseEvent) => void): { feed: (chunk: string) => void } {
  let buffer = "";
  return {
    feed(chunk: string) {
      buffer += chunk.replace(/\r\n/g, "\n");
      let idx: number;
      while ((idx = buffer.indexOf("\n\n")) !== -1) {
        const block = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 2);
        let event = "message";
        let id: string | undefined;
        const dataLines: string[] = [];
        for (const line of block.split("\n")) {
          if (line.startsWith("event:")) event = line.slice(6).trim();
          else if (line.startsWith("id:")) id = line.slice(3).trim();
          else if (line.startsWith("data:")) dataLines.push(line.slice(5).replace(/^ /, ""));
        }
        if (dataLines.length === 0) continue;
        const raw = dataLines.join("\n");
        let data: unknown = raw;
        try {
          data = JSON.parse(raw);
        } catch {
          /* keep raw text */
        }
        onEvent({ id, event, data });
      }
    },
  };
}

export interface JobHandlers {
  onProgress?: (progress: number, message: string) => void;
  onToken?: (text: string) => void;
  onOp?: (op: Record<string, unknown>) => void;
  onDone?: (result: unknown) => void;
  onError?: (error: string, cancelled: boolean) => void;
}

/** Subscribe to a job's SSE stream with fetch (EventSource cannot send the auth header). */
export async function streamJob(
  jobId: string,
  handlers: JobHandlers,
  signal?: AbortSignal,
): Promise<void> {
  const { baseUrl, token } = await getBackendInfo();
  const res = await fetch(`${baseUrl}/api/v1/jobs/${jobId}/events`, {
    headers: { Authorization: `Bearer ${token}` },
    signal,
  });
  if (!res.ok || !res.body) throw new Error(`job stream failed: ${res.status}`);
  const parser = createSseParser((e) => {
    const d = (e.data ?? {}) as Record<string, unknown>;
    if (e.event === "progress") handlers.onProgress?.(Number(d.progress ?? 0), String(d.message ?? ""));
    else if (e.event === "token") handlers.onToken?.(String(d.text ?? ""));
    else if (e.event === "op") handlers.onOp?.(d);
    else if (e.event === "done") handlers.onDone?.(d.result);
    else if (e.event === "error") handlers.onError?.(String(d.error ?? "error"), Boolean(d.cancelled));
  });
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parser.feed(decoder.decode(value, { stream: true }));
  }
}
