import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppRoutes } from "@/app/App";
import { initI18n } from "@/lib/i18n";
import { DOC, mockApi, sseResponse } from "@/test/mockApi";

function Where() { const l = useLocation(); return <div data-testid="where">{l.pathname + l.search}</div>; }
function renderAt(path: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <AppRoutes /><Where />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
beforeEach(async () => { vi.unstubAllGlobals(); await initI18n("en"); });

describe("library", () => {
  it("shows the empty state", async () => {
    mockApi();
    renderAt("/library");
    expect(await screen.findByText(/No documents yet/)).toBeInTheDocument();
  });

  it("offers the search model download when it is not installed", async () => {
    const mock = mockApi({
      "GET /api/v1/models/embedding": { installed: false, active_model: "hashing-v1", download_id: "e", size_bytes: 135e6, license: "MIT" },
      "POST /api/v1/models/embedding/download": { jobId: "emb" },
      "GET /api/v1/jobs/emb/events": sseResponse([["progress", { progress: 0.5, message: "half" }], ["done", { result: { model: "multilingual-e5-small-onnx" } }]]),
    });
    renderAt("/library");
    await userEvent.setup().click(await screen.findByRole("button", { name: "Download the search model" }));
    await waitFor(() => expect(mock.calls.some((c) => c.path === "/api/v1/models/embedding/download")).toBe(true));
  });

  it("lists documents with status, errors, warnings and actions", async () => {
    mockApi({
      "GET /api/v1/library": [
        DOC({ title: "Biology", warnings: ["page 3 has no text and needs OCR"] }),
        DOC({ id: "d2", title: "Broken", status: "error", error: "This file could not be read." }),
        DOC({ id: "d3", title: "Slides", status: "embedding" }),
      ],
    });
    renderAt("/library");
    expect(await within(await screen.findByRole("main")).findByRole("link", { name: "Biology" })).toHaveAttribute("href", "/reader/d1");
    expect(screen.getByText(/needs OCR/)).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("This file could not be read.");
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
    expect(screen.getByRole("progressbar", { name: "Indexing" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Slides" })).not.toBeInTheDocument(); // not ready: cannot open yet
    const row = within(screen.getByRole("main")).getByRole("link", { name: "Biology" }).closest("li")!;
    await userEvent.setup().click(within(row).getByRole("button", { name: "Ask" }));
    expect(screen.getByTestId("where")).toHaveTextContent("/chat?mode=qa&doc=d1");
  });

  it("uploads a file as multipart and follows the ingest job", async () => {
    const mock = mockApi({
      "POST /api/v1/library/upload": { docId: "d9", jobId: "ing", duplicate: false },
      "GET /api/v1/jobs/ing/events": sseResponse([["progress", { progress: 0.4, message: "Reading page 4 of 10" }], ["done", { result: {} }]]),
    });
    renderAt("/library");
    const input = (await screen.findByLabelText("Add documents")) as HTMLInputElement;
    const file = new File(["%PDF-1.4"], "notes.pdf", { type: "application/pdf" });
    await act(async () => { fireEvent.change(input, { target: { files: [file] } }); });
    await waitFor(() => expect(mock.calls.some((c) => c.method === "POST" && c.path === "/api/v1/library/upload")).toBe(true));
    await waitFor(() => expect(mock.calls.some((c) => c.path === "/api/v1/jobs/ing/events")).toBe(true));
  });

  it("says when a file was already in the library and shows server errors for unsupported types", async () => {
    mockApi({ "POST /api/v1/library/upload": () => new Response(JSON.stringify({ docId: "d1", jobId: null, duplicate: true }), { status: 200, headers: { "content-type": "application/json" } }) });
    renderAt("/library");
    const input = (await screen.findByLabelText("Add documents")) as HTMLInputElement;
    await act(async () => { fireEvent.change(input, { target: { files: [new File(["x"], "a.pdf")] } }); });
    expect(await screen.findByText("a.pdf is already in your library.")).toBeInTheDocument();
    const mock2 = mockApi({ "POST /api/v1/library/upload": () => new Response(JSON.stringify({ detail: "Files of type '.xyz' are not supported." }), { status: 415, headers: { "content-type": "application/json" } }) });
    expect(mock2).toBeTruthy();
    await act(async () => { fireEvent.change(input, { target: { files: [new File(["x"], "a.xyz")] } }); });
    expect(await screen.findByText(/not supported/)).toBeInTheDocument();
  });

  it("deletes a document after confirmation", async () => {
    const mock = mockApi({ "GET /api/v1/library": [DOC()], "DELETE /api/v1/library/d1": { ok: true } });
    vi.spyOn(window, "confirm").mockReturnValue(true);
    renderAt("/library");
    await userEvent.setup().click(await screen.findByRole("button", { name: "Delete Biology" }));
    await waitFor(() => expect(mock.calls.some((c) => c.method === "DELETE" && c.path === "/api/v1/library/d1")).toBe(true));
  });

  it("searches across documents and links results to the exact page and passage", async () => {
    mockApi({
      "GET /api/v1/library": [DOC()],
      "GET /api/v1/library/search": { grounded: true, hits: [{ chunkId: "c7", docId: "d1", title: "Biology", page: 3, pageEnd: 3, slide: null, heading: "C4 plants", text: "C4 plants separate carbon fixation in space.", score: 0.1, boxes: [] }] },
    });
    renderAt("/library");
    await userEvent.setup().type(await screen.findByRole("searchbox", { name: "Search all your documents…" }), "C4 plants");
    const link = await screen.findByRole("link", { name: /C4 plants separate carbon fixation/ }, { timeout: 3000 });
    expect(link).toHaveAttribute("href", "/reader/d1?page=3&hl=c7");
  });

  it("creates a collection", async () => {
    const mock = mockApi({ "POST /api/v1/collections": { id: "c1", name: "Biology 101", project_id: null, doc_count: 0 } });
    renderAt("/library");
    await userEvent.setup().type(await screen.findByLabelText("Collection name"), "Biology 101{Enter}");
    await waitFor(() => expect(mock.calls.find((c) => c.path === "/api/v1/collections" && c.method === "POST")?.body).toEqual({ name: "Biology 101", project_id: null }));
  });
});
