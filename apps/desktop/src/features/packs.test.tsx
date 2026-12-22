import { pickMenuItem } from "@/test/select";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppRoutes } from "@/app/App";
import { citationLink } from "@/lib/citations";
import { initI18n } from "@/lib/i18n";
import { MODEL, mockApi, sseResponse, type Mock } from "@/test/mockApi";

function renderAt(path: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><AppRoutes /></MemoryRouter>
    </QueryClientProvider>,
  );
}
beforeEach(async () => { vi.unstubAllGlobals(); await initI18n("en"); });
afterEach(() => { vi.restoreAllMocks(); });

const cat = (id: string, lang: string, name: string, size: number, over: Record<string, unknown> = {}) => ({ id, title: `Wikipedia ${id}`, language: lang, language_name: name, description: `About ${id}`, size_bytes: size, installed: false, fits: true, license: "CC BY-SA 4.0", filename: `${id}.zim`, ...over });
const CATALOG = [cat("chem-en", "en", "English", 23e6), cat("top-en", "en", "English", 297e6), cat("top-fr", "fr", "Français", 153e6), cat("top-ar", "ar", "العربية", 250e6, { fits: false })];
const INSTALLED = [{ id: "med-en", filename: "med.zim", title: "Medicine and health", language: "eng", articles: 4200, fullText: true, sizeBytes: 174e6, broken: false }, { id: "bad", filename: "bad.zim", title: "bad.zim", broken: true, sizeBytes: 500 }];
const base = (extra: Record<string, unknown> = {}) => ({ "GET /api/v1/packs/catalog": CATALOG, "GET /api/v1/packs/installed": INSTALLED, ...extra });
const calls = (m: Mock, method: string, path: string) => m.calls.filter((c) => c.method === method && c.path === path);

