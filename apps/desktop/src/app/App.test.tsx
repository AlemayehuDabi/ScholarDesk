import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetApiClientForTests } from "@/lib/api";
import { setBackendInfoForTests } from "@/lib/backend";
import { initI18n, setLanguage } from "@/lib/i18n";
import { AppRoutes } from "./App";

function mockBackend(online = false) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: Request | string | URL) => {
      const url = input instanceof Request ? input.url : String(input);
      const body = url.endsWith("/health")
        ? { status: "ok", version: "0", schema_version: 1, vector_search: true, embed_model: null }
        : { language: "en", theme: "system", text_scale: 1, dyslexia_font: false, online_enabled: online,
            contact_email: "", default_citation_style: "apa", onboarding_done: false, telemetry: false, feature_flags: {} };
      return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
    }),
  );
}

function renderAt(path: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><AppRoutes /></MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("app shell", () => {
  beforeEach(async () => {
    setBackendInfoForTests({ baseUrl: "http://127.0.0.1:1", token: "t" });
    resetApiClientForTests();
    await initI18n("en");
  });

  it("renders navigation and the home cards", async () => {
    mockBackend();
    renderAt("/");
    expect(await screen.findByRole("navigation", { name: "Main" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "What would you like to do?" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Library" })).toHaveAttribute("href", "/library");
  });

  it("shows engine status and the offline badge", async () => {
    mockBackend(false);
    renderAt("/");
    await waitFor(() => expect(screen.getByText("Engine ready")).toBeInTheDocument());
    expect(screen.getByText("Offline mode")).toBeInTheDocument();
  });

  it("shows a persistent indicator when online research is on", async () => {
    mockBackend(true);
    renderAt("/");
    expect(await screen.findByText("Online research on")).toBeInTheDocument();
  });

  it("switching to Arabic flips the layout to RTL and translates the UI", async () => {
    mockBackend();
    renderAt("/");
    await screen.findByRole("navigation", { name: "Main" });
    await act(async () => { await setLanguage("ar"); });
    expect(document.documentElement.dir).toBe("rtl");
    expect(await screen.findByRole("link", { name: "المكتبة" })).toBeInTheDocument();
    await act(async () => { await setLanguage("en"); });
  });
});
