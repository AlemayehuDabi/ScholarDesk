import { pickOption } from "@/test/select";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppRoutes } from "@/app/App";
import { initI18n } from "@/lib/i18n";
import { DOC, mockApi, sseResponse, type Mock } from "@/test/mockApi";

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

const DEFAULT_COLUMNS = [{ key: "question", label: "Research question" }, { key: "method", label: "Method" }];
const DOCS = [DOC({ id: "d1", title: "Malaria trial" }), DOC({ id: "d2", title: "Bed nets study" }), DOC({ id: "d3", title: "Still indexing", status: "embedding" })];
const MATRIX = {
  id: "m1", name: "Malaria", createdAt: "2026-12-10T10:00:00Z", columns: DEFAULT_COLUMNS,
  rows: [
    { docId: "d1", title: "Malaria trial", authors: "A. Okafor", year: 2021, cells: { question: { text: "Does it work?", page: 1 }, method: { text: "Not reported", page: null } } },
    { docId: "d2", title: "Bed nets study", authors: "", year: null, cells: {}, error: "model failed" },
  ],
};
const base = (extra: Record<string, unknown> = {}) => ({
  "GET /api/v1/library": DOCS, "GET /api/v1/research/matrix/defaults": DEFAULT_COLUMNS, "GET /api/v1/research/matrices": [],
  "GET /api/v1/online/status": { enabled: false, providers: [], pending: 0, contactEmailSet: false }, ...extra,
});
const posts = (m: Mock, path: string) => m.calls.filter((c) => c.method === "POST" && c.path === path);

