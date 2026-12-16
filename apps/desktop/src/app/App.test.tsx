import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Home } from "lucide-react";
import { FEATURES } from "@/features/registry";
import { initI18n, setLanguage } from "@/lib/i18n";
import { SETTINGS, mockApi } from "@/test/mockApi";
import { AppRoutes } from "./App";
import { Layout } from "./Layout";

function renderAt(path: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <AppRoutes />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("app shell", () => {
  beforeEach(async () => {
    vi.unstubAllGlobals();
    await initI18n("en");
  });

  it("renders navigation built from the feature registry and the home cards", async () => {
    mockApi();
    renderAt("/");
    expect(await screen.findByRole("navigation", { name: "Main" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /What are you working on today\?/ })).toBeInTheDocument();
    for (const [label, href] of [["Library", "/library"], ["Models", "/models"], ["Chat", "/chat"], ["Settings", "/settings"]]) {
      expect(screen.getByRole("link", { name: label! })).toHaveAttribute("href", href);
    }
  });

  it("a newly registered feature appears in the nav and gets its route, with no core edits", async () => {
    mockApi();
    FEATURES.register({
      id: "demo", order: 55, nav: { to: "/demo", labelKey: "nav.home", icon: Home },
      routes: [{ path: "demo", element: <div>demo feature page</div> }],
    });
    try {
      renderAt("/demo");
      expect(await screen.findByText("demo feature page")).toBeInTheDocument();
      expect(screen.getAllByRole("link", { name: "Home" }).some((a) => a.getAttribute("href") === "/demo")).toBe(true);
    } finally {
      act(() => FEATURES.unregister("demo"));
    }
  });

  it("shows engine status and the offline badge", async () => {
    mockApi();
    renderAt("/");
    await waitFor(() => expect(screen.getByText("Engine ready")).toBeInTheDocument());
    expect(screen.getByText("Offline mode")).toBeInTheDocument();
  });

  it("shows a persistent indicator when online research is on", async () => {
    mockApi({ "GET /api/v1/settings": { ...SETTINGS, online_enabled: true } });
    renderAt("/");
    expect(await screen.findByText("Online research on")).toBeInTheDocument();
  });

  it("switching to Arabic flips the layout to RTL and translates the UI", async () => {
    mockApi();
    renderAt("/");
    await screen.findByRole("navigation", { name: "Main" });
    await act(async () => { await setLanguage("ar"); });
    expect(document.documentElement.dir).toBe("rtl");
    expect(await screen.findByRole("link", { name: "المكتبة" })).toBeInTheDocument();
    await act(async () => { await setLanguage("en"); });
  });

  it("opens the command palette with Ctrl+K, filters, and navigates", async () => {
    mockApi();
    renderAt("/");
    await screen.findByRole("navigation", { name: "Main" });
    const user = userEvent.setup();
    await user.keyboard("{Control>}k{/Control}");
    const input = await screen.findByPlaceholderText("Type a command…");
    await user.type(input, "models");
    await user.keyboard("{Enter}");
    expect(await screen.findByRole("heading", { name: "Models" })).toBeInTheDocument();
  });

  it("keeps Layout importable on its own", () => {
    expect(Layout).toBeTypeOf("function");
  });
});
