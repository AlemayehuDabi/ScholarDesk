import type { DocRow } from "@/features/library/hooks";

export interface PaperCsl { [key: string]: unknown }
export interface Paper {
  id: string; title: string; authors: string[]; year: number | null; venue: string | null; doi: string | null;
  abstract: string | null; url: string | null; pdf_url: string | null; source: string; sources: string[]; cited_by: number | null;
  csl?: PaperCsl;
}
export interface Provider { key: string; label: string; needsKey: boolean }
export interface OnlineStatus { enabled: boolean; providers: Provider[]; pending: number; contactEmailSet: boolean }
export interface SearchResult { papers: Paper[]; errors: Record<string, string>; offline?: boolean }
export interface QueueItem {
  id: string; kind: "search" | "download"; payload: Record<string, unknown>; status: "pending" | "running" | "done" | "error";
  error: string | null; result: (Partial<SearchResult> & { docId?: string; title?: string }) | null; attempts: number; createdAt: string;
}
export interface MatrixColumn { key: string; label: string }
export interface MatrixCell { text: string; page: number | null; edited?: boolean }
export interface MatrixRow { docId: string; title: string; authors: string; year: number | null; cells: Record<string, MatrixCell>; error?: string }
export interface Matrix { id: string; name: string; columns: MatrixColumn[]; rows: MatrixRow[]; createdAt: string }
export interface MatrixSummary { id: string; name: string; rows: number; createdAt: string }
export interface ExtractedTable { page: number; index: number; header: string[]; rows: string[][] }
export interface RefEntry { id: string; csl: { title?: string; author?: { family?: string; given?: string; literal?: string }[]; issued?: { "date-parts"?: number[][] }; DOI?: string; "container-title"?: string }; sourceDocId: string | null; raw: string | null; libraryDocId: string | null }
export interface Citation { n: number; docId: string; title: string; label: string; page: number | null }
export interface SavedFile { file: string; filename: string; bytes: number; format: string }
/** A document of the library with what is known about it as a publication. */
export type LibraryPaper = DocRow & { csl?: RefEntry["csl"] | null };
