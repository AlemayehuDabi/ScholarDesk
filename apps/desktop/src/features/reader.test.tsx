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
const chunk = (id: string, text: string, over: Record<string, unknown> = {}) => ({ id, ordinal: 0, text, page: null, pageEnd: null, slide: null, heading: "", boxes: [], ...over });
const DOCX = DOC({ id: "w1", title: "Soil Science", mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", pages: null });
const PPTX = DOC({ id: "p1", title: "Plate Tectonics", mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation", pages: 2 });

beforeEach(async () => { vi.unstubAllGlobals(); await initI18n("en"); });

function routesFor(doc: ReturnType<typeof DOC>, chunks: unknown[], extra: Record<string, unknown> = {}) {
  return {
    [`GET /api/v1/library/${doc.id}`]: doc,
    [`GET /api/v1/library/${doc.id}/chunks`]: chunks,
    [`GET /api/v1/library/${doc.id}/annotations`]: [],
    ...extra,
  };
}

describe("reader", () => {
  it("shows a not-ready message while the document is still indexing", async () => {
    mockApi({ "GET /api/v1/library/d1": DOC({ status: "embedding" }) });
    renderAt("/reader/d1");
    expect(await screen.findByText(/still being prepared \(embedding\)/)).toBeInTheDocument();
  });

  it("opens a Word document with its headings and highlights the cited passage", async () => {
    mockApi(routesFor(DOCX, [
      chunk("a", "Soil is a mixture of minerals.", { heading: "Soil Science > Composition" }),
      chunk("b", "The topsoil horizon is rich in humus.", { heading: "Soil Science > Horizons" }),
    ]));
    renderAt("/reader/w1?hl=b");
    const cited = await screen.findByText("The topsoil horizon is rich in humus.");
    expect(cited.parentElement).toHaveAttribute("data-highlighted");
    expect(screen.getByText("Soil Science > Composition")).toBeInTheDocument();
    expect(screen.getByText("Showing the passage cited in your answer")).toBeInTheDocument();
  });

  it("pages through a slide deck: one slide at a time, with prev/next and the URL", async () => {
    mockApi(routesFor(PPTX, [
      chunk("s1", "Plate Tectonics title", { slide: 1, page: 1 }),
      chunk("s2", "Subduction forms deep ocean trenches.", { slide: 2, page: 2 }),
    ]));
    renderAt("/reader/p1?page=2&hl=s2");
    expect(await screen.findByText("Subduction forms deep ocean trenches.")).toBeInTheDocument();
    expect(screen.queryByText("Plate Tectonics title")).not.toBeInTheDocument();
    expect(screen.getByText("Slide 2 of 2")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();
    await userEvent.setup().click(screen.getByRole("button", { name: "Previous" }));
    expect(await screen.findByText("Plate Tectonics title")).toBeInTheDocument();
    expect(screen.getByTestId("where")).toHaveTextContent("page=1");
  });

  it("lists highlights as notes and can delete one", async () => {
    const mock = mockApi(routesFor(DOCX, [chunk("a", "text")], {
      "GET /api/v1/library/w1/annotations": [{ id: "an1", doc_id: "w1", page: 3, rects: [], quote: "PEP carboxylase", note: "Maize!", color: "yellow" }],
      "DELETE /api/v1/annotations/an1": { ok: true },
    }));
    renderAt("/reader/w1");
    expect(await screen.findByText("PEP carboxylase")).toBeInTheDocument();
    expect(screen.getByDisplayValue("Maize!")).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole("button", { name: "Delete highlight" }));
    await waitFor(() => expect(mock.calls.some((c) => c.method === "DELETE" && c.path === "/api/v1/annotations/an1")).toBe(true));
  });

  it("generates a summary of the whole document and of the current page", async () => {
    const mock = mockApi(routesFor(PPTX, [chunk("s1", "Slide one text", { slide: 1, page: 1 })], {
      "POST /api/v1/study/summarize": { jobId: "sum" },
      "GET /api/v1/jobs/sum/events": sseResponse([["token", { text: "A short summary." }], ["done", { result: { summary: "A short summary.", parts: 1, sampled: false } }]]),
    }));
    renderAt("/reader/p1");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("tab", { name: "Summary" }));
    await user.click(screen.getByRole("radio", { name: "Bullets" }));
    await user.click(screen.getByRole("button", { name: "This page" }));
    await user.click(screen.getByRole("button", { name: "Generate" }));
    expect(await screen.findByText("A short summary.")).toBeInTheDocument();
    expect(mock.calls.find((c) => c.path === "/api/v1/study/summarize")?.body).toMatchObject({ doc_id: "p1", style: "bullets", page_from: 1, page_to: 1 });
  });

  it("generates and shows a glossary", async () => {
    const terms = [{ term: "enzyme", definition: "A biological catalyst." }];
    let generated = false;
    mockApi(routesFor(DOCX, [chunk("a", "text")], {
      "GET /api/v1/study/glossary/w1": () => ({ terms: generated ? terms : [] }),
      "POST /api/v1/study/glossary": { jobId: "gl" },
      "GET /api/v1/jobs/gl/events": () => { generated = true; return sseResponse([["done", { result: { terms } }]]); },
    }));
    renderAt("/reader/w1");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("tab", { name: "Glossary" }));
    expect(await screen.findByText(/No glossary yet/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Generate" }));
    expect(await screen.findByText("A biological catalyst.")).toBeInTheDocument();
  });

  it("explains a selected passage in the chosen mode", async () => {
    const mock = mockApi(routesFor(DOCX, [chunk("a", "Osmosis is the diffusion of water across a membrane.")], {
      "POST /api/v1/study/explain": { jobId: "ex" },
      "GET /api/v1/jobs/ex/events": sseResponse([["done", { result: { explanation: "Water moves toward saltier areas." } }]]),
    }));
    renderAt("/reader/w1");
    const para = await screen.findByText("Osmosis is the diffusion of water across a membrane.");
    const range = document.createRange();
    range.selectNodeContents(para);
    window.getSelection()!.removeAllRanges();
    window.getSelection()!.addRange(range);
    await act(async () => { fireEvent.mouseUp(para); });
    const toolbar = await screen.findByRole("toolbar");
    await userEvent.setup().click(within(toolbar).getByRole("button", { name: "Explain this" }));
    expect(await screen.findByText("Water moves toward saltier areas.")).toBeInTheDocument();
    expect(mock.calls.find((c) => c.path === "/api/v1/study/explain")?.body).toEqual({ text: "Osmosis is the diffusion of water across a membrane.", mode: "simpler" });
    await userEvent.setup().click(screen.getByRole("radio", { name: "Analogy" }));
    await waitFor(() => expect(mock.calls.filter((c) => c.path === "/api/v1/study/explain").at(-1)?.body).toMatchObject({ mode: "analogy" }));
  });
});
