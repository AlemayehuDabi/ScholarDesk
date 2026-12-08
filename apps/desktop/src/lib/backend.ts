/** Where the Python sidecar lives. Tauri tells us; in a plain browser (dev/tests) env vars do. */
export interface BackendInfo {
  baseUrl: string;
  token: string;
}

let cached: Promise<BackendInfo> | null = null;

export function isTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export function getBackendInfo(): Promise<BackendInfo> {
  cached ??= (async () => {
    if (isTauri()) {
      const { invoke } = await import("@tauri-apps/api/core");
      return await invoke<BackendInfo>("backend_info");
    }
    return {
      baseUrl: import.meta.env.VITE_BACKEND_URL ?? "http://127.0.0.1:8765",
      token: import.meta.env.VITE_BACKEND_TOKEN ?? "dev-token",
    };
  })();
  return cached;
}

/** Tests can inject a backend. */
export function setBackendInfoForTests(info: BackendInfo | null): void {
  cached = info ? Promise.resolve(info) : null;
}
