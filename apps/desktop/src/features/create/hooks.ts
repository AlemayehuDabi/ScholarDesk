import { useQuery } from "@tanstack/react-query";
import { api, unwrap } from "@/lib/api";
import type { DocKind, DocOp, Document } from "@/lib/document";

export interface DocSummary { id: string; project_id: string | null; kind: DocKind; title: string; head_version: number; updated_at: string }
export interface TemplateInfo { id: string; label: string; kind: DocKind; description: string; theme: string | null; settings: Record<string, unknown>; sections: { title: string; intent: string }[] }
export interface VersionInfo { version: number; author: string; created_at: string; kind: string; branch: string; parent: number | null; summary: Record<string, number>; label: string }

export const useDocuments = () =>
  useQuery({ queryKey: ["documents"], queryFn: async () => unwrap(await (await api()).GET("/api/v1/documents", { params: { query: {} } })) as unknown as DocSummary[] });
export const useTemplates = () =>
  useQuery({ queryKey: ["templates"], staleTime: Infinity, queryFn: async () => unwrap(await (await api()).GET("/api/v1/templates")) as unknown as TemplateInfo[] });

export async function fetchDocument(id: string): Promise<Document> {
  return unwrap(await (await api()).GET("/api/v1/documents/{doc_id}", { params: { path: { doc_id: id }, query: {} } })) as unknown as Document;
}

export class SaveError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

export async function postOps(id: string, ops: DocOp[], baseVersion: number | null, coalesce: boolean): Promise<Document> {
  const res = await (await api()).POST("/api/v1/documents/{doc_id}/ops", {
    params: { path: { doc_id: id } }, body: { ops: ops as unknown as Record<string, unknown>[], base_version: baseVersion, branch: "main", coalesce },
  });
  if (res.error !== undefined || !res.data) {
    const detail = (res.error as { detail?: unknown } | undefined)?.detail;
    throw new SaveError(typeof detail === "string" ? detail : "Could not save", res.response.status);
  }
  return res.data as unknown as Document;
}

export const AUTHOR_LABEL_KEYS = ["user", "ai:outline", "ai:write", "ai:refine"];
