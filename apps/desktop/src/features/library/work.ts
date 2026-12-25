import { create } from "zustand";
import { api, unwrap } from "@/lib/api";
import { streamJob } from "@/lib/sse";
import { uploadFile } from "@/lib/upload";
import type { Collection } from "./hooks";

/* What the library does in the background, and where the person was in it. It lives outside the page, so opening a
   document and coming back finds the same collection, search and place, and the files that are still on their way. */

/** A file that was dropped or chosen. A folder can be dropped too; it is told apart to say what to do instead. */
export interface Incoming { file: File; folder?: boolean }
type Into = Pick<Collection, "id" | "name"> | null;
/** A file that was not stored, and why: a kind that cannot be read, a folder, one that is there already, or trouble. */
export interface LeftOut { name: string; why: "kind" | "folder" | "there" | "trouble"; docId?: string; into?: Into; reason?: string; file?: File }
/** How far a job is, and what it says about it. */
export interface Step { value: number; message: string }
interface Download extends Step { state: "idle" | "running" | "failed" | "done"; jobId: string | null; error: string | null }

interface Work {
  collection: string | null;
  query: string;
  adding: { name: string; n: number; of: number } | null;
  leftOut: LeftOut[];
  /** The documents a job started here is reading. */
  reading: Record<string, Step>;
  /** The documents whose job was stopped before it was through. */
  stopped: Record<string, true>;
  model: Download;
}
const IDLE: Download = { state: "idle", value: 0, message: "", jobId: null, error: null };
export const useWork = create<Work>()(() => ({ collection: null, query: "", adding: null, leftOut: [], reading: {}, stopped: {}, model: IDLE }));
const { getState: now, setState: set } = useWork;
/** How far the list was scrolled. */
export const place = { top: 0 };

type Refresh = () => Promise<unknown>;
const without = <V>(of: Record<string, V>, id: string) => Object.fromEntries(Object.entries(of).filter(([k]) => k !== id)) as Record<string, V>;

/* The jobs that read documents (document -> job), kept for this window: after a reload they are followed again instead
   of being called stopped, and a second reading is not started beside them. */
const KEPT = "scholardesk-reading";
const jobs = (): Record<string, string> => JSON.parse(sessionStorage.getItem(KEPT) ?? "{}") as Record<string, string>;
const keep = (of: Record<string, string>) => sessionStorage.setItem(KEPT, JSON.stringify(of));
const cancel = async (jobId: string) => { await (await api()).POST("/api/v1/jobs/{job_id}/cancel", { params: { path: { job_id: jobId } } }); };
/** A document that was deleted while it was being read: the rest of its pages need not be read any more. */
export function letGo(docId: string): void { const job = jobs()[docId]; if (job) void cancel(job).catch(() => undefined); }

/** Follows a document's job until it is through. The bar never goes back: a scanned page reports nought while it is read. */
async function follow(docId: string, jobId: string, refresh: Refresh): Promise<void> {
  keep({ ...jobs(), [docId]: jobId });
  set((s) => ({ reading: { ...s.reading, [docId]: { value: 0, message: "" } }, stopped: without(s.stopped, docId) }));
  let over = false;
  try {
    await streamJob(jobId, {
      onProgress: (value, message) => set((s) => ({ reading: { ...s.reading, [docId]: { value: Math.max(value, s.reading[docId]?.value ?? 0), message } } })),
      onDone: () => { over = true; },
      onError: (_, cancelled) => { over = true; if (cancelled) set((s) => ({ stopped: { ...s.stopped, [docId]: true } })); },
    });
  // The list still says how it went. Only a job the backend does not know is forgotten here: a stream that broke off
  // (the window is being loaded anew) may belong to a job that still runs.
  } catch (e) { over ||= /^job stream failed/.test((e as Error).message); }
  if (over) keep(without(jobs(), docId));
  await refresh();
  set((s) => ({ reading: without(s.reading, docId) }));
}

/** Follows again what was being read when the window was loaded anew. */
export function resume(refresh: Refresh): void {
  for (const [docId, jobId] of Object.entries(jobs())) if (!now().reading[docId]) void follow(docId, jobId, refresh);
}

