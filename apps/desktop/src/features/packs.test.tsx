import { pickMenuItem } from "@/test/select";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppRoutes } from "@/app/App";
import { resetPackJobs } from "@/features/packs/jobs";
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
  beforeEach(() => resetPackJobs());
  const confirm = async (user: ReturnType<typeof userEvent.setup>, button: string) => user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: button }));

  it("lists installed packs (and a damaged file) with the space they use, and the catalog, filterable by language", async () => {
    mockApi(base());
    renderAt("/packs");
    const installed = await screen.findByRole("region", { name: "On this computer" });
    expect(within(installed).getByText("Medicine and health")).toBeInTheDocument();
    expect(within(installed).getByText("4,200 articles")).toBeInTheDocument();
    expect(within(installed).getByText("174 MB")).toBeInTheDocument();
    expect(within(installed).getByText("174 MB used by packs")).toBeInTheDocument();
    expect(within(installed).getByText("This file could not be read")).toBeInTheDocument();
    const catalog = screen.getByRole("region", { name: "Available packs" });
    expect(within(catalog).getAllByRole("listitem").length).toBe(4);
    await userEvent.setup().click(within(catalog).getByRole("radio", { name: "Français" }));
    expect(within(catalog).getAllByRole("listitem").length).toBe(1);
    expect(within(catalog).getByText("Wikipedia top-fr")).toBeInTheDocument();
  });

  it("states the honesty rule and links the licence", async () => {
    mockApi(base({ "GET /api/v1/packs/catalog": CATALOG.map((p) => ({ ...p, license_url: "https://creativecommons.org/licenses/by-sa/4.0/" })) }));
    renderAt("/packs");
    expect(await screen.findByText(/frozen at its training date and can be wrong/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "CC BY-SA 4.0" })).toHaveAttribute("href", "https://creativecommons.org/licenses/by-sa/4.0/");
  });

  it("downloads a pack with progress and moves it to this computer; a pack that does not fit is blocked", async () => {
    let done = false;
    const got = { id: "chem-en", filename: "chem-en.zim", title: "Wikipedia chem-en", language: "en", articles: 1, sizeBytes: 23e6, broken: false };
    const mock = mockApi(base({
      "POST /api/v1/packs/download": { jobId: "dl" },
      "GET /api/v1/jobs/dl/events": () => { done = true; return sseResponse([["progress", { progress: 0.4, message: "9 of 23 MB" }], ["done", { result: { packId: "chem-en", alreadyInstalled: false } }]]); },
      "GET /api/v1/packs/catalog": () => CATALOG.map((p) => (done && p.id === "chem-en" ? { ...p, installed: true } : p)),
      "GET /api/v1/packs/installed": () => (done ? [...INSTALLED, got] : INSTALLED),
    }));
    renderAt("/packs");
    const user = userEvent.setup();
    expect(await screen.findByRole("button", { name: "Download Wikipedia top-ar" })).toBeDisabled();
    expect(screen.getByText("Not enough free disk space.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Download Wikipedia chem-en" }));
    await waitFor(() => expect(calls(mock, "POST", "/api/v1/packs/download")[0]!.body).toEqual({ id: "chem-en" }));
    const installed = screen.getByRole("region", { name: "On this computer" });
    expect(await within(installed).findByText("Wikipedia chem-en")).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Available packs" })).queryByText("Wikipedia chem-en")).not.toBeInTheDocument();
  });

  it("keeps showing a download after leaving the page, and it cannot be started twice", async () => {
    let ctl!: ReadableStreamDefaultController<Uint8Array>;
    const stream = new Response(new ReadableStream<Uint8Array>({ start: (c) => { ctl = c; } }));
    const mock = mockApi(base({ "POST /api/v1/packs/download": { jobId: "dl" }, "GET /api/v1/jobs/dl/events": () => stream }));
    const first = renderAt("/packs");
    await userEvent.setup().click(await screen.findByRole("button", { name: "Download Wikipedia chem-en" }));
    await waitFor(() => expect(calls(mock, "GET", "/api/v1/jobs/dl/events").length).toBe(1));
    ctl.enqueue(new TextEncoder().encode('event: progress\ndata: {"progress":0.4,"message":"9 of 23 MB"}\n\n'));
    expect(await screen.findByText("9 MB of 23 MB")).toBeInTheDocument();
    first.unmount();
    renderAt("/packs");
    expect(await screen.findByText("9 MB of 23 MB")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Download Wikipedia chem-en" })).not.toBeInTheDocument();
    ctl.close();
    expect(await screen.findByRole("button", { name: "Download Wikipedia chem-en" })).toBeEnabled();
  });

  it("shows a readable error on the pack whose download failed", async () => {
    mockApi(base({ "POST /api/v1/packs/download": { jobId: "dl" }, "GET /api/v1/jobs/dl/events": sseResponse([["error", { error: "Not enough free disk space: this pack needs about 0.3 GB." }]]) }));
    renderAt("/packs");
    await userEvent.setup().click(await screen.findByRole("button", { name: "Download Wikipedia top-en" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Not enough free disk space: this pack needs about 0.3 GB.");
    expect(screen.getByRole("button", { name: "Download Wikipedia top-en" })).toBeEnabled();
  });

  it("imports a .zim from a path (USB) and removes a pack after confirmation", async () => {
    const mock = mockApi(base({
      "POST /api/v1/packs/import": { jobId: "im" }, "GET /api/v1/jobs/im/events": sseResponse([["done", { result: { packId: "local-x" } }]]),
      "DELETE /api/v1/packs/med-en": { ok: true },
    }));
    renderAt("/packs");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Import a .zim file" }));
    const win = await screen.findByRole("dialog", { name: "Import a .zim file" });
    await user.type(within(win).getByLabelText("Path of the .zim file"), "/media/usb/wiki.zim");
    await user.click(within(win).getByRole("button", { name: "Import pack" }));
    await waitFor(() => expect(calls(mock, "POST", "/api/v1/packs/import")[0]!.body).toEqual({ path: "/media/usb/wiki.zim" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: /^More for .Medicine and health/ }));
    await user.click(await screen.findByRole("menuitem", { name: "Remove" }));
    await confirm(user, "Remove");
    await waitFor(() => expect(calls(mock, "DELETE", "/api/v1/packs/med-en").length).toBe(1));
  });

  it("does not remove a pack when the confirmation is declined", async () => {
    const mock = mockApi(base());
    renderAt("/packs");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: /^More for .Medicine and health/ }));
    await user.click(await screen.findByRole("menuitem", { name: "Remove" }));
    await confirm(user, "Cancel");
    expect(calls(mock, "DELETE", "/api/v1/packs/med-en").length).toBe(0);
  });

  it("removes a damaged file", async () => {
    const mock = mockApi(base({ "DELETE /api/v1/packs/bad": { ok: true } }));
    renderAt("/packs");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Remove bad.zim" }));
    await confirm(user, "Remove");
    await waitFor(() => expect(calls(mock, "DELETE", "/api/v1/packs/bad").length).toBe(1));
  });

  it("browses a pack: search, open an article as plain text, with attribution", async () => {
    mockApi(base({
      "GET /api/v1/packs/med-en/search": ({ url }: { url: URL }) => (url.searchParams.get("q") === "malaria" ? [{ path: "Malaria", title: "Malaria" }] : []),
      "GET /api/v1/packs/med-en/article": { packId: "med-en", path: "Malaria", title: "Malaria", sections: [{ heading: "", text: "Malaria is a mosquito-borne disease." }, { heading: "Prevention", text: "Bed nets reduce transmission." }] },
    }));
    renderAt("/packs");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Browse" }));
    const dlg = await screen.findByRole("dialog", { name: "Medicine and health" });
    const box = within(dlg).getByLabelText("Search this pack");
    await user.type(box, "zzz{Enter}");
    expect(await within(dlg).findByText(/No articles found for .zzz./)).toBeInTheDocument();
    await user.clear(box);
    await user.type(box, "malaria");
    await user.click(within(dlg).getByRole("button", { name: "Search" }));
    await user.click(await within(dlg).findByRole("button", { name: "Malaria" }));
    expect(await within(dlg).findByText("Malaria is a mosquito-borne disease.")).toBeInTheDocument();
    expect(within(dlg).getByRole("heading", { name: "Prevention" })).toBeInTheDocument();
    expect(within(dlg).getByText(/CC BY-SA 4.0/)).toBeInTheDocument();
    await user.click(within(dlg).getByRole("button", { name: /Results/ }));
    expect(within(dlg).getByRole("button", { name: "Malaria" })).toHaveFocus(); // back on the result it came from
  });

  it("does not say an imported pack is Wikipedia's, unless it is a Wikipedia file", async () => {
    const own = (id: string, filename: string, title: string) => ({ id, filename, title, language: "en", articles: 1, sizeBytes: 1e6, broken: false });
    const article = (title: string) => ({ path: "A", title, sections: [{ heading: "", text: "Text." }] });
    mockApi(base({
      "GET /api/v1/packs/installed": [own("local-notes", "notes.zim", "Notes"), own("local-wikipedia-en-all", "wikipedia_en_all_mini_2025-01.zim", "All")],
      "GET /api/v1/packs/local-notes/article": article("From notes"), "GET /api/v1/packs/local-wikipedia-en-all/article": article("From Wikipedia"),
    }));
    const first = renderAt("/packs?pack=local-notes&article=A");
    expect(await screen.findByRole("heading", { name: "From notes" })).toBeInTheDocument();
    expect(screen.queryByText(/Wikipedia contributors/)).not.toBeInTheDocument();
    first.unmount();
    renderAt("/packs?pack=local-wikipedia-en-all&article=A");
    expect(await screen.findByText(/Wikipedia contributors/)).toBeInTheDocument();
  });

  it("does not repeat on the page an import failure that was read in the window", async () => {
    mockApi(base({ "POST /api/v1/packs/import": { jobId: "im" }, "GET /api/v1/jobs/im/events": sseResponse([["error", { error: "Choose a .zim file." }]]) }));
    renderAt("/packs");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Import a .zim file" }));
    const win = await screen.findByRole("dialog");
    await user.type(within(win).getByLabelText("Path of the .zim file"), "/media/usb/notes.txt");
    await user.click(within(win).getByRole("button", { name: "Import pack" }));
    expect(await within(win).findByRole("alert")).toHaveTextContent("Choose a .zim file.");
    await user.click(within(win).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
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

  it("says when a cited pack is gone instead of doing nothing", async () => {
    mockApi(base());
    renderAt("/packs?pack=old-pack&article=Malaria");
    expect(await screen.findByRole("alert")).toHaveTextContent("is not on this computer any more");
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
