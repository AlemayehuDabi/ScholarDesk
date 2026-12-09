import { isTauri } from "./backend";

/** Ask the OS for a file path (native dialog in the desktop app). Returns null in a plain browser,
 *  where callers fall back to a text field. */
export async function pickFile(extensions: string[]): Promise<string | null> {
  if (!isTauri()) return null;
  const { open } = await import("@tauri-apps/plugin-dialog");
  const picked = await open({ multiple: false, filters: [{ name: "Files", extensions }] });
  return typeof picked === "string" ? picked : null;
}

/** Ask the OS where to save a file (native dialog in the desktop app). Null in a plain browser or
 *  when the user cancels in the desktop app: use `canPickSavePath()` to tell them apart. */
export async function pickSavePath(defaultName: string, extension: string): Promise<string | null> {
  if (!isTauri()) return null;
  const { save } = await import("@tauri-apps/plugin-dialog");
  return (await save({ defaultPath: defaultName, filters: [{ name: extension.toUpperCase(), extensions: [extension] }] })) ?? null;
}
