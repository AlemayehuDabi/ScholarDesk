import { vi } from "vitest";
import { resetApiClientForTests } from "@/lib/api";
import { setBackendInfoForTests } from "@/lib/backend";
import { exampleSlides } from "./drawSlides";

export const SETTINGS = {
  language: "en", theme: "system", text_scale: 1, dyslexia_font: false, online_enabled: true, contact_email: "",
  default_citation_style: "apa", onboarding_done: true, ui_language_confirmed: false, telemetry: false, feature_flags: {},
};
export const MODEL = {
  id: "qwen3-4b-q4km", kind: "chat", name: "Qwen3 4B (small)", family: "qwen3", params: "4B", quant: "Q4_K_M", file_url: "", filename: "x",
  sha256: null, size_bytes: 2497281312, size_gb: 2.3, context: 32768, min_ram_gb: 6, tier: "lite", default_for_tier: true,
  license: "Apache-2.0", license_url: "", chat_template_kwargs: {}, languages: ["en"], verified: false, notes: "Recommended for 8 GB laptops.",
  installed: false, recommended: true, fits: true, fit_note: "", active: false,
};
export const HARDWARE = {
  os: "Linux", arch: "x86_64", cpu_cores: 4, cpu_threads: 8, total_ram_gb: 8, free_ram_gb: 5.5, apple_silicon: false, gpus: [], best_vram_gb: 0, tier: "lite",
};

type Handler = unknown | ((req: { url: URL; body: unknown; method: string }) => unknown);
export interface Mock { calls: { method: string; path: string; body: unknown }[]; routes: Record<string, Handler> }

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
export const sseResponse = (events: [string, unknown][]) =>
  new Response(events.map(([e, d]) => `event: ${e}\ndata: ${JSON.stringify(d)}\n\n`).join(""), { status: 200, headers: { "content-type": "text/event-stream" } });

/** Install a fetch mock. Route keys look like "GET /api/v1/models/catalog". Later calls to
 *  `mock.routes[key] = ...` change behaviour mid-test. SSE routes return a Response directly. */
export function mockApi(overrides: Record<string, Handler> = {}): Mock {
  setBackendInfoForTests({ baseUrl: "http://127.0.0.1:1", token: "t" });
  resetApiClientForTests();
  const mock: Mock = {
    calls: [],
    routes: {
      "GET /api/v1/health": { status: "ok", version: "0", schema_version: 1, vector_search: true, embed_model: null },
      "GET /api/v1/settings": SETTINGS,
      "PUT /api/v1/settings": ({ body }: { body: unknown }) => body,
      "GET /api/v1/system/hardware": HARDWARE,
      "GET /api/v1/models/catalog": [MODEL],
      "GET /api/v1/models/installed": [],
      "GET /api/v1/models/engine": { found: true, path: "/x", running: true, model_id: "qwen3-4b-q4km", loading: null, log_tail: "", backends: [] },
      "GET /api/v1/example-slides": exampleSlides,
      "GET /api/v1/chats": [],
      "GET /api/v1/library": [],
      "GET /api/v1/collections": [],
      "GET /api/v1/library/supported": { extensions: [".pdf", ".docx", ".pptx"], ocr: { available: false, engines: [] } },
      "GET /api/v1/models/embedding": { installed: true, active_model: "multilingual-e5-small-onnx", download_id: "e", size_bytes: 1, license: "MIT" },
      "POST /api/v1/projects": { id: "p1", name: "P", created_at: "now" },
      ...overrides,
    },
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: Request | string | URL, init?: RequestInit) => {
      const req = input instanceof Request ? input : null;
      const url = new URL(req ? req.url : String(input));
      const method = (req?.method ?? init?.method ?? "GET").toUpperCase();
      let body: unknown = undefined;
      const raw = req ? await req.clone().text() : typeof init?.body === "string" ? init.body : "";
      if (raw) body = JSON.parse(raw);
      mock.calls.push({ method, path: url.pathname, body });
      const key = `${method} ${url.pathname}`;
      const h = mock.routes[key];
      if (h === undefined) return json({ detail: `unmocked ${key}` }, 404);
      const out = typeof h === "function" ? await (h as (r: unknown) => unknown)({ url, body, method }) : h;
      return out instanceof Response ? out : json(out);
    }),
  );
  return mock;
}

export const DOC = (over: Record<string, unknown> = {}) => ({
  id: "d1", title: "Biology", original_name: "biology.pdf", mime: "application/pdf", pages: 10, status: "ready", error: null, warnings: [], csl: null, created_at: "now", ...over,
});

export const DASH = (over: Record<string, unknown> = {}) => ({
  cards_total: 12, cards_due: 5, reviews_today: 3, streak_days: 4, topics: [], weak_topics: [], recent_attempts: [],
  week: [0, 1, 2, 3, 4, 5, 6].map((i) => ({ day: `2026-12-0${i + 1}`, reviews: i })), ...over,
});
