import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, unwrap } from "@/lib/api";

export interface DocRow {
  id: string;
  title: string;
  original_name: string | null;
  mime: string | null;
  pages: number | null;
  status: "queued" | "parsing" | "ocr" | "embedding" | "ready" | "error";
  error: string | null;
  warnings: string[];
}
export interface Collection { id: string; name: string; project_id: string | null; doc_count: number }

const BUSY = new Set(["queued", "parsing", "ocr", "embedding"]);

export const useDocs = (collectionId: string | null) =>
  useQuery({
    queryKey: ["library", collectionId],
    queryFn: async () =>
      unwrap(await (await api()).GET("/api/v1/library", { params: { query: { collection_id: collectionId } } })) as unknown as DocRow[],
    // keep polling while anything is still being prepared (a fallback to the live job streams)
    refetchInterval: (q) => ((q.state.data as DocRow[] | undefined)?.some((d) => BUSY.has(d.status)) ? 2000 : false),
  });

export const useCollections = () =>
  useQuery({
    queryKey: ["collections"],
    queryFn: async () => unwrap(await (await api()).GET("/api/v1/collections", { params: { query: {} } })) as unknown as Collection[],
  });

export const useSupported = () =>
  useQuery({
    queryKey: ["library", "supported"],
    queryFn: async () => unwrap(await (await api()).GET("/api/v1/library/supported")) as { extensions: string[]; ocr: { available: boolean } },
  });

export const useEmbeddingStatus = () =>
  useQuery({ queryKey: ["models", "embedding"], queryFn: async () => unwrap(await (await api()).GET("/api/v1/models/embedding")) });

export function useRefreshLibrary() {
  const qc = useQueryClient();
  return () => Promise.all([qc.invalidateQueries({ queryKey: ["library"] }), qc.invalidateQueries({ queryKey: ["collections"] })]);
}
