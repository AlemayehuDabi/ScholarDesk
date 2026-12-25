import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { api, unwrap } from "@/lib/api";
import { streamJob } from "@/lib/sse";
import { useKept } from "@/lib/kept";

const reasonOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** A paper being read again: in line, being read, or not read after all. */
export interface Reading { mid: string; docId: string; state: "waiting" | "reading" | "failed"; since: number; error: string }
interface Correction { mid: string; docId: string; key: string; text: string }
/** A correction that could not be saved, and why. It stays in its cell until it is saved or given up. */
export type Unsaved = Correction & { error: string };

/* The engine keeps a matrix as one table and writes all of it back each time: after a paper was read again it writes the
   table as it was when the reading began. So papers are read one after the other, corrections are saved one after the
   other, and what was corrected during a reading is saved once more after it. */
interface Desk { reads: Promise<unknown>; saves: Promise<unknown>; reading: string | null; during: Correction[] }
const desks = new WeakMap<QueryClient, Desk>();
const deskOf = (qc: QueryClient): Desk => {
  const d = desks.get(qc) ?? { reads: Promise.resolve(), saves: Promise.resolve(), reading: null, during: [] };
  desks.set(qc, d);
  return d;
};

const send = async (c: Correction) => unwrap(await (await api()).PUT("/api/v1/research/matrices/{mid}/cell", { params: { path: { mid: c.mid } }, body: { doc_id: c.docId, key: c.key, text: c.text } }));

/** The rows of one matrix: read a paper again, or correct an answer by hand. Both go on when the page is left. */
export function useMatrixRows(mid: string) {
  const qc = useQueryClient();
  const [all, setAll] = useKept<Reading[]>("matrix:readings", []);
  const [lost, setLost] = useKept<Unsaved[]>("matrix:unsaved", []);
  /** Keeps what was typed with the reason it could not be saved; `null` takes it away. */
  const keep = useCallback((c: Omit<Correction, "text">, not: { text: string; error: string } | null) => setLost((now) => {
    const rest = now.filter((x) => x.mid !== c.mid || x.docId !== c.docId || x.key !== c.key);
    return not ? [...rest, { ...c, ...not }] : rest.length === now.length ? now : rest;
  }), [setLost]);
  const readAgain = useCallback((docId: string) => {
    const desk = deskOf(qc);
    const put = (r: Partial<Reading> | null) => setAll((now) => [...now.filter((x) => x.mid !== mid || x.docId !== docId), ...(r ? [{ mid, docId, state: "waiting" as const, since: 0, error: "", ...r }] : [])]);
    put({});
    desk.reads = desk.reads.then(async () => {
      put({ state: "reading", since: Date.now() });
      desk.reading = mid;
      let error: string | null = null;
      try {
        await desk.saves;
        const { jobId } = unwrap(await (await api()).POST("/api/v1/research/matrices/{mid}/rows/{doc_id}/regenerate", { params: { path: { mid, doc_id: docId } } }));
        await streamJob(jobId, { onError: (e) => { error = e; } });
      } catch (e) { error = reasonOf(e); }
      desk.reading = null;
      for (const c of desk.during.splice(0)) await send(c).catch((e) => keep(c, { text: c.text, error: reasonOf(e) }));
      await qc.invalidateQueries({ queryKey: ["matrix", mid] });
      put(error === null ? null : { state: "failed", error });
    });
  }, [qc, mid, setAll, keep]);
  /** Resolves when the correction is saved and shown; fails with the reason when it is not. */
  const correct = useCallback((docId: string, key: string, text: string): Promise<void> => {
    const desk = deskOf(qc), c = { mid, docId, key, text };
    const saved = desk.saves.then(async () => {
      if (desk.reading === mid) desk.during.push(c);
      try { await send(c); } catch (e) { desk.during = desk.during.filter((x) => x !== c); keep(c, { text, error: reasonOf(e) }); throw e; }
      await qc.invalidateQueries({ queryKey: ["matrix", mid] });
      keep(c, null);
    });
    desk.saves = saved.catch(() => undefined);
    return saved;
  }, [qc, mid, keep]);
  /** A failed reading was read about. */
  const drop = useCallback((docId: string) => setAll((now) => now.filter((r) => r.mid !== mid || r.docId !== docId)), [mid, setAll]);
  const giveUp = useCallback((docId: string, key: string) => keep({ mid, docId, key }, null), [mid, keep]);
  return { readings: all.filter((r) => r.mid === mid), unsaved: lost.filter((c) => c.mid === mid), readAgain, drop, correct, giveUp };
}
