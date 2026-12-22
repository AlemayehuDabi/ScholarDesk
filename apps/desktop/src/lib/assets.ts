import { createContext, useContext, useEffect, useState } from "react";
import { getBackendInfo } from "./backend";

export interface AssetInfo { id: string; mime: string; width: number; height: number; name: string | null }

/** The document being edited, so pictures inside it can be uploaded and shown (D-024). */
export const DocumentIdContext = createContext<string | null>(null);
export const useDocumentId = () => useContext(DocumentIdContext);

/** Add a picture to a document on this computer. The backend checks and scales it; nothing goes online. */
export async function uploadAsset(docId: string, file: File): Promise<AssetInfo> {
  const { baseUrl, token } = await getBackendInfo();
  const body = new FormData();
  body.append("file", file);
  const res = await fetch(`${baseUrl}/api/v1/documents/${encodeURIComponent(docId)}/assets`, { method: "POST", headers: { Authorization: `Bearer ${token}` }, body });
  if (!res.ok) {
    const detail = ((await res.json().catch(() => ({}))) as { detail?: string }).detail;
    throw new Error(detail ?? `Upload failed (${res.status})`);
  }
  return (await res.json()) as AssetInfo;
}

/** A picture of the document as an object URL (fetched with the session token), or null while loading or missing. */
export function useAssetUrl(docId: string | null, assetId: string): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!docId || !assetId) { setUrl(null); return; }
    let alive = true;
    let made: string | null = null;
    void (async () => {
      const { baseUrl, token } = await getBackendInfo();
      const res = await fetch(`${baseUrl}/api/v1/documents/${encodeURIComponent(docId)}/assets/${encodeURIComponent(assetId)}`, { headers: { Authorization: `Bearer ${token}` } });
      if (!alive || !res.ok) { if (alive) setUrl(null); return; }
      made = URL.createObjectURL(await res.blob());
      if (alive) setUrl(made); else URL.revokeObjectURL(made);
    })().catch(() => { if (alive) setUrl(null); });
    return () => { alive = false; if (made) URL.revokeObjectURL(made); };
  }, [docId, assetId]);
  return url;
}

/** Authenticated HTML from the backend (for sandboxed previews). */
export async function fetchHtml(path: string): Promise<string> {
  const { baseUrl, token } = await getBackendInfo();
  const res = await fetch(`${baseUrl}${path}`, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`Could not load ${path} (${res.status})`);
  return res.text();
}