describe("research: literature matrix", () => {
  it("builds a matrix from the chosen ready papers and shows cells with their pages", async () => {
    let built = false;
    const mock = mockApi(base({
      "POST /api/v1/research/matrix": () => { built = true; return { jobId: "mx" }; },
      "GET /api/v1/research/matrices": () => (built ? [{ id: "m1", name: "Malaria", rows: 2, createdAt: "2026-12-10T10:00:00Z" }] : []),
      "GET /api/v1/jobs/mx/events": sseResponse([["progress", { progress: 0.5, message: "Paper 1 of 2" }], ["done", { result: { matrixId: "m1", rows: 2, failed: 1 } }]]),
      "GET /api/v1/research/matrices/m1": MATRIX,
    }));
    renderAt("/research");
    const user = userEvent.setup();
    const list = await screen.findByRole("list", { name: "Papers" });
    expect(within(list).queryByText("Still indexing")).not.toBeInTheDocument(); // only papers that are ready
    await user.click(within(list).getByRole("checkbox", { name: "Malaria trial" }));
    await user.click(within(list).getByRole("checkbox", { name: "Bed nets study" }));
    await user.type(screen.getByLabelText("Matrix name"), "Malaria");
    await user.click(screen.getByRole("button", { name: "Build matrix (2 papers)" }));
    const table = await screen.findByRole("table", { name: "Malaria" });
    expect(posts(mock, "/api/v1/research/matrix")[0]!.body).toMatchObject({ name: "Malaria", doc_ids: ["d1", "d2"], columns: DEFAULT_COLUMNS });
    expect(within(table).getByText("Does it work?")).toBeInTheDocument();
    expect(within(table).getByText("p. 1")).toBeInTheDocument(); // every cell points at a page
    expect(within(table).getByRole("alert")).toHaveTextContent("This paper could not be summarised: model failed"); // a failed row is explained, not hidden
  });

  it("lets the user add and remove columns before building", async () => {
    const mock = mockApi(base({ "POST /api/v1/research/matrix": { jobId: "mx" }, "GET /api/v1/jobs/mx/events": sseResponse([["done", { result: { matrixId: "m1", rows: 1, failed: 0 } }]]), "GET /api/v1/research/matrices/m1": MATRIX }));
    renderAt("/research");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Remove column Method" }));
    await user.type(screen.getByLabelText("New column"), "Dose");
    await user.click(screen.getByRole("button", { name: "Add column" }));
    await user.click(within(await screen.findByRole("list", { name: "Papers" })).getByRole("checkbox", { name: "Malaria trial" }));
    await user.click(screen.getByRole("button", { name: /Build matrix/ }));
    await waitFor(() => expect(posts(mock, "/api/v1/research/matrix").length).toBe(1));
    expect((posts(mock, "/api/v1/research/matrix")[0]!.body as { columns: unknown[] }).columns).toEqual([{ key: "question", label: "Research question" }, { key: "dose", label: "Dose" }]);
  });

  it("edits a cell by hand and redoes a row", async () => {
    const mock = mockApi(base({
      "GET /api/v1/research/matrices": [{ id: "m1", name: "Malaria", rows: 2, createdAt: "2026-12-10T10:00:00Z" }], "GET /api/v1/research/matrices/m1": MATRIX,
      "PUT /api/v1/research/matrices/m1/cell": MATRIX, "POST /api/v1/research/matrices/m1/rows/d2/regenerate": { jobId: "rr" }, "GET /api/v1/jobs/rr/events": sseResponse([["done", { result: {} }]]),
    }));
    renderAt("/research");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Edit: Research question" }));
    const box = await screen.findByRole("textbox", { name: "Edit: Research question" });
    await user.clear(box);
    await user.type(box, "Does the vaccine work in infants?");
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(mock.calls.find((c) => c.method === "PUT")?.body).toEqual({ doc_id: "d1", key: "question", text: "Does the vaccine work in infants?" }));
    await user.click(screen.getByRole("button", { name: "Redo the row for Bed nets study" }));
    await waitFor(() => expect(posts(mock, "/api/v1/research/matrices/m1/rows/d2/regenerate").length).toBe(1));
  });

  it("exports to CSV or Excel through the save flow", async () => {
    const created = vi.fn(() => "blob:x");
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: created, revokeObjectURL: vi.fn() }));
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    const mock = mockApi(base({
      "GET /api/v1/research/matrices": [{ id: "m1", name: "Malaria", rows: 2, createdAt: "2026-12-10T10:00:00Z" }], "GET /api/v1/research/matrices/m1": MATRIX,
      "POST /api/v1/research/matrices/m1/export-file": { file: "Malaria.xlsx", filename: "Malaria.xlsx", bytes: 5000, format: "xlsx" },
      "GET /api/v1/exports/Malaria.xlsx": new Response("PK", { status: 200 }),
    }));
    renderAt("/research");
    await userEvent.setup().click(await screen.findByRole("button", { name: "Export Excel" }));
    expect(await screen.findByText("Saved: Malaria.xlsx")).toBeInTheDocument();
    expect(posts(mock, "/api/v1/research/matrices/m1/export-file")[0]!.body).toEqual({ format: "xlsx" });
    expect(created).toHaveBeenCalledTimes(1);
  });
});

