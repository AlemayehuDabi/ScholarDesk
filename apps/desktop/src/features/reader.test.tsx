import { onlineManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, configure, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppRoutes } from "@/app/App";
import { useWork } from "@/features/library/work";
import { initI18n } from "@/lib/i18n";
import { useUi } from "@/stores/ui";
import { DOC, mockApi, sseResponse } from "@/test/mockApi";
import { flow, slideText } from "./reader/flow";
import { fitScale, layOut, pageInView, pagesNear, runs, zoomStep } from "./reader/layout";
import { placeTools } from "./reader/selection";
import type { Mark, PagesHandle, Zoom } from "./reader/PdfPages";
import type { Chunk } from "./reader/types";
import { queryDefaults } from "@/lib/query";

configure({ asyncUtilTimeout: 10000 }); // the whole app renders here; on a busy computer one second is too little

/** pdf.js draws on a canvas, which jsdom does not have: a stand-in with one page of words, told to the page like the real one. */
const pdf = vi.hoisted(() => ({ open: vi.fn(), show: vi.fn(), zoom: vi.fn() }));
vi.mock("./reader/PdfPages", async () => {
  const { useEffect, useImperativeHandle } = await import("react");
  return {
    default: function Pages({ ref, start, marks, onCount, onZoom }: { ref: React.Ref<PagesHandle>; start: React.RefObject<{ page: number; box?: number[] }>; marks: ReadonlyMap<number, Mark[]>; onCount: (n: number) => void; onZoom: (z: Zoom) => void }) {
      useImperativeHandle(ref, () => ({ show: pdf.show, zoom: pdf.zoom }), []);
      useEffect(() => { pdf.open(start.current); }, [start]);
      useEffect(() => { onCount(6); onZoom({ fitted: true, larger: true, smaller: true }); }, [onCount, onZoom]);
      return (
        <div data-page="1" data-marks={(marks.get(1) ?? []).length}>
          <div className="textLayer"><span>Chlorophyll absorbs light.</span></div>
        </div>
      );
    },
  };
});