describe("knowledge packs", () => {
  it("lists installed packs (and a damaged file) and the catalog, filterable by language", async () => {
    mockApi(base());
    renderAt("/packs");
    const installed = await screen.findByRole("region", { name: "Installed" });
    expect(await within(installed).findByText("Medicine and health")).toBeInTheDocument();
    expect(within(installed).getByText(/4200 articles/)).toBeInTheDocument();
    expect(within(installed).getByText("This file could not be read")).toBeInTheDocument();
    const catalog = screen.getByRole("region", { name: "Available packs" });
    expect(within(catalog).getAllByRole("listitem").length).toBe(4);
    await userEvent.setup().click(within(catalog).getByRole("button", { name: "Français" }));
    expect(within(catalog).getAllByRole("listitem").length).toBe(1);
    expect(within(catalog).getByText("Wikipedia top-fr")).toBeInTheDocument();
  });

  it("states the honesty rule and the licence", async () => {
    mockApi(base());
    renderAt("/packs");
    expect(await screen.findByText(/frozen at its training date and can be wrong/)).toBeInTheDocument();
    expect(screen.getByText(/CC BY-SA 4.0/)).toBeInTheDocument();
  });

  it("downloads a pack with progress and refreshes the list; a pack that does not fit is blocked", async () => {
    let done = false;
    const mock = mockApi(base({
      "POST /api/v1/packs/download": { jobId: "dl" },
      "GET /api/v1/jobs/dl/events": () => { done = true; return sseResponse([["progress", { progress: 0.4, message: "9 of 23 MB" }], ["done", { result: { packId: "chem-en", alreadyInstalled: false } }]]); },
      "GET /api/v1/packs/catalog": () => CATALOG.map((p) => (done && p.id === "chem-en" ? { ...p, installed: true } : p)),
    }));
    renderAt("/packs");
    const user = userEvent.setup();
    expect(await screen.findByRole("button", { name: "Download Wikipedia top-ar" })).toBeDisabled();
    expect(screen.getByText("Not enough free disk space.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Download Wikipedia chem-en" }));
    await waitFor(() => expect(calls(mock, "POST", "/api/v1/packs/download")[0]!.body).toEqual({ id: "chem-en" }));
    await waitFor(() => expect(screen.getAllByText("Installed").length).toBeGreaterThanOrEqual(2)); // the badge appeared after the refresh
  });

  it("shows a readable error when a download fails", async () => {
    mockApi(base({ "POST /api/v1/packs/download": { jobId: "dl" }, "GET /api/v1/jobs/dl/events": sseResponse([["error", { error: "Not enough free disk space: this pack needs about 0.3 GB." }]]) }));
    renderAt("/packs");
    await userEvent.setup().click(await screen.findByRole("button", { name: "Download Wikipedia top-en" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Something went wrong: Not enough free disk space");
  });

  it("imports a .zim from a path (USB) and removes a pack after confirmation", async () => {
    const mock = mockApi(base({
      "POST /api/v1/packs/import": { jobId: "im" }, "GET /api/v1/jobs/im/events": sseResponse([["done", { result: { packId: "local-x" } }]]),
      "DELETE /api/v1/packs/med-en": { ok: true },
    }));
    vi.spyOn(window, "confirm").mockReturnValue(true);
    renderAt("/packs");
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText("Path of the .zim file"), "/media/usb/wiki.zim");
    await user.click(screen.getByRole("button", { name: "Import" }));
    await waitFor(() => expect(calls(mock, "POST", "/api/v1/packs/import")[0]!.body).toEqual({ path: "/media/usb/wiki.zim" }));
    await user.click(screen.getByRole("button", { name: "Remove Medicine and health" }));
    await waitFor(() => expect(calls(mock, "DELETE", "/api/v1/packs/med-en").length).toBe(1));
  });

  it("does not remove a pack when the confirmation is declined", async () => {
    const mock = mockApi(base());
    vi.spyOn(window, "confirm").mockReturnValue(false);
    renderAt("/packs");
    await userEvent.setup().click(await screen.findByRole("button", { name: "Remove Medicine and health" }));
    expect(calls(mock, "DELETE", "/api/v1/packs/med-en").length).toBe(0);
  });

  it("browses a pack: search, open an article as plain text, with attribution", async () => {
    mockApi(base({
      "GET /api/v1/packs/med-en/search": [{ path: "Malaria", title: "Malaria" }],
      "GET /api/v1/packs/med-en/article": { packId: "med-en", path: "Malaria", title: "Malaria", sections: [{ heading: "", text: "Malaria is a mosquito-borne disease." }, { heading: "Prevention", text: "Bed nets reduce transmission." }] },
    }));
    renderAt("/packs");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Browse" }));
    const dlg = await screen.findByRole("dialog", { name: "Browse Medicine and health" });
    await user.type(within(dlg).getByLabelText("Search this pack"), "malaria");
    await user.click(within(dlg).getByRole("button", { name: "Search" }));
    await user.click(await within(dlg).findByRole("button", { name: "Malaria" }));
    expect(await within(dlg).findByText("Malaria is a mosquito-borne disease.")).toBeInTheDocument();
    expect(within(dlg).getByRole("heading", { name: "Prevention" })).toBeInTheDocument();
    expect(within(dlg).getByText(/CC BY-SA 4.0/)).toBeInTheDocument();
    await user.click(within(dlg).getByRole("button", { name: /Results/ }));
    expect(within(dlg).getByRole("button", { name: "Malaria" })).toBeInTheDocument();
  });

  it("a chat citation link opens that article directly", async () => {
    mockApi(base({
      "GET /api/v1/packs/med-en/article": { packId: "med-en", path: "Malaria", title: "Malaria", sections: [{ heading: "", text: "Malaria is a mosquito-borne disease." }] },
    }));
    const link = citationLink({ docId: "pack:med-en", page: null, slide: null, chunkId: "med-en:Malaria#0", packId: "med-en", articlePath: "Malaria" });
    expect(link).toBe("/packs?pack=med-en&article=Malaria");
    renderAt(link);
    expect(await screen.findByText("Malaria is a mosquito-borne disease.")).toBeInTheDocument();
  });
});

describe("chat with knowledge packs", () => {
  const active = [{ ...MODEL, installed: true, active: true }];
  it("offers packs as a source and creates the chat with that scope", async () => {
    const chat = { id: "c1", title: "x", mode: "qa", messages: [] as unknown[] };
    const mock = mockApi(base({
      "GET /api/v1/models/installed": active, "POST /api/v1/chats": chat, "GET /api/v1/chats/c1": () => chat,
      "POST /api/v1/chats/c1/messages": { jobId: "j1" }, "GET /api/v1/jobs/j1/events": sseResponse([["done", { result: {} }]]),
    }));
    renderAt("/chat?mode=qa");
    const user = userEvent.setup();
    await pickMenuItem(user, /^Search in/, "Knowledge packs only");
    await user.click(await screen.findByRole("button", { name: "Search in: Knowledge packs only" }));
    expect(screen.queryByRole("menuitemcheckbox", { name: "Also use knowledge packs" })).not.toBeInTheDocument(); // packs are already the whole scope
    await user.keyboard("{Escape}");
    await user.type(screen.getByLabelText("Your message"), "What is malaria?{Enter}");
    await waitFor(() => expect(calls(mock, "POST", "/api/v1/chats")[0]!.body).toMatchObject({ mode: "qa", scope: { pack_ids: ["*"], library: false } }));
  });

  it("can add packs to a library scope; without packs installed nothing is offered", async () => {
    const chat = { id: "c1", title: "x", mode: "qa", messages: [] as unknown[] };
    const mock = mockApi(base({
      "GET /api/v1/models/installed": active, "POST /api/v1/chats": chat, "GET /api/v1/chats/c1": () => chat,
      "POST /api/v1/chats/c1/messages": { jobId: "j1" }, "GET /api/v1/jobs/j1/events": sseResponse([["done", { result: {} }]]),
    }));
    renderAt("/chat?mode=qa");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: /^Search in/ }));
    await user.click(await screen.findByRole("menuitemcheckbox", { name: "Also use knowledge packs" }));
    expect(screen.getByRole("menuitemcheckbox", { name: "Also use knowledge packs" })).toHaveAttribute("aria-checked", "true");
    await user.keyboard("{Escape}");
    await user.type(screen.getByLabelText("Your message"), "What is malaria?{Enter}");
    await waitFor(() => expect(calls(mock, "POST", "/api/v1/chats")[0]!.body).toMatchObject({ scope: { pack_ids: ["*"] } }));
  });

  it("offers no pack option when none is installed", async () => {
    mockApi({ "GET /api/v1/models/installed": active, "GET /api/v1/packs/installed": [] });
    renderAt("/chat?mode=qa");
    await userEvent.setup().click(await screen.findByRole("button", { name: /^Search in/ }));
    expect((await screen.findAllByRole("menuitemradio")).length).toBeGreaterThan(0); // the menu is open and filled
    expect(screen.queryByRole("menuitemradio", { name: "Knowledge packs only" })).not.toBeInTheDocument();
    expect(screen.queryByRole("menuitemcheckbox", { name: "Also use knowledge packs" })).not.toBeInTheDocument();
  });
});
