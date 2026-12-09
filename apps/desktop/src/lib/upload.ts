import { getBackendInfo } from "./backend";

export interface UploadResult {
  docId: string;
  jobId: string | null;
  duplicate: boolean;
}

/** Multipart upload to the local backend (the webview can send files; the backend never sees the internet). */
export async function uploadFile(file: File, collectionId?: string | null): Promise<UploadResult> {
  const { baseUrl, token } = await getBackendInfo();
  const body = new FormData();
  body.append("file", file);
  if (collectionId) body.append("collection_id", collectionId);
  const res = await fetch(`${baseUrl}/api/v1/library/upload`, { method: "POST", headers: { Authorization: `Bearer ${token}` }, body });
  if (!res.ok) {
    const detail = ((await res.json().catch(() => ({}))) as { detail?: string }).detail;
    throw new Error(detail ?? `Upload failed (${res.status})`);
  }
  return (await res.json()) as UploadResult;
}

/** Fetch an authenticated binary (e.g. the original PDF) as bytes. */
export async function fetchBytes(path: string): Promise<ArrayBuffer> {
  const { baseUrl, token } = await getBackendInfo();
  const res = await fetch(`${baseUrl}${path}`, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`Could not load ${path} (${res.status})`);
  return res.arrayBuffer();
}