function Where() { const l = useLocation(); return <div data-testid="where">{l.pathname + l.search}</div>; }
function renderAt(path: string, from?: string) {
  const qc = new QueryClient({ defaultOptions: { ...queryDefaults, queries: { ...queryDefaults.queries, retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={from ? [from, path] : [path]} initialIndex={from ? 1 : 0} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <AppRoutes /><Where />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
const where = () => screen.getByTestId("where").textContent!;
const chunk = (id: string, text: string, over: Partial<Chunk> = {}): Chunk => ({ id, ordinal: 0, text, page: null, pageEnd: null, slide: null, heading: "", boxes: [], ...over });
const DOCX = DOC({ id: "w1", title: "Soil Science", mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", pages: null });
const PPTX = DOC({ id: "p1", title: "Plate Tectonics", mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation", pages: 2 });
const PDF = DOC({ id: "f1", title: "Photosynthesis", pages: 6 });
const NO_MODEL = { found: true, path: "/x", running: false, model_id: null, loading: null, log_tail: "", backends: [] };
const note = (over: Record<string, unknown> = {}) => ({ id: "an1", doc_id: "f1", page: 3, rects: [[0.1, 0.2, 0.5, 0.25]], quote: "PEP carboxylase", note: "Maize!", color: "yellow", created_at: "2026-12-01T10:00:00", ...over });

function routesFor(doc: ReturnType<typeof DOC>, chunks: unknown[], extra: Record<string, unknown> = {}) {
  return {
    [`GET /api/v1/library/${doc.id}`]: doc,
    [`GET /api/v1/library/${doc.id}/chunks`]: chunks,
    [`GET /api/v1/library/${doc.id}/annotations`]: [],
    [`GET /api/v1/study/glossary/${doc.id}`]: { terms: [] },
    ...extra,
  };
}
/** Selects all of the element's words and lets the mouse go, as a person would. */
async function selectText(el: Element) {
  const range = document.createRange();
  range.selectNodeContents(el);
  window.getSelection()!.removeAllRanges();
  window.getSelection()!.addRange(range);
  await act(async () => { fireEvent.mouseUp(el); });
  return screen.findByRole("toolbar", { name: "Selected text" });
}
/** A job that goes on until it is stopped. */
const endless = () => new Response(new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode('event: token\ndata: {"text":"Water moves"}\n\n')); } }), { headers: { "content-type": "text/event-stream" } });

beforeEach(async () => {
  vi.unstubAllGlobals();
  pdf.open.mockClear(); pdf.show.mockClear(); pdf.zoom.mockClear();
  useUi.setState({ rightPanelOpen: true });
  useWork.setState({ reading: {} });
  window.getSelection()?.removeAllRanges();
  await initI18n("en");
  await import("./reader/PdfPages"); // loaded on demand by the page; its first compile is slow
});
afterEach(() => { vi.restoreAllMocks(); });

describe("reader: a document that cannot be read yet", () => {
  it("says it is being prepared, with the step the library knows", async () => {
    useWork.setState({ reading: { d1: { value: 0.4, message: "Reading page 5 of 12" } } });
    mockApi({ "GET /api/v1/library/d1": DOC({ status: "parsing" }) });
    renderAt("/reader/d1");
    expect(await screen.findByRole("heading", { name: "Getting this document ready" })).toBeInTheDocument();
    expect(screen.getByRole("progressbar", { name: "Reading page 5 of 12" })).toHaveAttribute("aria-valuenow", "40");
    expect(screen.getByRole("heading", { level: 1, name: "Biology" })).toBeInTheDocument();
  });

  it("says why a failed document could not be read, and leads to the library", async () => {
    mockApi({ "GET /api/v1/library/d1": DOC({ status: "error", error: "This file could not be read (FileDataError). It may be damaged." }) });
    renderAt("/reader/d1");
    expect(await screen.findByText(/damaged or needs a password/)).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole("button", { name: "Go to the library" }));
    await waitFor(() => expect(where()).toBe("/library"));
  });

  it("tells a deleted document from one that could not be opened", async () => {
    mockApi({});
    renderAt("/reader/gone");
    expect(await screen.findByRole("heading", { name: "This document is not in your library" })).toBeInTheDocument();
  });

  it("offers to try again when the engine does not answer", async () => {
    let up = false;
    mockApi(routesFor(DOCX, [chunk("a", "Soil is a mixture of minerals.")], {
      "GET /api/v1/library/w1": () => (up ? DOCX : new Response("{}", { status: 500 })),
    }));
    renderAt("/reader/w1");
    expect(await screen.findByRole("heading", { name: "This document could not be opened" })).toBeInTheDocument();
    up = true;
    await userEvent.setup().click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Soil is a mixture of minerals.")).toBeInTheDocument();
  });
});

describe("reader: offline", () => {
  it("still opens a document: the library is on this computer", async () => {
    mockApi(routesFor(DOCX, [chunk("a", "Soil is a mixture of minerals.")]));
    onlineManager.setOnline(false);
    try {
      renderAt("/reader/w1");
      expect(await screen.findByText("Soil is a mixture of minerals.")).toBeInTheDocument();
    } finally { onlineManager.setOnline(true); }
  });
});

describe("reader: text documents and slides", () => {
  const soil = [
    chunk("a", "Composition\nSoil is a mixture of minerals.", { heading: "Soil Science > Composition" }),
    chunk("b", "Horizons\nThe topsoil horizon is rich in humus.", { heading: "Soil Science > Horizons" }),
  ];

  it("shows each heading once, at its level, and marks the passage the address names", async () => {
    mockApi(routesFor(DOCX, soil));
    renderAt("/reader/w1?hl=b");
    const cited = await screen.findByText("The topsoil horizon is rich in humus.");
    expect(cited.closest("[data-highlighted]")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Soil Science" })).toBeInTheDocument();
    expect(screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(["Composition", "Horizons"]);
    expect(screen.queryByText(/>/)).not.toBeInTheDocument(); // no path of headings anywhere
    const scroll = vi.spyOn(Element.prototype, "scrollIntoView");
    await userEvent.setup().click(screen.getByRole("button", { name: "Show the marked passage" }));
    await waitFor(() => expect(scroll).toHaveBeenCalled());
  });

  it("says when the marked passage is gone, and lets that be put away", async () => {
    mockApi(routesFor(DOCX, soil));
    renderAt("/reader/w1?hl=zz");
    const notice = (await screen.findByText("The passage you opened is no longer in this document.")).closest<HTMLElement>('[role="status"]')!;
    expect(screen.queryByRole("button", { name: "Show the marked passage" })).not.toBeInTheDocument();
    await userEvent.setup().click(within(notice).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(where()).toBe("/reader/w1"));
  });

  it("shows one slide at a time, moved by buttons or a typed number, with the address following", async () => {
    mockApi(routesFor(PPTX, [
      chunk("s1", "Plate Tectonics\nWhy continents move", { slide: 1, page: 1, heading: "Plate Tectonics" }),
      chunk("s2", "Trenches\nSubduction forms deep ocean trenches.\nSpeaker notes: Show the map.", { slide: 2, page: 2, heading: "Trenches" }),
    ]));
    renderAt("/reader/p1?page=2&hl=s2");
    expect(await screen.findByText("Subduction forms deep ocean trenches.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Trenches" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Speaker notes" })).toHaveTextContent("Show the map.");
    expect(screen.queryByText("Why continents move")).not.toBeInTheDocument();
    const user = userEvent.setup(), field = screen.getByRole("textbox", { name: "Slide" });
    expect(field).toHaveValue("2");
    expect(screen.getByRole("button", { name: "Next slide" })).toHaveAttribute("aria-disabled", "true"); // and keeps the keyboard
    await user.click(screen.getByRole("button", { name: "Previous slide" }));
    expect(await screen.findByText("Why continents move")).toBeInTheDocument();
    expect(where()).toContain("page=1");
    await user.clear(field);
    await user.type(field, "9{Enter}"); // past the end goes to the last
    expect(await screen.findByText("Subduction forms deep ocean trenches.")).toBeInTheDocument();
    await user.clear(field);
    await user.type(field, "1{Escape}"); // left as it was
    expect(field).toHaveValue("2");
    expect(where()).toContain("page=2");
  });
});

describe("reader: highlights and notes", () => {
  it("opens a PDF at its cited page with the passage marked", async () => {
    mockApi(routesFor(PDF, [chunk("c", "Chlorophyll absorbs light.", { page: 4, boxes: [{ page: 4, box: [0.1, 0.3, 0.9, 0.35] }] })]));
    renderAt("/reader/f1?hl=c");
    await screen.findByText("Chlorophyll absorbs light."); // the pages are there
    expect(pdf.open).toHaveBeenLastCalledWith({ page: 4, box: [0.1, 0.3, 0.9, 0.35] });
    expect(screen.getByRole("textbox", { name: "Page" })).toHaveValue("4");
    await userEvent.setup().click(screen.getByRole("button", { name: "Show the marked passage" }));
    expect(pdf.show).toHaveBeenLastCalledWith(4, [0.1, 0.3, 0.9, 0.35]);
  });

  it("zooms the pages from the bar", async () => {
    mockApi(routesFor(PDF, []));
    renderAt("/reader/f1");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Zoom in" }));
    await user.click(screen.getByRole("button", { name: "Zoom out" }));
    expect(screen.getByRole("button", { name: "Fit to window" })).toHaveAttribute("aria-pressed", "true"); // already fitted
    expect(pdf.zoom.mock.calls.map(([to]) => to)).toEqual(["in", "out"]);
  });

  it("lists highlights in the order of the pages and goes to the place of one", async () => {
    mockApi(routesFor(PDF, [], { "GET /api/v1/library/f1/annotations": [note({ id: "an0", page: 2, quote: "excite electrons", note: "" }), note()] }));
    renderAt("/reader/f1");
    const list = await screen.findByRole("list", { name: "Notes" });
    expect(within(list).getAllByRole("listitem").map((li) => li.querySelector("blockquote")?.textContent)).toEqual(["excite electrons", "PEP carboxylase"]);
    await userEvent.setup().click(within(list).getByRole("button", { name: "Go to page 3: PEP carboxylase" }));
    expect(pdf.show).toHaveBeenLastCalledWith(3, [0.1, 0.2, 0.5, 0.25]);
    expect(where()).toContain("page=3");
  });

  it("saves a note while it is written and says so; a failed save can be tried again", async () => {
    let fail = true;
    const mock = mockApi(routesFor(PDF, [], {
      "GET /api/v1/library/f1/annotations": [note({ note: "" })],
      "PUT /api/v1/annotations/an1": () => (fail ? new Response("{}", { status: 500 }) : note()),
    }));
    renderAt("/reader/f1");
    const user = userEvent.setup();
    await user.type(await screen.findByRole("textbox", { name: "Note on “PEP carboxylase”" }), "Learn it");
    expect(await screen.findByText("Not saved.")).toBeInTheDocument();
    fail = false;
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Saved")).toBeInTheDocument();
    expect(mock.calls.filter((c) => c.method === "PUT").at(-1)?.body).toMatchObject({ note: "Learn it", quote: "PEP carboxylase", page: 3 });
  });

  it("keeps a note that was not saved when the panel is closed and opened again", async () => {
    let fail = true;
    const mock = mockApi(routesFor(PDF, [], {
      "GET /api/v1/library/f1/annotations": [note({ note: "" })],
      "PUT /api/v1/annotations/an1": () => (fail ? new Response("{}", { status: 500 }) : note()),
    }));
    renderAt("/reader/f1");
    const user = userEvent.setup();
    await user.type(await screen.findByRole("textbox", { name: "Note on “PEP carboxylase”" }), "Learn it");
    await user.click(screen.getByRole("button", { name: "Close" }));
    await user.click(screen.getByRole("button", { name: "Notes, summary and glossary" }));
    expect(screen.getByRole("textbox", { name: "Note on “PEP carboxylase”" })).toHaveValue("Learn it");
    expect(await screen.findByText("Not saved.")).toBeInTheDocument();
    fail = false;
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Saved")).toBeInTheDocument();
    expect(mock.calls.filter((c) => c.method === "PUT").at(-1)?.body).toMatchObject({ note: "Learn it" });
  });

  it("deletes a highlight and can bring it back with its note", async () => {
    let made = 0;
    const mock = mockApi(routesFor(PDF, [], {
      "GET /api/v1/library/f1/annotations": [note()],
      "DELETE /api/v1/annotations/an1": { ok: true },
      "POST /api/v1/library/f1/annotations": ({ body }: { body: object }) => note({ ...body, id: `new${++made}` }),
    }));
    renderAt("/reader/f1");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Delete highlight" }));
    expect(screen.getByText("Highlight deleted")).toBeInTheDocument();
    expect(screen.queryByText("PEP carboxylase")).not.toBeInTheDocument();
    expect(document.querySelector("[data-marks]")).toHaveAttribute("data-marks", "0");
    await user.click(screen.getByRole("button", { name: "Undo" }));
    expect(await screen.findByText("PEP carboxylase")).toBeInTheDocument();
    expect(mock.calls.find((c) => c.method === "POST" && c.path === "/api/v1/library/f1/annotations")?.body).toEqual({ page: 3, rects: [[0.1, 0.2, 0.5, 0.25]], quote: "PEP carboxylase", note: "Maize!", color: "yellow" });
  });

  it("puts a highlight back when it could not be deleted", async () => {
    let fail = true;
    mockApi(routesFor(PDF, [], {
      "GET /api/v1/library/f1/annotations": [note()],
      "DELETE /api/v1/annotations/an1": () => (fail ? new Response("{}", { status: 500 }) : { ok: true }),
    }));
    renderAt("/reader/f1");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Delete highlight" }));
    expect(await screen.findByText("The highlight could not be deleted.")).toBeInTheDocument();
    expect(screen.getByText("PEP carboxylase")).toBeInTheDocument();
    fail = false;
    await user.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.queryByText("PEP carboxylase")).not.toBeInTheDocument());
  });

  it("highlights the selected words, and keeps them to hand when that fails", async () => {
    let fail = true;
    const mock = mockApi(routesFor(PDF, [], {
      "POST /api/v1/library/f1/annotations": ({ body }: { body: object }) => (fail ? new Response("{}", { status: 500 }) : note({ ...body, id: "new" })),
    }));
    renderAt("/reader/f1");
    const words = await screen.findByText("Chlorophyll absorbs light.");
    vi.spyOn(words.closest("[data-page]")!, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 100, 200));
    vi.spyOn(Range.prototype, "getClientRects").mockReturnValue([new DOMRect(10, 20, 40, 10)] as unknown as DOMRectList);
    const user = userEvent.setup();
    await user.click(within(await selectText(words)).getByRole("button", { name: "Highlight" }));
    expect(await screen.findByText("The highlight was not saved.")).toBeInTheDocument();
    expect(screen.queryByRole("toolbar", { name: "Selected text" })).not.toBeInTheDocument();
    fail = false;
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Highlighted")).toBeInTheDocument();
    expect(mock.calls.filter((c) => c.method === "POST").at(-1)?.body).toEqual({ page: 1, rects: [[0.1, 0.1, 0.5, 0.15]], quote: "Chlorophyll absorbs light.", note: "", color: "yellow" });
    expect(screen.getByRole("list", { name: "Notes" })).toHaveTextContent("Chlorophyll absorbs light.");
  });

  it("keeps every highlight that was not saved until it is", async () => {
    let fail = true;
    const mock = mockApi(routesFor(PDF, [], {
      "POST /api/v1/library/f1/annotations": ({ body }: { body: object }) => (fail ? new Response("{}", { status: 500 }) : note({ ...body, id: `new${Math.random()}` })),
    }));
    renderAt("/reader/f1");
    const words = await screen.findByText("Chlorophyll absorbs light.");
    vi.spyOn(words.closest("[data-page]")!, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 100, 200));
    vi.spyOn(Range.prototype, "getClientRects").mockReturnValue([new DOMRect(10, 20, 40, 10)] as unknown as DOMRectList);
    const user = userEvent.setup(), posts = () => mock.calls.filter((c) => c.method === "POST");
    for (let n = 1; n <= 2; n++) {
      await user.click(within(await selectText(words)).getByRole("button", { name: "Highlight" }));
      await waitFor(() => expect(posts()).toHaveLength(n));
    }
    fail = false;
    await user.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(within(screen.getByRole("list", { name: "Notes" })).getAllByRole("listitem")).toHaveLength(2));
    expect(posts()).toHaveLength(4);
    expect(screen.queryByText("The highlight was not saved.")).not.toBeInTheDocument();
  });

  it("asks for the whole list again when a highlight is made before it could be loaded", async () => {
    let down = true;
    mockApi(routesFor(PDF, [], {
      "GET /api/v1/library/f1/annotations": () => (down ? new Response("{}", { status: 500 }) : [note(), note({ id: "new", quote: "Chlorophyll absorbs light." })]),
      "POST /api/v1/library/f1/annotations": () => note({ id: "new", quote: "Chlorophyll absorbs light." }),
    }));
    renderAt("/reader/f1");
    const words = await screen.findByText("Chlorophyll absorbs light.");
    vi.spyOn(words.closest("[data-page]")!, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 100, 200));
    vi.spyOn(Range.prototype, "getClientRects").mockReturnValue([new DOMRect(10, 20, 40, 10)] as unknown as DOMRectList);
    await screen.findByText("Your notes could not be loaded.", undefined, { timeout: 8000 });
    down = false;
    await userEvent.setup().click(within(await selectText(words)).getByRole("button", { name: "Highlight" }));
    expect(await screen.findByText("PEP carboxylase")).toBeInTheDocument(); // not only the new one
  });

  it("copies all highlights and notes as text", async () => {
    mockApi(routesFor(PDF, [], { "GET /api/v1/library/f1/annotations": [note()], "POST /api/v1/annotations/to-notes": { markdown: "> PEP carboxylase" } }));
    renderAt("/reader/f1");
    const user = userEvent.setup(), write = vi.spyOn(navigator.clipboard, "writeText");
    await user.click(await screen.findByRole("button", { name: "Copy all highlights and notes" }));
    expect(await screen.findByText("Copied")).toBeInTheDocument();
    expect(write).toHaveBeenCalledWith("> PEP carboxylase");
  });
});

describe("reader: asking about selected words", () => {
  const text = "Osmosis is the diffusion of water across a membrane.";

  it("explains them in the chosen way, keeps answers, and returns to the panel when closed", async () => {
    const mock = mockApi(routesFor(DOCX, [chunk("a", text)], {
      "POST /api/v1/study/explain": { jobId: "ex" },
      "GET /api/v1/jobs/ex/events": () => sseResponse([["done", { result: { explanation: "Water moves toward saltier areas." } }]]),
    }));
    renderAt("/reader/w1");
    const user = userEvent.setup(), asked = () => mock.calls.filter((c) => c.path === "/api/v1/study/explain").map((c) => (c.body as { mode: string }).mode);
    await user.click(await screen.findByRole("radio", { name: "Bullets" })); // a choice made in the panel before
    await user.click(within(await selectText(await screen.findByText(text))).getByRole("button", { name: "Explain" }));
    expect(await screen.findByText("Water moves toward saltier areas.")).toBeInTheDocument();
    expect(mock.calls.find((c) => c.path === "/api/v1/study/explain")?.body).toEqual({ text, mode: "simpler" });
    await user.click(screen.getByRole("radio", { name: "Analogy" }));
    await waitFor(() => expect(asked()).toEqual(["simpler", "analogy"]));
    await user.click(screen.getByRole("radio", { name: "Simpler" })); // had already: not asked again
    expect(await screen.findByText("Water moves toward saltier areas.")).toBeInTheDocument();
    expect(asked()).toEqual(["simpler", "analogy"]);
    await user.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.getByRole("complementary", { name: "Reading aids" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Bullets" })).toBeChecked(); // still chosen
  });

  it("keeps the answer while the panel is closed, and an Undo while it shows one", async () => {
    const mock = mockApi(routesFor(PDF, [], {
      "GET /api/v1/library/f1/annotations": [note()],
      "DELETE /api/v1/annotations/an1": { ok: true },
      "POST /api/v1/study/explain": { jobId: "ex" },
      "GET /api/v1/jobs/ex/events": () => sseResponse([["done", { result: { explanation: "Green pigment takes in light." } }]]),
    }));
    renderAt("/reader/f1");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Delete highlight" }));
    await user.click(within(await selectText(screen.getByText("Chlorophyll absorbs light."))).getByRole("button", { name: "Explain" }));
    expect(await screen.findByText("Green pigment takes in light.")).toBeInTheDocument();
    const opener = screen.getByRole("button", { name: "Notes, summary and glossary" });
    await user.click(opener);
    expect(screen.queryByRole("complementary")).not.toBeInTheDocument();
    await user.click(opener);
    expect(screen.getByText("Green pigment takes in light.")).toBeVisible();
    expect(mock.calls.filter((c) => c.path === "/api/v1/study/explain")).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.getByRole("button", { name: "Undo" })).toBeInTheDocument();
  });

  it("leaves the keyboard on the choice when the next answer starts", async () => {
    let runs = 0;
    mockApi(routesFor(DOCX, [chunk("a", text)], {
      "POST /api/v1/study/explain": { jobId: "ex" },
      "GET /api/v1/jobs/ex/events": () => (++runs === 2 ? sseResponse([["done", { result: { explanation: "Done." } }]]) : endless()),
      "POST /api/v1/jobs/ex/cancel": { ok: true },
    }));
    renderAt("/reader/w1");
    const user = userEvent.setup();
    await user.click(within(await selectText(await screen.findByText(text))).getByRole("button", { name: "Explain" }));
    await user.click(await screen.findByRole("button", { name: "Stop" }));
    await user.click(screen.getByRole("button", { name: "Start again" }));
    await screen.findByText("Done."); // the button that had the keyboard is gone
    const radio = screen.getByRole("radio", { name: "Simpler" });
    act(() => radio.focus());
    await user.keyboard("{ArrowRight}");
    await screen.findByRole("button", { name: "Stop" });
    expect(screen.getByRole("radio", { name: "Example" })).toHaveFocus();
  });

  it("goes back to where the person came from, also after turning the page", async () => {
    mockApi(routesFor(DOCX, [chunk("a", text)]));
    renderAt("/reader/w1", "/library?from=quiz");
    await screen.findByText(text);
    expect(screen.queryByRole("link", { name: "Back to library" })).not.toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole("button", { name: "Back" }));
    await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent("/library?from=quiz"));
  });

  it("stops what is being written when the document is left", async () => {
    const mock = mockApi(routesFor(DOCX, [chunk("a", text)], {
      "POST /api/v1/study/explain": { jobId: "ex" },
      "GET /api/v1/jobs/ex/events": endless,
      "POST /api/v1/jobs/ex/cancel": { ok: true },
    }));
    renderAt("/reader/w1");
    const user = userEvent.setup();
    await user.click(within(await selectText(await screen.findByText(text))).getByRole("button", { name: "Explain" }));
    await screen.findByText("Water moves");
    await user.click(screen.getByRole("link", { name: "Back to library" }));
    await waitFor(() => expect(mock.calls.some((c) => c.path === "/api/v1/jobs/ex/cancel")).toBe(true));
  });

  it("can be stopped and started again", async () => {
    const mock = mockApi(routesFor(DOCX, [chunk("a", text)], {
      "POST /api/v1/study/explain": { jobId: "ex" },
      "GET /api/v1/jobs/ex/events": endless,
      "POST /api/v1/jobs/ex/cancel": { ok: true },
    }));
    renderAt("/reader/w1");
    const user = userEvent.setup();
    await user.click(within(await selectText(await screen.findByText(text))).getByRole("button", { name: "Explain" }));
    expect(await screen.findByText("Water moves")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Stop" }));
    expect(screen.getByText("Stopped")).toBeInTheDocument();
    await waitFor(() => expect(mock.calls.some((c) => c.path === "/api/v1/jobs/ex/cancel")).toBe(true));
    expect(screen.getByRole("button", { name: "Start again" })).toBeInTheDocument();
  });

  it("asks for a model instead of failing when there is none", async () => {
    const mock = mockApi(routesFor(DOCX, [chunk("a", text)], { "GET /api/v1/models/engine": NO_MODEL }));
    renderAt("/reader/w1");
    const shown = async () => (await screen.findAllByText(/Choose a model to get explanations/)).filter((e) => !e.closest("[hidden]"));
    expect(await shown()).toHaveLength(1);
    await userEvent.setup().click(within(await selectText(await screen.findByText(text))).getByRole("button", { name: "Explain" }));
    expect(await shown()).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Choose a model" })).toBeInTheDocument();
    expect(mock.calls.some((c) => c.path === "/api/v1/study/explain")).toBe(false);
  });

  it("offers a summary for words too long to explain", async () => {
    const long = "membrane ".repeat(500).trim();
    const mock = mockApi(routesFor(DOCX, [chunk("a", long)], {
      "POST /api/v1/study/summarize": { jobId: "sum" },
      "GET /api/v1/jobs/sum/events": () => sseResponse([["done", { result: { summary: "About membranes." } }]]),
    }));
    renderAt("/reader/w1");
    const user = userEvent.setup();
    await user.click(within(await selectText(await screen.findByText(long))).getByRole("button", { name: "Explain" }));
    expect(screen.getByText(/too long to explain/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Summarize it" }));
    expect(await screen.findByText("About membranes.")).toBeInTheDocument();
    expect(mock.calls.find((c) => c.path === "/api/v1/study/summarize")?.body).toMatchObject({ text: long, style: "short", doc_id: null });
    expect(mock.calls.some((c) => c.path === "/api/v1/study/explain")).toBe(false);
  });
});

describe("reader: words too long to summarize", () => {
  it("says so instead of failing", async () => {
    const long = "membrane ".repeat(7000).trim();
    const mock = mockApi(routesFor(DOCX, [chunk("a", long)]));
    renderAt("/reader/w1");
    await userEvent.setup().click(within(await selectText(await screen.findByText(long))).getByRole("button", { name: "Summarize" }));
    expect(screen.getByText(/too long to summarize/)).toBeInTheDocument();
    expect(mock.calls.some((c) => c.path === "/api/v1/study/summarize")).toBe(false);
  });
});

describe("reader: summary and glossary", () => {
  const slides = [chunk("s1", "Slide one text", { slide: 1, page: 1 })];

  it("summarizes the slide in view or the whole document at the chosen length", async () => {
    let sampled = false;
    const mock = mockApi(routesFor(PPTX, slides, {
      "POST /api/v1/study/summarize": { jobId: "sum" },
      "GET /api/v1/jobs/sum/events": () => sseResponse([["done", { result: { summary: "A short summary.", sampled } }]]),
    }));
    renderAt("/reader/p1");
    const user = userEvent.setup(), sent = () => mock.calls.filter((c) => c.path === "/api/v1/study/summarize").at(-1)?.body;
    await user.click(await screen.findByRole("radio", { name: "Bullets" }));
    await user.click(screen.getByRole("button", { name: "Summarize slide 1" }));
    expect(await screen.findByText("A short summary.")).toBeInTheDocument();
    expect(sent()).toMatchObject({ doc_id: "p1", style: "bullets", page_from: 1, page_to: 1 });
    expect(screen.getByRole("heading", { name: "Slide 1" })).toBeInTheDocument();
    sampled = true;
    await user.click(screen.getByRole("button", { name: "Summarize the document" }));
    expect(await screen.findByText(/too long to read in full/)).toBeInTheDocument();
    expect(sent()).toMatchObject({ doc_id: "p1", page_from: null, page_to: null });
    expect(screen.getByRole("heading", { name: "Whole document" })).toBeInTheDocument();
  });

  it("says why a summary failed and tries the same again", async () => {
    let fail = true;
    const mock = mockApi(routesFor(PPTX, slides, {
      "POST /api/v1/study/summarize": { jobId: "sum" },
      "GET /api/v1/jobs/sum/events": () => sseResponse(fail ? [["error", { error: "The model ran out of memory.", cancelled: false }]] : [["done", { result: { summary: "Now it worked." } }]]),
    }));
    renderAt("/reader/p1");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Summarize slide 1" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("This did not work. The model ran out of memory.");
    fail = false;
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Now it worked.")).toBeInTheDocument();
    expect(mock.calls.filter((c) => c.path === "/api/v1/study/summarize").map((c) => (c.body as { page_from: number }).page_from)).toEqual([1, 1]);
  });

  it("tries the same summary again after the panel was closed", async () => {
    let fail = true;
    const mock = mockApi(routesFor(PPTX, slides, {
      "POST /api/v1/study/summarize": { jobId: "sum" },
      "GET /api/v1/jobs/sum/events": () => sseResponse(fail ? [["error", { error: "Out of memory.", cancelled: false }]] : [["done", { result: { summary: "Now it worked." } }]]),
    }));
    renderAt("/reader/p1");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Summarize slide 1" }));
    await screen.findByRole("alert");
    await user.click(screen.getByRole("button", { name: "Close" }));
    await user.click(screen.getByRole("button", { name: "Notes, summary and glossary" }));
    fail = false;
    await user.click(await screen.findByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Now it worked.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Slide 1" })).toBeInTheDocument();
    expect(mock.calls.filter((c) => c.path === "/api/v1/study/summarize").map((c) => (c.body as { page_from: number }).page_from)).toEqual([1, 1]);
  });

  it("makes a glossary and shows its terms", async () => {
    const terms = [{ term: "enzyme", definition: "A biological catalyst." }];
    let generated = false;
    mockApi(routesFor(DOCX, [chunk("a", "text")], {
      "GET /api/v1/study/glossary/w1": () => ({ terms: generated ? terms : [] }),
      "POST /api/v1/study/glossary": { jobId: "gl" },
      "GET /api/v1/jobs/gl/events": () => { generated = true; return sseResponse([["done", { result: { terms } }]]); },
    }));
    renderAt("/reader/w1");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("radio", { name: "Glossary" }));
    await user.click(await screen.findByRole("button", { name: "Make a glossary" }));
    expect(await screen.findByText("A biological catalyst.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Make it again" })).toBeInTheDocument();
  });
});

describe("reader: the keyboard", () => {
  it("selects words with Shift and the arrows; plain arrows move only a selection made so", async () => {
    mockApi(routesFor(DOCX, [chunk("a", "Soil is a mixture of minerals.")]));
    renderAt("/reader/w1");
    await screen.findByText("Soil is a mixture of minerals.");
    const desk = screen.getByRole("region", { name: "Soil Science" }), picked = () => window.getSelection()!.toString();
    expect(desk).toHaveFocus();
    fireEvent.keyDown(desk, { key: "ArrowRight", shiftKey: true });
    expect(picked()).toBe("Soil");
    fireEvent.keyDown(desk, { key: "ArrowRight", shiftKey: true });
    expect(picked()).toBe("Soil is");
    fireEvent.keyDown(desk, { key: "ArrowRight" });
    expect(picked()).toBe("a");
    expect(await screen.findByRole("toolbar", { name: "Selected text" })).toBeInTheDocument();
    fireEvent.keyDown(desk, { key: "Escape" });
    expect(picked()).toBe("");
    // the mouse's selection: the arrows scroll, as everywhere
    await selectText(screen.getByText("Soil is a mixture of minerals."));
    const scrolls = fireEvent.keyDown(desk, { key: "ArrowRight" });
    expect(scrolls).toBe(true); // not taken over
    expect(picked()).toBe("Soil is a mixture of minerals.");
  });

  it("hands the keyboard to the opener when the panel is closed with it, and remembers that it is closed", async () => {
    mockApi(routesFor(DOCX, [chunk("a", "text")]));
    renderAt("/reader/w1");
    const user = userEvent.setup();
    const close = await screen.findByRole("button", { name: "Close" });
    act(() => close.focus()); // as if Tab had brought the keyboard there
    await user.keyboard("{Enter}");
    expect(screen.queryByRole("complementary")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Notes, summary and glossary" })).toHaveFocus();
    expect(await screen.findByRole("tooltip")).toHaveTextContent("Notes, summary and glossary"); // its name, as for any focus
    expect(useUi.getState().rightPanelOpen).toBe(false);
  });
});

describe("reader: parts without the page", () => {
  it("writes each heading once and rows as a table", () => {
    const parts = flow([
      chunk("a", "Report\nIntro text.", { heading: "Report" }),
      chunk("b", "Results\nTemperature | Maize\n20 °C | 24.1", { heading: "Report > Results" }),
      chunk("c", "20 °C | 24.1\nDone.", { heading: "Report > Results" }), // neighbours overlap a little
    ]);
    expect(parts.map((p) => (p.kind === "table" ? p.rows : `${p.kind === "heading" ? `h${p.level} ` : ""}${p.text}`))).toEqual([
      "h1 Report", "Intro text.", "h2 Results", [["Temperature", "Maize"], ["20 °C", "24.1"]], "Done.",
    ]);
    expect(parts.find((p) => p.kind === "table")?.ids).toEqual(["b", "c"]);
  });

  it("takes a slide apart into title, words and speaker notes", () => {
    const s = slideText([chunk("s", "Light\nIt is fast.\nSpeaker notes: Say it slowly.", { slide: 3, heading: "Light" })], 3)!;
    expect(s.title).toBe("Light");
    expect(s.body).toEqual([{ kind: "text", text: "It is fast.", ids: ["s"] }]);
    expect(s.notes).toBe("Say it slowly.");
    expect(slideText([], 1)).toBeNull();
  });

  it("fits pages to the desk and zooms past the fitted size in one stop", () => {
    const page = { w: 600, h: 800 };
    expect(fitScale(page, { w: 648, h: 800 })).toBeCloseTo(1); // the desk less its margins
    expect(fitScale(page, { w: 2000, h: 800 })).toBeCloseTo(960 / 600); // no wider than is comfortable
    expect(zoomStep(1, 1.1, "in")).toBe("fit"); // not past it
    expect(zoomStep(1.1, 1.1, "in")).toBeCloseTo(1.32);
    expect(zoomStep(0.5, 1, "out")).toBe(0.5); // as small as it gets
    const sheets = layOut([page, page, page], 1, { w: 648, h: 800 });
    expect(sheets.map((s) => s.top)).toEqual([24, 840, 1656]);
    expect(pageInView(sheets, 0, 800, 1)).toBe(1);
    expect(pageInView(sheets, 600, 800, 1)).toBe(2);
    expect(pagesNear(sheets, 0, 800)).toEqual([0, 1]);
    expect(runs([[0.1, 0.1, 0.5, 0.12], [0.1, 0.13, 0.4, 0.15], [0.6, 0.1, 0.9, 0.12]])).toEqual([[0.1, 0.1, 0.5, 0.15], [0.6, 0.1, 0.9, 0.12]]);
  });

  it("puts the selection tools beside the words, inside the desk, never over them", () => {
    const desk = { left: 0, top: 0, right: 800, bottom: 600 }, tools = { w: 200, h: 40 };
    const line = (top: number) => ({ left: 100, top, right: 500, bottom: top + 20 });
    expect(placeTools([line(200)], tools, desk)).toEqual({ left: 200, top: 152 }); // above
    expect(placeTools([line(10)], tools, desk)).toEqual({ left: 200, top: 38 }); // no room above: below
    expect(placeTools([line(900)], tools, desk)).toBeNull(); // out of sight
    const all = Array.from({ length: 30 }, (_, i) => line(i * 20));
    expect(placeTools(all, tools, desk)).toBeNull(); // nowhere beside them: the page docks the bar instead
  });
});