describe("research: paper tools", () => {
  const TABLES = { tables: [{ page: 2, index: 0, header: ["Group", "Cases"], rows: [["Vaccine", "31"], ["Control", "70"]] }] };
  it("finds tables in a PDF and saves one as CSV", async () => {
    const mock = mockApi(base({
      "POST /api/v1/library/d1/tables/extract": { jobId: "tb" }, "GET /api/v1/jobs/tb/events": sseResponse([["done", { result: TABLES }]]),
      "POST /api/v1/library/d1/tables/2/0/export-file": { file: "table-p2-1.csv", filename: "table-p2-1.csv", bytes: 30, format: "csv" }, "GET /api/v1/exports/table-p2-1.csv": new Response("Group,Cases", { status: 200 }),
      "GET /api/v1/research/references": [],
    }));
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:x", revokeObjectURL: vi.fn() }));
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    renderAt("/research");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("tab", { name: "Paper tools" }));
    await pickOption(user, await screen.findByLabelText("Choose a paper"), "d1");
    await user.click(screen.getByRole("button", { name: "Find tables" }));
    expect(await screen.findByText("2 rows × 2 columns")).toBeInTheDocument();
    expect(screen.getByText("Vaccine")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Save CSV" }));
    expect(await screen.findByText("Saved: table-p2-1.csv")).toBeInTheDocument();
    expect(posts(mock, "/api/v1/library/d1/tables/extract").length).toBe(1);
  });

  it("explains that tables need a PDF", async () => {
    mockApi(base({ "GET /api/v1/library": [DOC({ id: "w1", title: "Notes", mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" })], "GET /api/v1/research/references": [] }));
    renderAt("/research");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("tab", { name: "Paper tools" }));
    await pickOption(user, await screen.findByLabelText("Choose a paper"), "w1");
    expect(screen.getByText("Table extraction works on PDF files.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Find tables" })).toBeDisabled();
  });

  it("extracts references, marks the ones already in the library and exports BibTeX", async () => {
    const REFS = [
      { id: "r1", csl: { title: "Malaria vaccine efficacy", author: [{ family: "Okafor", given: "A." }], issued: { "date-parts": [[2021]] }, DOI: "10.1000/mal.1", "container-title": "The Lancet" }, sourceDocId: "d1", raw: "x", libraryDocId: "d2" },
      { id: "r2", csl: { title: "Bed nets and malaria control", author: [{ family: "Chen" }] }, sourceDocId: "d1", raw: "y", libraryDocId: null },
    ];
    const mock = mockApi(base({
      "GET /api/v1/online/status": { enabled: true, providers: [], pending: 0, contactEmailSet: false },
      "POST /api/v1/research/references/extract": { jobId: "rf" }, "GET /api/v1/jobs/rf/events": sseResponse([["done", { result: { found: 2, added: 2, duplicates: 0, failed: 0 } }]]),
      "GET /api/v1/research/references": REFS, "POST /api/v1/online/queue": { id: "q1" },
      "POST /api/v1/research/references/export-file": { file: "references.bib", filename: "references.bib", bytes: 100, format: "bib" }, "GET /api/v1/exports/references.bib": new Response("@article{}", { status: 200 }),
    }));
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:x", revokeObjectURL: vi.fn() }));
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    renderAt("/research");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("tab", { name: "Paper tools" }));
    await pickOption(user, await screen.findByLabelText("Choose a paper"), "d1");
    await user.click(screen.getByRole("button", { name: "Extract references" }));
    expect(await screen.findByText("2 added, 0 already there, 0 could not be read.")).toBeInTheDocument();
    const list = await screen.findByRole("list", { name: "References" });
    expect(within(list).getByText("Okafor · 2021 · The Lancet")).toBeInTheDocument();
    expect(within(list).getAllByText("In your library").length).toBe(1); // only the first is already there
    await user.click(within(list).getByRole("button", { name: "Find online later" }));
    await waitFor(() => expect(posts(mock, "/api/v1/online/queue")[0]!.body).toMatchObject({ kind: "search", payload: { query: "Bed nets and malaria control" } }));
    await user.click(screen.getByRole("button", { name: "Export BibTeX" }));
    expect(await screen.findByText("Saved: references.bib")).toBeInTheDocument();
    expect(mock.calls.find((c) => c.path === "/api/v1/research/references/export-file")?.body).toEqual({ format: "bibtex" });
  });

  it("compares several papers: needs two, streams a cited summary", async () => {
    const mock = mockApi(base({
      "POST /api/v1/research/synthesis": { jobId: "sy" },
      "GET /api/v1/jobs/sy/events": sseResponse([["token", { text: "Both " }], ["done", { result: { text: "Both papers find a benefit [1][2].", citations: [{ n: 1, docId: "d1", title: "Malaria trial", label: "p. 1", page: 1 }, { n: 2, docId: "d2", title: "Bed nets study", label: "p. 3", page: 3 }] } }]]),
    }));
    renderAt("/research");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("tab", { name: "Paper tools" }));
    const run = await screen.findByRole("button", { name: "Compare" });
    expect(run).toBeDisabled();
    const picker = screen.getByRole("list", { name: "Papers to compare" });
    await user.click(within(picker).getByRole("checkbox", { name: "Malaria trial" }));
    expect(run).toBeDisabled();
    expect(screen.getByText("Choose at least two papers.")).toBeInTheDocument();
    await user.click(within(picker).getByRole("checkbox", { name: "Bed nets study" }));
    await user.type(screen.getByLabelText("Optional question to focus on"), "Does it work?");
    await user.click(run);
    expect(await screen.findByText("Both papers find a benefit [1][2].")).toBeInTheDocument();
    expect(posts(mock, "/api/v1/research/synthesis")[0]!.body).toEqual({ doc_ids: ["d1", "d2"], question: "Does it work?" });
    expect(within(screen.getByRole("list", { name: "Sources" })).getByText(/\[2\] Bed nets study — p\. 3/)).toBeInTheDocument();
  });
});

describe("research: online", () => {
  const PROVIDERS = [{ key: "openalex", label: "OpenAlex", needsKey: false }, { key: "arxiv", label: "arXiv", needsKey: false }];
  const PAPER = { id: "openalex:W1", title: "Malaria vaccine efficacy in children", authors: ["Ada Okafor", "Ben Mwangi", "C. D", "E. F"], year: 2021, venue: "The Lancet", doi: "10.1000/mal.1", abstract: "Vaccines reduce malaria cases.", url: "https://doi.org/10.1000/mal.1", pdf_url: "https://oa/x.pdf", source: "openalex", sources: ["openalex", "crossref"], cited_by: 4, csl: { title: "Malaria vaccine efficacy in children", DOI: "10.1000/mal.1" } };

  it("is clearly off by default and sends nothing", async () => {
    const mock = mockApi(base());
    renderAt("/research");
    await userEvent.setup().click(await screen.findByRole("tab", { name: "Find papers" }));
    expect(await screen.findByText("Online research is off")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open Settings" })).toHaveAttribute("href", "/settings");
    expect(screen.queryByLabelText("Search papers")).not.toBeInTheDocument();
    expect(mock.calls.some((c) => c.path.startsWith("/api/v1/online/") && c.path !== "/api/v1/online/status")).toBe(false); // not a single online request
  });

  it("searches chosen databases, shows results with open-access marks, and adds one to the library", async () => {
    const mock = mockApi(base({
      "GET /api/v1/online/status": { enabled: true, providers: PROVIDERS, pending: 0, contactEmailSet: false },
      "POST /api/v1/online/search": { papers: [PAPER], errors: { arxiv: "Could not reach arXiv." } },
      "POST /api/v1/online/fetch": { jobId: "ft" }, "GET /api/v1/jobs/ft/events": sseResponse([["done", { result: { docId: "new1", jobId: null, duplicate: false } }]]),
      "POST /api/v1/online/queue": { id: "q1" }, "POST /api/v1/research/references": { id: "ref1" },
    }));
    renderAt("/research");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("tab", { name: "Find papers" }));
    expect(await screen.findByText(/Only your search words are sent/)).toBeInTheDocument();
    await user.click(screen.getByRole("checkbox", { name: "arXiv" })); // switch one database off
    await user.type(screen.getByLabelText("Search papers"), "malaria vaccine");
    await user.click(screen.getByRole("button", { name: "Search" }));
    const card = (await screen.findByText("Malaria vaccine efficacy in children")).closest("li")!;
    expect(posts(mock, "/api/v1/online/search")[0]!.body).toEqual({ query: "malaria vaccine", providers: ["openalex"], limit: 10 });
    expect(within(card).getByText("Free to read")).toBeInTheDocument();
    expect(within(card).getByText(/Ada Okafor, Ben Mwangi, C\. D et al\./)).toBeInTheDocument();
    expect(screen.getByText("Could not reach arXiv.")).toBeInTheDocument();
    await user.click(within(card).getByRole("button", { name: "Add to library" }));
    expect(await within(card).findByRole("button", { name: "In your library" })).toBeDisabled();
    expect(posts(mock, "/api/v1/online/fetch")[0]!.body).toMatchObject({ paper: { id: "openalex:W1", pdf_url: "https://oa/x.pdf" } });
    await user.click(within(card).getByRole("button", { name: "Download later" }));
    expect(await within(card).findByRole("button", { name: "Queued" })).toBeDisabled();
    await user.click(within(card).getByRole("button", { name: "Keep as reference" }));
    await waitFor(() => expect(posts(mock, "/api/v1/research/references")[0]!.body).toMatchObject({ csl: { DOI: "10.1000/mal.1" } }));
  });

  it("shows why an add failed (no free copy) instead of failing silently", async () => {
    mockApi(base({
      "GET /api/v1/online/status": { enabled: true, providers: PROVIDERS, pending: 0, contactEmailSet: false },
      "POST /api/v1/online/search": { papers: [{ ...PAPER, pdf_url: null }], errors: {} },
      "POST /api/v1/online/fetch": { jobId: "ft" }, "GET /api/v1/jobs/ft/events": sseResponse([["error", { error: "No free (open-access) copy of this paper was found." }]]),
    }));
    renderAt("/research");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("tab", { name: "Find papers" }));
    await user.type(await screen.findByLabelText("Search papers"), "malaria");
    await user.click(screen.getByRole("button", { name: "Search" }));
    await user.click(await screen.findByRole("button", { name: "Add to library" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("No free (open-access) copy");
  });

  it("looks up a DOI", async () => {
    const mock = mockApi(base({
      "GET /api/v1/online/status": { enabled: true, providers: PROVIDERS, pending: 0, contactEmailSet: false },
      "POST /api/v1/online/lookup": { paper: PAPER, csl: { title: PAPER.title } },
    }));
    renderAt("/research");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("tab", { name: "Find papers" }));
    await user.type(await screen.findByLabelText("DOI"), "10.1000/mal.1");
    await user.click(screen.getByRole("button", { name: "Look up" }));
    expect(await screen.findByText("Malaria vaccine efficacy in children")).toBeInTheDocument();
    expect(posts(mock, "/api/v1/online/lookup")[0]!.body).toEqual({ doi: "10.1000/mal.1", title: null });
  });

  it("the queue runs waiting items by itself, shows results and offline status", async () => {
    const items = [
      { id: "q1", kind: "search", payload: { query: "malaria" }, status: "pending", error: null, result: null, attempts: 0, createdAt: "1" },
      { id: "q2", kind: "download", payload: { paper: { title: "Some paper" } }, status: "error", error: "No free (open-access) copy of this paper was found.", result: null, attempts: 1, createdAt: "2" },
      { id: "q3", kind: "search", payload: { query: "old search" }, status: "done", error: null, result: { papers: [PAPER], errors: {} }, attempts: 1, createdAt: "0" },
    ];
    const mock = mockApi(base({
      "GET /api/v1/online/status": { enabled: true, providers: PROVIDERS, pending: 1, contactEmailSet: false }, "GET /api/v1/online/queue": items,
      "POST /api/v1/online/queue/run": { jobId: "qr" }, "GET /api/v1/jobs/qr/events": sseResponse([["done", { result: { done: 0, failed: 0, offline: true, remaining: 1 } }]]),
      "DELETE /api/v1/online/queue/q2": { ok: true },
    }));
    renderAt("/research");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("tab", { name: "Fetch queue" }));
    await waitFor(() => expect(posts(mock, "/api/v1/online/queue/run").length).toBe(1)); // started on its own
    expect(await screen.findByText("No connection. 1 item(s) are still waiting and will run when you are online.")).toBeInTheDocument();
    expect(screen.getByText("Search: malaria")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("No free (open-access) copy");
    await user.click(screen.getByText("1 results"));
    expect(screen.getByText("Malaria vaccine efficacy in children")).toBeInTheDocument();
    await user.click(screen.getAllByRole("button", { name: "Remove from the queue" })[1]!);
    await waitFor(() => expect(mock.calls.some((c) => c.method === "DELETE" && c.path === "/api/v1/online/queue/q2")).toBe(true));
  });

  it("the queue tab is closed while online research is off", async () => {
    const mock = mockApi(base());
    renderAt("/research");
    await userEvent.setup().click(await screen.findByRole("tab", { name: "Fetch queue" }));
    expect(await screen.findByRole("link", { name: "Open Settings" })).toBeInTheDocument();
    expect(mock.calls.some((c) => c.path === "/api/v1/online/queue")).toBe(false);
  });
});
