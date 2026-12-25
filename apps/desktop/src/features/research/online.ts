import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useMemo, useSyncExternalStore } from "react";
import { useDocs } from "@/features/library/hooks";
import { api, unwrap } from "@/lib/api";
import { useKeptRefs, useQueue } from "./hooks";
import { useKept } from "@/lib/kept";
import type { LibraryPaper, OnlineStatus, Paper, QueueItem, SearchResult } from "./types";

const watch = (cb: () => void) => { window.addEventListener("online", cb); window.addEventListener("offline", cb); return () => { window.removeEventListener("online", cb); window.removeEventListener("offline", cb); }; };
/** Whether the computer has a connection, as far as it knows. It can be wrong, so this never blocks anything. */
export const useConnected = () => useSyncExternalStore(watch, () => navigator.onLine);

/** "OpenAlex, Crossref and arXiv", as the language says it. */
export const listed = (names: string[], lang: string) => new Intl.ListFormat(lang, { type: "conjunction" }).format(names);
/** The same for databases, by their keys. */
export const databaseNames = (keys: string[], online: OnlineStatus, lang: string) => listed(keys.map((k) => online.providers.find((p) => p.key === k)?.label ?? k), lang);

/** A DOI as people paste it: bare, after "doi:" or as a web address. Null for any other words. */
export const doiOf = (text: string): string | null => /^(?:(?:https?:\/\/)?(?:dx\.|www\.)?doi\.org\/|doi:?\s*)?(10\.\d{4,9}\/\S+)$/i.exec(text.trim())?.[1] ?? null;

interface Work { title?: string | null; doi?: string | null }
const doiMark = (doi: string | null | undefined) => (doi ? (doiOf(doi) ?? doi).toLowerCase() : "");
/** What a paper is known by, as the library sees it: its DOI, and its title without signs. */
const marksOf = ({ title, doi }: Work): string[] => [doiMark(doi), title?.toLowerCase().replace(/[^\p{L}\p{N}_]+/gu, " ").trim()].filter((x): x is string => !!x);
/** Finds the one that is the same paper: it has the same DOI, or the same title. Two DOIs that differ are two papers, also
 *  under one title: many are just called "Editorial". */
function finder<T>(things: readonly T[], work: (x: T) => Work): (w: Work) => T | undefined {
  const by = new Map<string, T>();
  for (const x of things) for (const m of marksOf(work(x))) if (!by.has(m)) by.set(m, x);
  return (w) => marksOf(w).map((m) => by.get(m)).find((x) => x !== undefined && !(w.doi && work(x).doi && doiMark(w.doi) !== doiMark(work(x).doi)));
}

/** What is already known here about a paper that was found online. */
export interface Known { /** The library's own copy. */ doc?: LibraryPaper; /** Its download is in the fetch queue. */ waiting: boolean; /** It was kept as a reference. */ kept: boolean }
export function useKnown(): (p: Paper) => Known {
  const docs = useDocs(null).data as LibraryPaper[] | undefined, queue = useQueue(true).data, refs = useKeptRefs().data;
  return useMemo(() => {
    const doc = finder(docs ?? [], (d) => ({ title: d.csl?.title ?? d.title, doi: d.csl?.DOI }));
    const waits = finder((queue ?? []).filter((i) => i.kind === "download" && (i.status === "pending" || i.status === "running")), (i) => (i.payload.paper ?? {}) as Work);
    const ref = finder(refs ?? [], (r) => ({ title: r.csl.title, doi: r.csl.DOI }));
    return (p) => ({ doc: doc(p), waiting: !!waits(p), kept: !!ref(p) });
  }, [docs, queue, refs]);
}

/** Putting things in the fetch queue and taking them out. Both throw when they did not work. */
export function useQueueActions() {
  const qc = useQueryClient();
  return useMemo(() => {
    const refresh = async () => { await Promise.all([qc.invalidateQueries({ queryKey: ["online-queue"] }), qc.invalidateQueries({ queryKey: ["online-status"] })]); };
    const add = async (kind: QueueItem["kind"], payload: Record<string, unknown>) => { unwrap(await (await api()).POST("/api/v1/online/queue", { body: { kind, payload } })); await refresh(); };
    const remove = async (id: string) => { unwrap(await (await api()).DELETE("/api/v1/online/queue/{item_id}", { params: { path: { item_id: id } } })); await refresh(); };
    return { add, remove, refresh };
  }, [qc]);
}
/** Whether a search for exactly these words is already waiting. */
export const useWaits = (online: boolean) => { const items = useQueue(online).data; return (words: string) => !!items?.some((i) => i.kind === "search" && i.status === "pending" && i.payload.query === words); };

export interface Search {
  words: string; since: number;
  /** `missing`: no paper has this DOI. `away`: not one database could be reached. */
  status: "running" | "done" | "missing" | "away" | "failed";
  papers: Paper[]; error: string;
  /** The databases that gave no answer. */
  silent: string[];
  /** What was here before it, for Stop. */
  before: Search | null;
}

/** The last search and what it found. It is still there after a look at the queue; a newer search takes its place. */
export function usePaperSearch() {
  const [search, set] = useKept<Search | null>("search", null);
  const run = useCallback(async (text: string, databases: string[]) => {
    const words = text.trim(), doi = doiOf(words), since = Date.now();
    const end = (patch: Partial<Search>) => set((now) => (now?.since === since ? { ...now, before: null, ...patch } : now));
    set((now) => ({ words, since, status: "running", papers: [], error: "", silent: [], before: now?.status === "running" ? now.before : now }));
    try {
      if (doi) {
        const res = await (await api()).POST("/api/v1/online/lookup", { body: { doi, title: null } });
        if (res.response.status === 404) { end({ status: "missing" }); return; }
        const { paper, csl } = unwrap(res) as unknown as { paper: Paper; csl: Paper["csl"] };
        end({ status: "done", papers: [{ ...paper, csl }] });
      } else {
        const found = unwrap(await (await api()).POST("/api/v1/online/search", { body: { query: words, providers: databases, limit: 10 } })) as unknown as SearchResult;
        end({ status: found.offline ? "away" : "done", papers: found.papers, silent: Object.keys(found.errors) });
      }
    } catch (e) { end({ status: "failed", error: e instanceof Error ? e.message : String(e) }); }
  }, [set]);
  /** Stops waiting for the answer. */
  const stop = useCallback(() => set((now) => (now?.status === "running" ? now.before : now)), [set]);
  return { search, run, stop };
}
