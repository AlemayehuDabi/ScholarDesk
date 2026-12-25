import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { api, unwrap } from "@/lib/api";
import type { RecentItem } from "../registry";

export interface DocRow {
  id: string;
  title: string;
  original_name: string | null;
  mime: string | null;
  pages: number | null;
  status: "queued" | "parsing" | "ocr" | "embedding" | "ready" | "error";
  error: string | null;
  warnings: string[];
  created_at: string;
}
export interface Collection { id: string; name: string; project_id: string | null; doc_count: number }
export interface SearchHit { chunkId: string; docId: string; title: string; page: number | null; slide: number | null; heading: string; text: string }

const BUSY = new Set(["queued", "parsing", "ocr", "embedding"]);
export const isBusy = (d: DocRow): boolean => BUSY.has(d.status);

export const useDocs = (collectionId: string | null) =>
  useQuery({
    queryKey: ["library", collectionId],
    queryFn: async () =>
      unwrap(await (await api()).GET("/api/v1/library", { params: { query: { collection_id: collectionId } } })) as unknown as DocRow[],
    // keep polling while anything is still being prepared (a fallback to the live job streams)
    refetchInterval: (q) => ((q.state.data as DocRow[] | undefined)?.some(isBusy) ? 2000 : false),
  });

/** The latest sources that are ready to read, for the sidebar; each opens in the reader. */
export function useRecentSources(): RecentItem[] {
  const docs = useDocs(null);
  return (docs.data ?? []).filter((d) => d.status === "ready").slice(0, 5).map((d) => ({ id: d.id, title: d.title || d.original_name || "", to: `/reader/${d.id}` }));
}

export const useCollections = () =>
  useQuery({
    queryKey: ["collections"],
    queryFn: async () => unwrap(await (await api()).GET("/api/v1/collections", { params: { query: {} } })) as unknown as Collection[],
  });

/** The passages that fit a question, best first, in the whole library or in one collection. The answer says which
 *  question it belongs to, because the last one stays on screen until the next is there. */
export const useSearch = (q: string, collectionId: string | null) =>
  useQuery({
    queryKey: ["library", "search", q, collectionId], placeholderData: keepPreviousData, retry: 1,
    queryFn: async () => ({ q, ...(unwrap(await (await api()).GET("/api/v1/library/search", { params: { query: { q, collection_id: collectionId, limit: 8 } } })) as unknown as { hits: SearchHit[]; grounded: boolean }) }),
  });

export const useSupported = () =>
  useQuery({
    queryKey: ["library-supported"],
    queryFn: async () => unwrap(await (await api()).GET("/api/v1/library/supported")) as { extensions: string[]; ocr: { available: boolean } },
  });

export const useEmbeddingStatus = () =>
  useQuery({ queryKey: ["models", "embedding"], queryFn: async () => unwrap(await (await api()).GET("/api/v1/models/embedding")) });

export function useRefreshLibrary() {
  const qc = useQueryClient();
  return useCallback(() => Promise.all([qc.invalidateQueries({ queryKey: ["library"] }), qc.invalidateQueries({ queryKey: ["collections"] })]), [qc]);
}
