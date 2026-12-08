import { isTauri } from "./backend";

/** Ask the OS for a file path (native dialog in the desktop app). Returns null in a plain browser,
 *  where callers fall back to a text field. */
export async function pickFile(extensions: string[]): Promise<string | null> {
  if (!isTauri()) return null;
  const { open } = await import("@tauri-apps/plugin-dialog");
  const picked = await open({ multiple: false, filters: [{ name: "Files", extensions }] });
  return typeof picked === "string" ? picked : null;
}
