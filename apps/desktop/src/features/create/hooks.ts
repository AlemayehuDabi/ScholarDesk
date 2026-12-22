import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api, unwrap } from "@/lib/api";
import type { components } from "@/lib/api-types";
import type { DocKind, DocOp, Document, SlideLayout } from "@/lib/document";
import type { RecentItem } from "../registry";

export interface DocSummary { id: string; project_id: string | null; kind: DocKind; title: string; head_version: number; updated_at: string }
export type TemplateCollection = "classic" | "core" | "studio";
export type TemplateAudience = "research" | "teaching" | "students" | "work";
export interface TemplateInfo {
  id: string; label: string; kind: DocKind; description: string; theme: string | null; settings: Record<string, unknown>;
  collection: TemplateCollection; audience: TemplateAudience; example: string;
  sections: { title: string; intent: string; layout: SlideLayout | null; pictures: number }[];
}
export type VersionInfo = components["schemas"]["VersionInfo"];

export const useDocuments = () =>
  useQuery({ queryKey: ["documents"], queryFn: async () => unwrap(await (await api()).GET("/api/v1/documents", { params: { query: {} } })) as unknown as DocSummary[] });
/** The latest presentations and documents, for the sidebar. */
export function useRecentDocuments(): RecentItem[] {
  const docs = useDocuments();
  return [...(docs.data ?? [])]
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
    .slice(0, 5)
    .map((d) => ({ id: d.id, title: d.title, to: `/create/${d.id}`, thumb: d.kind === "slides" ? "slide" : "page" }));
}
export const useTemplates = () =>
  useQuery({ queryKey: ["templates"], staleTime: Infinity, queryFn: async () => unwrap(await (await api()).GET("/api/v1/templates")) as unknown as TemplateInfo[] });

/** A document as it is now, or as it was in one version or on a branch. */
export async function fetchDocument(id: string, at: { version?: number; branch?: string } = {}): Promise<Document> {
  return unwrap(await (await api()).GET("/api/v1/documents/{doc_id}", { params: { path: { doc_id: id }, query: at } })) as unknown as Document;
}
/** A document's history, newest first. `stamp` changes with every save, also when typing adds to the same version. */
export const useVersions = (id: string, current: number, stamp = "") =>
  useQuery({
    queryKey: ["versions", id, current, stamp], placeholderData: keepPreviousData,
    queryFn: async () => unwrap(await (await api()).GET("/api/v1/documents/{doc_id}/versions", { params: { path: { doc_id: id } } })),
  });
/** Trial copies of a document. */
export const useBranches = (id: string, current: number) =>
  useQuery({
    queryKey: ["branches", id, current], placeholderData: keepPreviousData,
    queryFn: async () => (unwrap(await (await api()).GET("/api/v1/documents/{doc_id}/branches", { params: { path: { doc_id: id } } })) as unknown as { name: string; version: number }[]).filter((b) => b.name !== "main"),
  });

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
