import { api, unwrap } from "./api";
import { getBackendInfo, isTauri } from "./backend";
import { pickSavePath } from "./platform";

/** Save a file the backend generated (it lives in the workspace exports folder) where the user wants it:
 *  the native Save dialog in the desktop app, a normal download in a browser. Returns where it went, or
 *  null when the user cancelled the dialog. */
export async function saveExport(file: string, filename: string, ext: string): Promise<string | null> {
  const { baseUrl, token } = await getBackendInfo();
  if (isTauri()) {
    const dest = await pickSavePath(filename, ext);
    if (!dest) return null;
    unwrap(await (await api()).POST("/api/v1/exports/{name}/copy", { params: { path: { name: file } }, body: { dest } }));
    return dest;
  }
  const res = await fetch(`${baseUrl}/api/v1/exports/${encodeURIComponent(file)}`, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`${res.status}`);
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return filename;
}
