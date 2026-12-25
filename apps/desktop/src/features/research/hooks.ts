import { useQuery } from "@tanstack/react-query";
import { api, unwrap } from "@/lib/api";
import type { Matrix, MatrixColumn, MatrixSummary, OnlineStatus, QueueItem, RefEntry } from "./types";

export const useOnlineStatus = () =>
  useQuery({ queryKey: ["online-status"], queryFn: async () => unwrap(await (await api()).GET("/api/v1/online/status")) as unknown as OnlineStatus });
export const useQueue = (enabled: boolean, /** Milliseconds between looks, while it is being worked through. */ every?: number) =>
  useQuery({ queryKey: ["online-queue"], enabled, refetchInterval: every ?? false, queryFn: async () => unwrap(await (await api()).GET("/api/v1/online/queue")) as unknown as QueueItem[] });
export const useMatrixDefaults = () =>
  useQuery({ queryKey: ["matrix-defaults"], staleTime: Infinity, queryFn: async () => unwrap(await (await api()).GET("/api/v1/research/matrix/defaults")) as unknown as MatrixColumn[] });
export const useMatrices = () =>
  useQuery({ queryKey: ["matrices"], queryFn: async () => unwrap(await (await api()).GET("/api/v1/research/matrices")) as unknown as MatrixSummary[] });
export const useMatrix = (id: string | null) =>
  useQuery({ queryKey: ["matrix", id], enabled: !!id, queryFn: async () => unwrap(await (await api()).GET("/api/v1/research/matrices/{mid}", { params: { path: { mid: id! } } })) as unknown as Matrix });
export const useRefs = (docId: string | null) =>
  useQuery({ queryKey: ["refs", docId], enabled: !!docId, queryFn: async () => unwrap(await (await api()).GET("/api/v1/research/references", { params: { query: { doc_id: docId } } })) as unknown as RefEntry[] });
/** References that were kept from a search, not read out of a paper. */
export const useKeptRefs = () =>
  useQuery({ queryKey: ["refs", "kept"], queryFn: async () => (unwrap(await (await api()).GET("/api/v1/research/references", { params: { query: {} } })) as unknown as RefEntry[]).filter((r) => !r.sourceDocId) });