/** What the backend said, in the person's language. Nothing when the request itself failed, or the backend broke. */
const said = (e: unknown) => (e instanceof TypeError || /^Upload failed \(/.test((e as Error).message) ? undefined : (e as Error).message);

const queue: { file: File; into: Into }[] = [];
let storing = false;

/** A collection that is gone takes no more files: what still waits for it goes into the library only. */
export function forget(collectionId: string): void {
  for (const x of queue) if (x.into?.id === collectionId) x.into = null;
  set((s) => ({ leftOut: s.leftOut.map((x) => (x.into?.id === collectionId ? { ...x, into: null } : x)) }));
}

/** Stores files one after another, straight into the open collection, and has each read. `kinds` are the endings that
 *  can be read, so a large film is refused at once and not copied first. A second try (`again`) keeps what is said
 *  about the other files. */
export async function addFiles(files: readonly Incoming[], into: Into, kinds: readonly string[] | undefined, refresh: Refresh, again = false): Promise<void> {
  const out: LeftOut[] = [];
  let more = 0;
  for (const { file, folder } of files) {
    if (folder) out.push({ name: file.name, why: "folder" });
    else if (kinds && !kinds.includes(/\.[^.]+$/.exec(file.name)?.[0].toLowerCase() ?? "")) out.push({ name: file.name, why: "kind" });
    else { queue.push({ file, into }); more += 1; }
  }
  set((s) => ({ leftOut: storing || again ? [...s.leftOut, ...out] : out, adding: s.adding && { ...s.adding, of: s.adding.of + more } }));
  if (storing) return;
  storing = true;
  const leave = (x: LeftOut) => set((s) => ({ leftOut: [...s.leftOut, x] }));
  for (let n = 1, next = queue.shift(); next; n++, next = queue.shift()) {
    const { file, into: where } = next, { name } = file;
    set((s) => ({ adding: { name, n, of: s.adding?.of ?? more } }));
    try {
      const { docId, jobId, duplicate } = await uploadFile(file, where?.id);
      if (duplicate) leave({ name, why: "there", docId, into: where });
      if (jobId) void follow(docId, jobId, refresh);
      await refresh();
    } catch (e) { leave({ name, why: "trouble", file, into: where, reason: said(e) }); }
  }
  storing = false;
  set({ adding: null });
}

/** Reads a stored document once more, after it failed or was stopped. */
export async function readAgain(docId: string, refresh: Refresh): Promise<void> {
  set((s) => ({ reading: { ...s.reading, [docId]: { value: 0, message: "" } } }));
  try {
    const { jobId } = unwrap(await (await api()).POST("/api/v1/library/{doc_id}/reingest", { params: { path: { doc_id: docId } } })) as { jobId: string };
    void follow(docId, jobId, refresh);
  } catch (e) { set((s) => ({ reading: without(s.reading, docId) })); throw e; }
}

const modelStep = (patch: Partial<Download>) => set((s) => ({ model: { ...s.model, ...patch } }));
let halted = false;

/** Fetches the search model (the only thing here that needs the internet); it carries on where it was stopped. */
export async function downloadModel(refresh: Refresh): Promise<void> {
  if (now().model.state === "running") return;
  halted = false;
  set({ model: { ...IDLE, state: "running" } });
  try {
    const { jobId } = unwrap(await (await api()).POST("/api/v1/models/embedding/download"));
    modelStep({ jobId });
    let error: string | null = null;
    await streamJob(jobId, { onProgress: (value, message) => modelStep({ value, message }), onError: (e, cancelled) => { error = e; halted ||= cancelled; } });
    if (error === null) await refresh();
    set({ model: halted ? IDLE : { ...IDLE, state: error === null ? "done" : "failed", error } });
  } catch (e) { set({ model: { ...IDLE, state: "failed", error: (e as Error).message } }); }
}
export async function stopModel(): Promise<void> {
  const id = now().model.jobId;
  if (!id) return;
  halted = true;
  await cancel(id);
}
