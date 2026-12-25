import { pickOption } from "@/test/select";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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
  const SUMMARY = { id: "m1", name: "Malaria", rows: 2, createdAt: "2026-12-10T10:00:00Z" };
  const NETS = { ...MATRIX, id: "m2", name: "Nets", rows: MATRIX.rows.slice(0, 1) };
  const REREAD = "/api/v1/research/matrices/m1/rows";
  const saved = (extra: Record<string, unknown> = {}) => mockApi(base({ "GET /api/v1/research/matrices": [SUMMARY], "GET /api/v1/research/matrices/m1": MATRIX, ...extra }));
  const fail = (detail: string) => new Response(JSON.stringify({ detail }), { status: 500, headers: { "content-type": "application/json" } });
  const show = () => { renderAt("/research"); return userEvent.setup(); };
  /** A job stream that the test writes to while the page reads it. */
  const live = () => {
    let out!: ReadableStreamDefaultController<Uint8Array>;
    const response = new Response(new ReadableStream<Uint8Array>({ start: (c) => { out = c; } }), { status: 200 });
    return { response, say: (event: string, data: unknown) => out.enqueue(new TextEncoder().encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)), end: () => out.close() };
  };
  const newMatrix = async (user: ReturnType<typeof show>) => {
    await user.click(await screen.findByRole("button", { name: "New matrix" }));
    return screen.findByRole("dialog", { name: "New matrix" });
  };
  /** Opens the window and starts a matrix of these papers. */
  const build = async (user: ReturnType<typeof show>, ...papers: string[]) => {
    const win = await newMatrix(user);
    for (const name of papers) await user.click(await within(win).findByRole("checkbox", { name }));
    await user.click(within(win).getByRole("button", { name: /^Build matrix from/ }));
  };

  it("starts empty, makes a matrix from the chosen papers and shows every answer with its page", async () => {
    let built = false;
    const mock = mockApi(base({
      "POST /api/v1/research/matrix": () => { built = true; return { jobId: "mx" }; },
      "GET /api/v1/research/matrices": () => (built ? [SUMMARY] : []),
      "GET /api/v1/jobs/mx/events": sseResponse([["progress", { progress: 0.5, message: "Paper 1 of 2" }], ["done", { result: { matrixId: "m1", rows: 2, failed: 1 } }]]),
      "GET /api/v1/research/matrices/m1": MATRIX,
    }));
    const user = show();
    expect(await screen.findByText("Put your papers side by side")).toBeInTheDocument();
    const win = await newMatrix(user);
    const list = await within(win).findByRole("list", { name: "Papers" });
    const notReady = within(list).getByRole("checkbox", { name: "Still indexing" });
    expect(notReady).toBeDisabled(); // there, and said to be not ready
    expect(notReady).toHaveAccessibleDescription("Not ready yet");
    expect(within(win).getByRole("button", { name: "Build matrix" })).toBeDisabled();
    expect(within(win).getByText("Choose at least one paper.")).toBeInTheDocument();
    await user.click(within(list).getByRole("checkbox", { name: "Malaria trial" }));
    await user.click(within(list).getByRole("checkbox", { name: "Bed nets study" }));
    expect(within(win).getByText("2 chosen")).toBeInTheDocument();
    await user.type(within(win).getByLabelText("Name"), "Malaria");
    await user.click(within(win).getByRole("button", { name: "Build matrix from 2 papers" }));
    const table = await screen.findByRole("table", { name: "Malaria" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(posts(mock, "/api/v1/research/matrix")[0]!.body).toMatchObject({ name: "Malaria", doc_ids: ["d1", "d2"], columns: DEFAULT_COLUMNS });
    expect(within(table).getByText("Does it work?")).toBeInTheDocument();
    expect(within(table).getByRole("link", { name: "Open page 1, Malaria trial" })).toHaveAttribute("href", "/reader/d1?page=1");
    expect(within(table).getByText("Not reported")).toBeInTheDocument();
    expect(within(table).getByText("This paper could not be read.")).toBeInTheDocument(); // a failed row is explained, not hidden
    expect(within(table).getByText("model failed")).toBeInTheDocument();
    expect(within(table).getByRole("button", { name: "Try again: Bed nets study" })).toBeInTheDocument();
    // the next one starts with no paper chosen
    const next = await newMatrix(user);
    expect(within(next).getByRole("checkbox", { name: "Malaria trial" })).not.toBeChecked();
    expect(within(next).getByLabelText("Name")).toHaveValue("");
  });

  it("sends the columns as they were arranged, and holds ten columns and forty papers at most", async () => {
    const many = Array.from({ length: 41 }, (_, i) => DOC({ id: `p${i}`, title: `Paper ${i + 1}`, ...(i === 0 && { csl: { author: [{ family: "Okafor" }], issued: { "date-parts": [[2021]] } } }) }));
    let built = false;
    const mock = mockApi(base({ "GET /api/v1/library": many, "POST /api/v1/research/matrix": () => { built = true; return { jobId: "mx" }; }, "GET /api/v1/research/matrices": () => (built ? [SUMMARY] : []), "GET /api/v1/jobs/mx/events": sseResponse([["done", { result: { matrixId: "m1", rows: 1, failed: 0 } }]]), "GET /api/v1/research/matrices/m1": MATRIX }));
    const user = show();
    const win = await newMatrix(user);
    await user.click(await within(win).findByRole("button", { name: "Remove column Method" }));
    await user.click(within(win).getByRole("button", { name: "Add column" }));
    await user.keyboard("Dose"); // the new line has the keyboard
    for (let i = 0; i < 8; i++) await user.click(within(win).getByRole("button", { name: "Add column" }));
    expect(within(win).queryByRole("button", { name: "Add column" })).not.toBeInTheDocument();
    expect(within(win).getByText("A matrix can have up to 10 columns.")).toBeInTheDocument();
    const find = within(win).getByRole("searchbox", { name: "Find a paper" });
    await user.click(find);
    await user.paste("zebra"); // one change: each one draws 41 papers again
    expect(within(win).getByText("No paper matches “zebra”.")).toBeInTheDocument();
    await user.clear(find);
    await user.paste("okafor, 2021"); // as the line under the title says it
    expect(within(win).getAllByRole("checkbox")).toHaveLength(1);
    await user.clear(find);
    await user.click(within(win).getByRole("button", { name: "Select all" }));
    expect(within(win).getByRole("alert")).toHaveTextContent("A matrix holds up to 40 papers. You chose 41.");
    expect(within(win).getByRole("button", { name: "Build matrix from 41 papers" })).toBeDisabled();
    await user.click(within(win).getByRole("button", { name: "Select none" }));
    await user.click(within(win).getByRole("checkbox", { name: "Paper 1" }));
    await user.click(within(win).getByRole("button", { name: "Build matrix from 1 paper" }));
    await waitFor(() => expect(posts(mock, "/api/v1/research/matrix").length).toBe(1));
    // the questions are still there for the next matrix
    await screen.findByRole("table");
    expect(within(await newMatrix(user)).getByRole("textbox", { name: "Column 2" })).toHaveValue("Dose");
    // empty lines are left out
    expect((posts(mock, "/api/v1/research/matrix")[0]!.body as { columns: unknown[] }).columns).toEqual([{ key: "question", label: "Research question" }, { key: "dose", label: "Dose" }]);
  }, 45_000); // 41 papers and ten columns are a lot to draw on a busy computer

  it("shows each paper as it is read, can be stopped, and says how far it got", async () => {
    const events = live();
    let read = 0;
    const mock = mockApi(base({
      "POST /api/v1/research/matrix": { jobId: "mx" }, "GET /api/v1/jobs/mx/events": events.response, "POST /api/v1/jobs/mx/cancel": { ok: true },
      "GET /api/v1/research/matrices": () => (read ? [{ ...SUMMARY, id: "m2", name: "Nets", rows: 1 }] : []), "GET /api/v1/research/matrices/m2": NETS,
    }));
    const user = show();
    await build(user, "Malaria trial", "Bed nets study");
    events.say("progress", { progress: 0.02, message: "Paper 1 of 2" });
    expect(await screen.findByText("Reading paper 1 of 2: Malaria trial")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "New matrix" })).toBeDisabled();
    read = 1;
    events.say("progress", { progress: 0.5, message: "Paper 2 of 2" });
    expect(await screen.findByText("Reading paper 2 of 2: Bed nets study")).toBeInTheDocument();
    expect(await screen.findByText("Does it work?")).toBeInTheDocument(); // the first one is there already
    expect(screen.queryByRole("button", { name: /^Edit:/ })).not.toBeInTheDocument(); // not while it is being made
    await user.click(screen.getByRole("button", { name: "Stop" }));
    expect(await screen.findByText("Stopping after this paper…")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Nets" })).toHaveFocus(); // Stop is gone, the keyboard is not lost
    await waitFor(() => expect(posts(mock, "/api/v1/jobs/mx/cancel").length).toBe(1));
    events.say("error", { error: "cancelled", cancelled: true });
    events.end();
    expect(await screen.findByText("Stopped after 1 of 2 papers.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.getByRole("region", { name: "Nets" })).toHaveFocus()); // gone with its notice
  });

  it("says that a matrix is ready while another one is looked at, and opens it", async () => {
    const events = live();
    let made = false;
    mockApi(base({
      "POST /api/v1/research/matrix": () => { made = true; return { jobId: "mx" }; }, "GET /api/v1/jobs/mx/events": events.response,
      "GET /api/v1/research/matrices": () => (made ? [{ ...SUMMARY, id: "m2", name: "Nets", rows: 1 }, SUMMARY] : [SUMMARY]),
      "GET /api/v1/research/matrices/m1": MATRIX, "GET /api/v1/research/matrices/m2": NETS,
    }));
    const user = show();
    await screen.findByRole("table", { name: "Malaria" });
    await build(user, "Malaria trial");
    await pickOption(user, await screen.findByRole("combobox", { name: "Your matrices: Nets" }), "m1");
    events.say("progress", { progress: 0.1, message: "Paper 1 of 1" });
    expect(await screen.findByText("“Literature matrix”: reading paper 1 of 1")).toBeInTheDocument();
    events.say("done", { result: { matrixId: "m2", rows: 1, failed: 0 } });
    events.end();
    expect(await screen.findByText("“Literature matrix” is ready.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Open" }));
    expect(await screen.findByRole("table", { name: "Nets" })).toBeInTheDocument();
  });

  it("corrects an answer in its place: Enter saves it, Escape leaves it", async () => {
    let text = "Does it work?";
    const now = () => ({ ...MATRIX, rows: [{ ...MATRIX.rows[0]!, cells: { ...MATRIX.rows[0]!.cells, question: { text, page: 1, edited: text !== "Does it work?" } } }, MATRIX.rows[1]] });
    const mock = saved({ "GET /api/v1/research/matrices/m1": now, "PUT /api/v1/research/matrices/m1/cell": ({ body }: { body: { text: string } }) => { text = body.text; return now(); } });
    const user = show();
    const answer = () => screen.getByRole("button", { name: "Edit: Research question, Malaria trial" });
    await screen.findByRole("table", { name: "Malaria" });
    expect(answer()).toHaveAccessibleDescription(/Does it work\?/); // the value is read out after the name
    await user.click(answer());
    await user.type(screen.getByRole("textbox", { name: "Edit: Research question, Malaria trial" }), " In infants?{Escape}");
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(mock.calls.some((c) => c.method === "PUT")).toBe(false);
    expect(answer()).toHaveFocus();
    await user.keyboard("{Enter}");
    await user.clear(screen.getByRole("textbox"));
    await user.type(screen.getByRole("textbox"), "Does the vaccine work in infants?{Enter}");
    await waitFor(() => expect(mock.calls.find((c) => c.method === "PUT")?.body).toEqual({ doc_id: "d1", key: "question", text: "Does the vaccine work in infants?" }));
    expect((await screen.findAllByText("Saved")).length).toBeGreaterThan(0);
    expect(screen.getByText("Does the vaccine work in infants?")).toBeInTheDocument();
  });

  it("keeps what could not be saved, says why, and saves it on the second try", async () => {
    let down = true;
    const mock = saved({ "PUT /api/v1/research/matrices/m1/cell": () => (down ? fail("database is locked") : MATRIX) });
    const user = show();
    await user.click(await screen.findByRole("button", { name: "Edit: Research question, Malaria trial" }));
    await user.type(screen.getByRole("textbox"), " Twice.{Enter}");
    expect(await screen.findByRole("alert")).toHaveTextContent("Not saved: database is locked");
    expect(screen.getByText("Does it work? Twice.")).toBeInTheDocument();
    down = false;
    await user.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(mock.calls.filter((c) => c.method === "PUT").length).toBe(2));
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
  });

  it("still has what could not be saved after a look at another tab", async () => {
    let down = true;
    const mock = saved({ "PUT /api/v1/research/matrices/m1/cell": () => (down ? fail("database is locked") : MATRIX) });
    const user = show();
    await user.click(await screen.findByRole("button", { name: "Edit: Research question, Malaria trial" }));
    await user.type(screen.getByRole("textbox"), " Twice.{Enter}");
    await screen.findByRole("alert");
    await user.click(screen.getByRole("tab", { name: "Paper tools" }));
    await user.click(screen.getByRole("tab", { name: "Literature matrix" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Not saved: database is locked");
    expect(screen.getByText("Does it work? Twice.")).toBeInTheDocument();
    // given up with Escape: the saved answer is back
    await user.click(screen.getByRole("button", { name: "Edit: Research question, Malaria trial" }));
    expect(screen.getByRole("textbox")).toHaveValue("Does it work? Twice.");
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByText("Does it work?")).toBeInTheDocument();
    down = false;
    expect(mock.calls.filter((c) => c.method === "PUT").length).toBe(1);
  });

  it("keeps the keyboard on the button while a paper is read again, and does not start it twice", async () => {
    const events = live();
    let read = false;
    const mock = saved({
      "GET /api/v1/research/matrices/m1": () => (read ? { ...MATRIX, rows: [MATRIX.rows[0]!, { ...MATRIX.rows[0]!, docId: "d2", title: "Bed nets study" }] } : MATRIX),
      [`POST ${REREAD}/d2/regenerate`]: { jobId: "r2" }, "GET /api/v1/jobs/r2/events": events.response,
    });
    const user = show();
    const again = await screen.findByRole("button", { name: "Try again: Bed nets study" });
    await user.click(again);
    expect(again).toHaveFocus();
    expect(again).toHaveAttribute("aria-disabled", "true");
    await user.click(again);
    expect(posts(mock, `${REREAD}/d2/regenerate`).length).toBe(1);
    read = true;
    events.say("done", { result: {} });
    events.end();
    // the button went with the failed row: the keyboard goes on in the row
    await waitFor(() => expect(screen.getByRole("button", { name: "Read this paper again: Bed nets study" })).toHaveFocus());
  });

  it("walks the answers with the arrow keys, over the paper that could not be read", async () => {
    saved();
    const user = show();
    (await screen.findByRole("button", { name: "Edit: Research question, Malaria trial" })).focus();
    await user.keyboard("{ArrowRight}");
    expect(screen.getByRole("button", { name: "Edit: Method, Malaria trial" })).toHaveFocus();
    await user.keyboard("{ArrowDown}");
    expect(screen.getByRole("button", { name: "Try again: Bed nets study" })).toHaveFocus();
    await user.keyboard("{ArrowUp}");
    expect(screen.getByRole("button", { name: "Read this paper again: Malaria trial" })).toHaveFocus();
  });

  it("reads a paper again, asking first when answers in it were corrected", async () => {
    const corrected = { ...MATRIX, rows: [{ ...MATRIX.rows[0]!, cells: { ...MATRIX.rows[0]!.cells, question: { text: "Does it work?", page: 1, edited: true } } }, MATRIX.rows[1]] };
    const mock = saved({
      "GET /api/v1/research/matrices/m1": corrected,
      [`POST ${REREAD}/d1/regenerate`]: { jobId: "r1" }, "GET /api/v1/jobs/r1/events": sseResponse([["error", { error: "model server error: 500" }]]),
      [`POST ${REREAD}/d2/regenerate`]: { jobId: "r2" }, "GET /api/v1/jobs/r2/events": sseResponse([["done", { result: {} }]]),
    });
    const user = show();
    await user.click(await screen.findByRole("button", { name: "Read this paper again: Malaria trial" }));
    await user.click(within(await screen.findByRole("dialog", { name: "Read this paper again?" })).getByRole("button", { name: "Cancel" }));
    expect(posts(mock, `${REREAD}/d1/regenerate`).length).toBe(0);
    await user.click(screen.getByRole("button", { name: "Read this paper again: Malaria trial" }));
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Read this paper again" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("“Malaria trial” could not be read again: The model stopped answering.");
    // a failed row has nothing to lose: it is read at once
    await user.click(screen.getByRole("button", { name: "Try again: Bed nets study" }));
    await waitFor(() => expect(posts(mock, `${REREAD}/d2/regenerate`).length).toBe(1));
  });

  it("does not read papers while no model is running, and says what to do", async () => {
    const mock = saved({ "GET /api/v1/models/engine": { found: true, path: "/x", running: false, model_id: null, loading: null, log_tail: "", backends: [] } });
    const user = show();
    const win = await newMatrix(user);
    expect(await within(win).findByRole("button", { name: "Choose a model" })).toBeInTheDocument(); // where Build would be
    expect(within(win).queryByRole("button", { name: /^Build/ })).not.toBeInTheDocument();
    expect(within(win).getByText("Choose a model to read the papers.")).toBeInTheDocument(); // once, beside that button
    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("button", { name: "Try again: Bed nets study" }));
    expect(screen.getByText("Choose a model to read the papers.")).toBeInTheDocument();
    expect(posts(mock, `${REREAD}/d2/regenerate`).length).toBe(0);
  });

  it("switches between several matrices", async () => {
    saved({ "GET /api/v1/research/matrices": [SUMMARY, { ...SUMMARY, id: "m2", name: "Nets", rows: 1 }], "GET /api/v1/research/matrices/m2": NETS });
    const user = show();
    await screen.findByRole("table", { name: "Malaria" });
    await user.click(screen.getByRole("combobox", { name: "Your matrices: Malaria" }));
    expect(await screen.findByRole("option", { name: "Nets, 1 paper" })).toBeInTheDocument();
    await user.keyboard("{Escape}");
    await pickOption(user, screen.getByRole("combobox", { name: "Your matrices: Malaria" }), "m2");
    expect(await screen.findByRole("table", { name: "Nets" })).toBeInTheDocument();
    expect(screen.getByText("1 paper")).toBeInTheDocument();
  });

  it("exports to Excel or CSV from one menu and says where the file went, or why it did not", async () => {
    const created = vi.fn(() => "blob:x");
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: created, revokeObjectURL: vi.fn() }));
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    let full = false;
    const mock = saved({
      "POST /api/v1/research/matrices/m1/export-file": () => (full ? fail("disk full") : { file: "Malaria.xlsx", filename: "Malaria.xlsx", bytes: 5000, format: "xlsx" }),
      "GET /api/v1/exports/Malaria.xlsx": new Response("PK", { status: 200 }),
    });
    const user = show();
    await user.click(await screen.findByRole("button", { name: "Export" }));
    await user.click(await screen.findByRole("menuitem", { name: "Excel file" }));
    expect(await screen.findByText("Saved: Malaria.xlsx")).toBeInTheDocument();
    expect(posts(mock, "/api/v1/research/matrices/m1/export-file")[0]!.body).toEqual({ format: "xlsx" });
    expect(created).toHaveBeenCalledTimes(1);
    full = true;
    await user.click(screen.getByRole("button", { name: "Export" }));
    await user.click(await screen.findByRole("menuitem", { name: "CSV file" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("The file could not be saved: disk full");
    expect(posts(mock, "/api/v1/research/matrices/m1/export-file")[1]!.body).toEqual({ format: "csv" });
  });

  it("deletes only after asking, and says nothing more about a matrix that is gone", async () => {
    let made = false, gone = false;
    const mock = mockApi(base({
      "POST /api/v1/research/matrix": () => { made = true; return { jobId: "mx" }; },
      "GET /api/v1/jobs/mx/events": sseResponse([["done", { result: { matrixId: "m2", rows: 1, failed: 0 } }]]),
      "GET /api/v1/research/matrices": () => (made && !gone ? [{ ...SUMMARY, id: "m2", name: "Nets", rows: 1 }, SUMMARY] : [SUMMARY]),
      "GET /api/v1/research/matrices/m1": MATRIX, "GET /api/v1/research/matrices/m2": NETS,
      "DELETE /api/v1/research/matrices/m2": () => { gone = true; return { ok: true }; },
    }));
    const user = show();
    await screen.findByRole("table", { name: "Malaria" });
    await build(user, "Malaria trial");
    await screen.findByRole("table", { name: "Nets" });
    const remove = async (answer: string) => {
      await user.click(screen.getByRole("button", { name: "More" }));
      await user.click(await screen.findByRole("menuitem", { name: "Delete this matrix" }));
      await user.click(within(await screen.findByRole("dialog", { name: "Delete “Nets”?" })).getByRole("button", { name: answer }));
    };
    await remove("Cancel");
    expect(mock.calls.some((c) => c.method === "DELETE")).toBe(false);
    await remove("Delete this matrix");
    expect(await screen.findByRole("table", { name: "Malaria" })).toBeInTheDocument();
    expect(screen.queryByText(/is ready/)).not.toBeInTheDocument();
  });

  it("does not fail silently when the window was closed before the engine answered", async () => {
    let answer!: (r: Response) => void;
    saved({ "POST /api/v1/research/matrix": () => new Promise<Response>((done) => { answer = done; }) });
    const user = show();
    await screen.findByRole("table", { name: "Malaria" });
    await build(user, "Malaria trial");
    // the button keeps its words and its width, so a second click lands on it again and not on Cancel
    expect(screen.getByRole("button", { name: "Build matrix from 1 paper" })).toBeDisabled();
    expect(screen.getByText("Starting…")).toBeInTheDocument();
    await user.keyboard("{Escape}");
    answer(fail("disk full"));
    expect(await screen.findByRole("alert")).toHaveTextContent("The matrix could not be made: disk full");
    // what was filled in is still there
    const win = await newMatrix(user);
    expect(within(win).getByRole("checkbox", { name: "Malaria trial" })).toBeChecked();
  });

  it("says when the matrices cannot be loaded, and tries again", async () => {
    let down = true;
    saved({ "GET /api/v1/research/matrices": () => (down ? fail("database is locked") : [SUMMARY]) });
    const user = show();
    expect(await screen.findByRole("alert")).toHaveTextContent("This could not be loaded.");
    down = false;
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("table", { name: "Malaria" })).toBeInTheDocument();
  });

  it("offers no new column before the usual ones are there", async () => {
    let answer!: (r: Response) => void;
    saved({ "GET /api/v1/research/matrix/defaults": () => new Promise<Response>((done) => { answer = done; }) });
    const user = show();
    const win = await newMatrix(user);
    expect(within(win).queryByRole("button", { name: "Add column" })).not.toBeInTheDocument();
    answer(new Response(JSON.stringify(DEFAULT_COLUMNS), { status: 200, headers: { "content-type": "application/json" } }));
    expect(await within(win).findByRole("button", { name: "Add column" })).toBeInTheDocument();
  });

  it("sends a person with an empty library to the library", async () => {
    mockApi(base({ "GET /api/v1/library": [] }));
    show();
    expect(await screen.findByRole("button", { name: "Open the library" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "New matrix" })).not.toBeInTheDocument();
  });

  it("scrolls a wide table inside itself, so the page never grows wider than the window", async () => {
    saved();
    show();
    const box = await screen.findByRole("region", { name: "Malaria" });
    expect(box).toContainElement(screen.getByRole("table", { name: "Malaria" }));
    expect(box).toHaveClass("overflow-auto", "min-h-0"); // jsdom has no layout: the rules that hold the table in
    expect(box.closest("[role=tabpanel]")!.parentElement).toHaveClass("min-w-0", "overflow-hidden");
  });
});

/** A job stream that the test writes to while the page reads it. */
const openStream = () => {
  let out!: ReadableStreamDefaultController<Uint8Array>;
  const response = new Response(new ReadableStream<Uint8Array>({ start: (c) => { out = c; } }), { status: 200 });
  return { response, say: (event: string, data: unknown) => out.enqueue(new TextEncoder().encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)), end: () => out.close() };
};
const goTo = async (tab: "Paper tools" | "Find papers" | "Fetch queue") => {
  renderAt("/research");
  const user = userEvent.setup();
  await user.click(await screen.findByRole("tab", { name: tab }));
  return user;
};
/** Two clicks before anything could answer. */
const twice = (el: HTMLElement) => { fireEvent.click(el); fireEvent.click(el); };
const savesFiles = () => {
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:x", revokeObjectURL: vi.fn() }));
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
};
const PROVIDERS = [{ key: "openalex", label: "OpenAlex", needsKey: false }, { key: "arxiv", label: "arXiv", needsKey: false }, { key: "crossref", label: "Crossref", needsKey: false }];
const ON = (pending = 0) => ({ enabled: true, providers: PROVIDERS, pending, contactEmailSet: false });
/** A fetch queue that takes what is put into it. */
const queueOf = (items: Record<string, unknown>[] = []) => ({
  items,
  routes: {
    "GET /api/v1/online/queue": () => items,
    "POST /api/v1/online/queue": ({ body }: { body: unknown }) => {
      items.push({ id: `new${items.length}`, status: "pending", error: null, result: null, attempts: 0, createdAt: "2026-12-20T10:00:00Z", ...(body as object) });
      return items.at(-1);
    },
  },
});

describe("research: paper tools", () => {
  const TABLES = { tables: [{ page: 2, index: 0, header: ["Group", "Cases"], rows: [["Vaccine", "31"], ["Control", "70"]] }] };
  const choose = async (user: ReturnType<typeof userEvent.setup>, paper: string) => user.click(await screen.findByRole("radio", { name: paper }));

  it("shows the tables of a chosen PDF as tables and saves one as CSV", async () => {
    const mock = mockApi(base({
      "POST /api/v1/library/d1/tables/extract": { jobId: "tb" }, "GET /api/v1/jobs/tb/events": sseResponse([["done", { result: TABLES }]]),
      "POST /api/v1/library/d1/tables/2/0/export-file": { file: "table-p2-1.csv", filename: "table-p2-1.csv", bytes: 30, format: "csv" }, "GET /api/v1/exports/table-p2-1.csv": new Response("Group,Cases", { status: 200 }),
      "GET /api/v1/research/references": [],
    }));
    savesFiles();
    const user = await goTo("Paper tools");
    expect(await screen.findByRole("heading", { name: "Choose a paper" })).toBeInTheDocument();
    expect(screen.queryByRole("radio", { name: "Still indexing" })).not.toBeInTheDocument(); // only papers that can be read
    await user.type(screen.getByRole("searchbox", { name: "Find a paper" }), "nets");
    expect(screen.queryByRole("radio", { name: "Malaria trial" })).not.toBeInTheDocument();
    await user.clear(screen.getByRole("searchbox", { name: "Find a paper" }));
    await choose(user, "Malaria trial");
    await user.click(screen.getByRole("button", { name: "Find tables" }));
    const table = await screen.findByRole("region", { name: "Table on page 2" });
    expect(within(table).getByRole("columnheader", { name: "Cases" })).toBeInTheDocument();
    expect(within(table).getByRole("cell", { name: "Vaccine" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Page 2" })).toHaveAttribute("href", "/reader/d1?page=2");
    expect(screen.getByText("2 rows")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Save CSV" }));
    expect(await screen.findByText(/Saved: .*table-p2-1\.csv/)).toBeInTheDocument();
    expect(posts(mock, "/api/v1/library/d1/tables/extract").length).toBe(1);
  });

  it("can stop looking for tables", async () => {
    const events = openStream();
    const mock = mockApi(base({ "POST /api/v1/library/d1/tables/extract": { jobId: "tb" }, "GET /api/v1/jobs/tb/events": events.response, "POST /api/v1/jobs/tb/cancel": { ok: true }, "GET /api/v1/research/references": [] }));
    const user = await goTo("Paper tools");
    await choose(user, "Malaria trial");
    await user.click(screen.getByRole("button", { name: "Find tables" }));
    expect(await screen.findByText("Looking for tables")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Stop" })).toHaveFocus(); // the pressed button is gone, the keyboard is not lost
    await user.keyboard("{Enter}");
    expect(screen.getByRole("button", { name: "Find tables" })).toBeInTheDocument();
    await waitFor(() => expect(posts(mock, "/api/v1/jobs/tb/cancel").length).toBe(1));
    events.end();
  });

  it("says that tables need a PDF", async () => {
    mockApi(base({ "GET /api/v1/library": [DOC({ id: "w1", title: "Notes", original_name: "notes.docx", mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" })], "GET /api/v1/research/references": [] }));
    const user = await goTo("Paper tools");
    await choose(user, "Notes");
    expect(screen.getByRole("heading", { name: "Tables can only be taken out of a PDF" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Find tables" })).not.toBeInTheDocument();
  });

  it("reads the reference list, shows what is in the library, queues a search for the rest and saves BibTeX", async () => {
    const REFS = [
      { id: "r1", csl: { title: "Malaria vaccine efficacy", author: [{ family: "Okafor", given: "A." }], issued: { "date-parts": [[2021]] }, DOI: "10.1000/mal.1", "container-title": "The Lancet" }, sourceDocId: "d1", raw: "x", libraryDocId: "d2" },
      { id: "r2", csl: { title: "Bed nets and malaria control", author: [{ family: "Chen" }] }, sourceDocId: "d1", raw: "y", libraryDocId: null },
    ];
    let read = false;
    const queue = queueOf();
    const mock = mockApi(base({
      ...queue.routes, "GET /api/v1/online/status": ON(),
      "POST /api/v1/research/references/extract": () => { read = true; return { jobId: "rf" }; }, "GET /api/v1/jobs/rf/events": sseResponse([["done", { result: { found: 3, added: 2, duplicates: 1, failed: 0 } }]]),
      "GET /api/v1/research/references": () => (read ? REFS : []),
      "POST /api/v1/research/references/export-file": { file: "references.bib", filename: "references.bib", bytes: 100, format: "bib" }, "GET /api/v1/exports/references.bib": new Response("@article{}", { status: 200 }),
    }));
    savesFiles();
    const user = await goTo("Paper tools");
    await choose(user, "Malaria trial");
    await user.click(screen.getByRole("radio", { name: "References" }));
    await user.click(await screen.findByRole("button", { name: "Read references" }));
    expect(await screen.findByText("2 references added. 1 was already here.")).toBeInTheDocument();
    const list = await screen.findByRole("list", { name: "References" });
    expect(within(list).getByText(/Okafor.*2021/)).toBeInTheDocument();
    expect(within(list).getByRole("link", { name: "In your library" })).toHaveAttribute("href", "/reader/d2"); // only the first is there
    const find = within(list).getByRole("button", { name: "Find online later" });
    find.focus();
    twice(find);
    expect(await within(list).findByRole("button", { name: "In the fetch queue" })).toHaveFocus();
    expect(posts(mock, "/api/v1/online/queue").length).toBe(1); // a double click queues it once
    expect(posts(mock, "/api/v1/online/queue")[0]!.body).toEqual({ kind: "search", payload: { query: "Bed nets and malaria control", providers: null, limit: 5 } });
    await user.click(screen.getByRole("button", { name: "Save BibTeX" }));
    expect(await screen.findByText(/Saved: .*references\.bib/)).toBeInTheDocument();
    expect(mock.calls.find((c) => c.path === "/api/v1/research/references/export-file")?.body).toEqual({ format: "bibtex" });
  });

  it("compares several papers: two at least, and every number in the text opens its passage", async () => {
    const cite = (n: number, docId: string, title: string, page: number, quote: string) => ({ n, chunkId: `c${n}`, docId, title, label: `p. ${page}`, page, pageEnd: page, slide: null, heading: "", boxes: [], quote });
    const mock = mockApi(base({
      "POST /api/v1/research/synthesis": { jobId: "sy" },
      "GET /api/v1/jobs/sy/events": sseResponse([["token", { text: "Both " }], ["done", { result: { text: "Both papers find a benefit [1][2].", citations: [cite(1, "d1", "Malaria trial", 1, "Cases fell."), cite(2, "d2", "Bed nets study", 3, "Cover was high.")] } }]]),
    }));
    const user = await goTo("Paper tools");
    await user.click(await screen.findByRole("radio", { name: "Compare" }));
    const run = screen.getByRole("button", { name: "Compare" });
    expect(run).toBeDisabled();
    const picker = screen.getByRole("list", { name: "Papers to compare" });
    await user.click(within(picker).getByRole("checkbox", { name: "Malaria trial" }));
    expect(run).toHaveAccessibleDescription("Tick at least two papers.");
    await user.click(within(picker).getByRole("checkbox", { name: "Bed nets study" }));
    await user.type(screen.getByLabelText("Question (optional)"), "Does it work?");
    await user.click(screen.getByRole("button", { name: "Compare 2 papers" }));
    const article = await screen.findByRole("article", { name: "Comparison" });
    expect(await within(article).findByRole("link", { name: "Open p. 1 in Malaria trial" })).toHaveAttribute("href", "/reader/d1?page=1&hl=c1");
    expect(within(article).getByRole("heading", { name: "Does it work?" })).toBeInTheDocument();
    const passages = within(article).getByRole("region", { name: "Passages it is built on" });
    expect(within(passages).getByRole("link", { name: /Cover was high/ })).toHaveAttribute("href", "/reader/d2?page=3&hl=c2");
    expect(posts(mock, "/api/v1/research/synthesis")[0]!.body).toEqual({ doc_ids: ["d1", "d2"], question: "Does it work?" });
  });

  it("says that a comparison stopped while it was written is only a part", async () => {
    const events = openStream();
    mockApi(base({ "POST /api/v1/research/synthesis": { jobId: "sy" }, "GET /api/v1/jobs/sy/events": events.response, "POST /api/v1/jobs/sy/cancel": { ok: true } }));
    const user = await goTo("Paper tools");
    await user.click(await screen.findByRole("radio", { name: "Compare" }));
    for (const name of ["Malaria trial", "Bed nets study"]) await user.click(screen.getByRole("checkbox", { name }));
    await user.click(screen.getByRole("button", { name: "Compare 2 papers" }));
    events.say("token", { text: "Both papers" });
    await user.click(await screen.findByRole("button", { name: "Stop" }));
    events.say("done", { result: { text: "Both papers", citations: [] } }); // the engine hands over what it had
    events.end();
    expect(await screen.findByText("Stopped before the end. This is what was written so far.")).toBeInTheDocument();
  });

  it("says in plain words that the model stopped answering", async () => {
    mockApi(base({ "POST /api/v1/research/synthesis": { jobId: "sy" }, "GET /api/v1/jobs/sy/events": sseResponse([["error", { error: "model server error 500: out of memory" }]]) }));
    const user = await goTo("Paper tools");
    await user.click(await screen.findByRole("radio", { name: "Compare" }));
    for (const name of ["Malaria trial", "Bed nets study"]) await user.click(screen.getByRole("checkbox", { name }));
    await user.click(screen.getByRole("button", { name: "Compare 2 papers" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("The model stopped answering.");
  });

  it("asks for a model instead of offering a comparison when there is none", async () => {
    mockApi(base({ "GET /api/v1/models/engine": { found: true, path: "/x", running: false, model_id: null, loading: null, log_tail: "", backends: [] } }));
    const user = await goTo("Paper tools");
    await user.click(await screen.findByRole("radio", { name: "Compare" }));
    expect(await screen.findByRole("button", { name: "Choose a model" })).toBeInTheDocument();
    expect(screen.queryByLabelText("Question (optional)")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Compare \d/ })).not.toBeInTheDocument();
  });
});

describe("research: online", () => {
  const PAPER = { id: "openalex:W1", title: "Malaria vaccine efficacy in children", authors: ["Ada Okafor", "Ben Mwangi", "C. D", "E. F"], year: 2021, venue: "The Lancet", doi: "10.1000/mal.1", abstract: "Vaccines reduce malaria cases.", url: "https://doi.org/10.1000/mal.1", pdf_url: "https://oa/x.pdf", source: "openalex", sources: ["openalex", "crossref"], cited_by: 4, csl: { title: "Malaria vaccine efficacy in children", DOI: "10.1000/mal.1" } };
  const item = (id: string, kind: "search" | "download", status: string, name: string, more: Record<string, unknown> = {}) =>
    ({ id, kind, payload: kind === "search" ? { query: name } : { paper: { ...PAPER, title: name } }, status, error: null, result: null, attempts: 1, createdAt: "2026-12-20T10:00:00Z", ...more });
  const field = () => screen.findByRole("searchbox", { name: "Search papers" });

  it("is clearly off by default and sends nothing", async () => {
    const mock = mockApi(base());
    await goTo("Find papers");
    expect(await screen.findByText("Online research is off")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open Settings" })).toHaveAttribute("href", "/settings/online");
    expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();
    expect(mock.calls.some((c) => c.path.startsWith("/api/v1/online/") && c.path !== "/api/v1/online/status")).toBe(false); // not a single online request
  });

  it("searches the chosen databases, says what each result is, and can put it off, keep it or add it", async () => {
    let added = false, kept = false;
    const queue = queueOf();
    const mock = mockApi(base({
      ...queue.routes, "GET /api/v1/online/status": ON(),
      "POST /api/v1/online/search": { papers: [PAPER], errors: { crossref: "Could not reach Crossref." }, offline: false },
      "POST /api/v1/research/references": () => { kept = true; return { id: "k" }; },
      "GET /api/v1/research/references": () => (kept ? [{ id: "k", csl: PAPER.csl, sourceDocId: null, raw: null, libraryDocId: null }] : []),
      "POST /api/v1/online/fetch": () => { added = true; return { jobId: "ft" }; }, "GET /api/v1/jobs/ft/events": sseResponse([["done", { result: { docId: "new1" } }]]),
      "GET /api/v1/library": () => (added ? [...DOCS, DOC({ id: "new1", title: "efficacy.pdf", csl: PAPER.csl })] : DOCS),
    }));
    const user = await goTo("Find papers");
    expect(await screen.findByText(/Only your search words are sent/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Databases: OpenAlex, arXiv, and Crossref" }));
    await user.click(await screen.findByRole("checkbox", { name: "arXiv" })); // switch one database off
    await user.keyboard("{Escape}");
    expect(screen.getByRole("button", { name: "Databases: OpenAlex and Crossref" })).toBeInTheDocument();
    await user.type(await field(), "malaria vaccine{Enter}");
    const row = (await screen.findByRole("link", { name: PAPER.title })).closest("li")!;
    expect(posts(mock, "/api/v1/online/search")[0]!.body).toEqual({ query: "malaria vaccine", providers: ["openalex", "crossref"], limit: 10 });
    expect(screen.getByRole("heading", { name: /^1 paper for/ })).toBeInTheDocument();
    expect(screen.getByText(/No answer from Crossref\./)).toBeInTheDocument();
    expect(within(row).getByText("Free to read")).toBeInTheDocument();
    expect(within(row).getByText("OpenAlex and Crossref")).toBeInTheDocument();
    expect(within(row).getByText("Ada Okafor, Ben Mwangi, C. D")).toBeInTheDocument();
    expect(within(row).getByText(/et al\./)).toBeInTheDocument();
    expect(within(row).queryByText(PAPER.abstract)).not.toBeInTheDocument();
    await user.click(within(row).getByRole("button", { name: "Abstract" }));
    expect(within(row).getByText(PAPER.abstract)).toBeInTheDocument();
    await user.click(within(row).getByRole("button", { name: "More" }));
    await user.click(await screen.findByRole("menuitem", { name: "Download later" }));
    expect(await within(row).findByText("In the fetch queue")).toBeInTheDocument();
    expect(posts(mock, "/api/v1/online/queue")[0]!.body).toMatchObject({ kind: "download", payload: { paper: { id: "openalex:W1" } } });
    twice(within(row).getByRole("button", { name: "Keep as reference" })); // one click keeps it, a second saves nothing twice
    expect(await within(row).findByText("Reference saved")).toBeInTheDocument();
    expect(posts(mock, "/api/v1/research/references").length).toBe(1);
    expect(posts(mock, "/api/v1/research/references")[0]!.body).toMatchObject({ csl: { DOI: "10.1000/mal.1" } });
    await user.click(within(row).getByRole("button", { name: "Reference saved" }));
    expect(posts(mock, "/api/v1/research/references").length).toBe(1);
    within(row).getByRole("button", { name: "Add to library" }).focus();
    await user.keyboard("{Enter}");
    const openIt = await within(row).findByRole("link", { name: `Open: ${PAPER.title}` });
    expect(openIt).toHaveAttribute("href", "/reader/new1");
    expect(openIt).toHaveFocus(); // the button is gone, the keyboard goes on from what replaced it
    expect(within(row).getByText("In your library")).toBeInTheDocument();
    expect(posts(mock, "/api/v1/online/fetch")[0]!.body).toMatchObject({ paper: { id: "openalex:W1", pdf_url: "https://oa/x.pdf" } });
  });

  it("says why a paper could not be added, and what to do then", async () => {
    mockApi(base({
      "GET /api/v1/online/status": ON(),
      "POST /api/v1/online/search": { papers: [{ ...PAPER, pdf_url: null }], errors: {}, offline: false },
      "POST /api/v1/online/fetch": { jobId: "ft" }, "GET /api/v1/jobs/ft/events": sseResponse([["error", { error: "No free (open-access) copy of this paper was found." }]]),
    }));
    const user = await goTo("Find papers");
    await user.type(await field(), "malaria{Enter}");
    await user.click(await screen.findByRole("button", { name: "Add to library" }));
    const why = await screen.findByRole("alert");
    expect(why).toHaveTextContent("No free copy of this paper was found.");
    expect(why).toHaveTextContent("add the PDF to your library yourself");
    expect(why).toHaveTextContent("With a contact email in Settings");
    expect(within(why).getByRole("link", { name: "Open the paper’s page" })).toHaveAttribute("href", PAPER.url);
    expect(within(why).getByRole("link", { name: "Open the library" })).toHaveAttribute("href", "/library");
    expect(screen.getByRole("button", { name: "Add to library" })).toBeEnabled(); // it can be tried again
  });

  it("says which action did not work when the engine refuses it", async () => {
    const no = () => new Response(JSON.stringify({ detail: "disk full" }), { status: 500, headers: { "content-type": "application/json" } });
    mockApi(base({
      "GET /api/v1/online/status": ON(), "GET /api/v1/online/queue": [], "GET /api/v1/research/references": [],
      "POST /api/v1/online/search": { papers: [PAPER], errors: {}, offline: false },
      "POST /api/v1/online/queue": no, "POST /api/v1/research/references": no, "POST /api/v1/online/fetch": no,
    }));
    const user = await goTo("Find papers");
    await user.type(await field(), "malaria{Enter}");
    await user.click(await screen.findByRole("button", { name: "Keep as reference" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("The reference was not saved. disk full");
    await user.click(screen.getByRole("button", { name: "More" }));
    await user.click(await screen.findByRole("menuitem", { name: "Download later" }));
    expect(await screen.findByText("It could not be put in the fetch queue. disk full")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Add to library" }));
    expect(await screen.findByText("The paper was not added. disk full")).toBeInTheDocument();
  });

  it("does not take another paper with the same title for the one in the library", async () => {
    mockApi(base({
      "GET /api/v1/online/status": ON(), "GET /api/v1/online/queue": [], "GET /api/v1/research/references": [],
      "POST /api/v1/online/search": { papers: [PAPER], errors: {}, offline: false },
      "GET /api/v1/library": [DOC({ id: "other", title: PAPER.title, csl: { title: PAPER.title, DOI: "10.1000/another" } })],
    }));
    const user = await goTo("Find papers");
    await user.type(await field(), "malaria{Enter}");
    expect(await screen.findByRole("button", { name: "Add to library" })).toBeInTheDocument();
    expect(screen.queryByText("In your library")).not.toBeInTheDocument();
  });

  it("goes on adding a paper while the queue is looked at, keeps the results, and can still stop it", async () => {
    const events = openStream();
    const mock = mockApi(base({
      "GET /api/v1/online/status": ON(), "GET /api/v1/online/queue": [],
      "POST /api/v1/online/search": { papers: [PAPER], errors: {}, offline: false },
      "POST /api/v1/online/fetch": { jobId: "ft" }, "GET /api/v1/jobs/ft/events": events.response, "POST /api/v1/jobs/ft/cancel": { ok: true },
    }));
    const user = await goTo("Find papers");
    await user.type(await field(), "malaria{Enter}");
    await user.click(await screen.findByRole("button", { name: "Add to library" }));
    events.say("progress", { progress: 0.5, message: "Downloading" });
    expect(await screen.findByRole("progressbar", { name: "Downloading" })).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: "Fetch queue" }));
    await user.click(await screen.findByRole("button", { name: "Find papers" })); // the empty queue leads back
    expect(await field()).toHaveValue("malaria");
    expect(screen.getByRole("link", { name: PAPER.title })).toBeInTheDocument();
    expect(screen.getByRole("progressbar", { name: "Downloading" })).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 450)); // Stop ignores the second click of a double click on "Add"
    await user.click(screen.getByRole("button", { name: "Stop" }));
    await waitFor(() => expect(posts(mock, "/api/v1/jobs/ft/cancel").length).toBe(1));
    events.say("error", { error: "cancelled", cancelled: true });
    events.end();
    expect(await screen.findByRole("button", { name: "Add to library" })).toBeEnabled();
    expect(posts(mock, "/api/v1/online/search").length).toBe(1);
  });

  it("looks up a DOI typed into the search field, and says when there is no such paper", async () => {
    let known = false;
    const mock = mockApi(base({
      "GET /api/v1/online/status": ON(),
      "POST /api/v1/online/lookup": () => (known ? { paper: PAPER, csl: PAPER.csl } : new Response(JSON.stringify({ detail: "not found" }), { status: 404, headers: { "content-type": "application/json" } })),
    }));
    const user = await goTo("Find papers");
    await user.type(await field(), "https://doi.org/10.1000/mal.1");
    expect(screen.getByText("This is a DOI, so this one paper is looked up.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Look up" }));
    expect(await screen.findByRole("heading", { name: "No paper with this DOI was found" })).toBeInTheDocument();
    known = true;
    await user.clear(await field());
    await user.type(await field(), "doi.org/10.1000/mal.1{Enter}");
    expect(await screen.findByRole("link", { name: PAPER.title })).toBeInTheDocument();
    expect(posts(mock, "/api/v1/online/lookup").map((c) => c.body)).toEqual([{ doi: "10.1000/mal.1", title: null }, { doi: "10.1000/mal.1", title: null }]);
    expect(posts(mock, "/api/v1/online/search").length).toBe(0);
  });

  it("keeps the words when no database answers, and offers to try again or later", async () => {
    mockApi(base({ "GET /api/v1/online/status": ON(), "POST /api/v1/online/search": { papers: [], errors: { openalex: "x" }, offline: true } }));
    const user = await goTo("Find papers");
    await user.type(await field(), "bed nets{Enter}");
    expect(await screen.findByRole("heading", { name: "No database could be reached" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Search later" })).toBeInTheDocument();
    expect(await field()).toHaveValue("bed nets");
  });

  it("without a connection says what still works and lets the search wait in the fetch queue", async () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    const queue = queueOf();
    const mock = mockApi(base({ ...queue.routes, "GET /api/v1/online/status": ON() }));
    const user = await goTo("Find papers");
    expect(await screen.findByText("No internet connection. Searching needs one.")).toBeInTheDocument();
    expect(screen.getByText(/the literature matrix and the paper tools work as usual/)).toBeInTheDocument();
    await user.type(await field(), "bed nets");
    await user.click(screen.getByRole("button", { name: "Search later" }));
    expect(await screen.findByText("This search is in the fetch queue.")).toBeInTheDocument();
    expect(posts(mock, "/api/v1/online/queue")[0]!.body).toEqual({ kind: "search", payload: { query: "bed nets", providers: null, limit: 10 } });
    await user.click(screen.getByRole("button", { name: "Open the fetch queue" }));
    expect(await screen.findByText("No internet connection. 1 item waits until there is one.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Try anyway" })).toBeEnabled();
    expect(posts(mock, "/api/v1/online/search").length + posts(mock, "/api/v1/online/queue/run").length).toBe(0); // nothing is sent
  });

  it("the queue runs what waits by itself, sorts it by how it went, and can try again or remove", async () => {
    const queue = queueOf([
      item("q1", "search", "pending", "sleep and memory"),
      item("q2", "download", "error", "Lost paper", { error: "No free (open-access) copy of this paper was found." }),
      item("q3", "search", "done", "old search", { result: { papers: [PAPER], errors: {} } }),
      item("q4", "download", "done", "Broken scan", { result: { docId: "bad" } }),
    ]);
    const gone = (id: string) => () => { queue.items.splice(queue.items.findIndex((i) => i.id === id), 1); return { ok: true }; };
    const mock = mockApi(base({
      ...queue.routes, "GET /api/v1/online/status": ON(1), "GET /api/v1/library": [...DOCS, DOC({ id: "bad", title: "Broken scan", status: "error" })],
      "POST /api/v1/online/queue/run": { jobId: "qr" }, "GET /api/v1/jobs/qr/events": () => sseResponse([["done", { result: { done: 0, failed: 0, offline: true, remaining: 1 } }]]),
      "DELETE /api/v1/online/queue/q1": gone("q1"), "DELETE /api/v1/online/queue/q2": gone("q2"),
    }));
    const user = await goTo("Fetch queue");
    await waitFor(() => expect(posts(mock, "/api/v1/online/queue/run").length).toBe(1)); // started on its own
    expect(await screen.findByText("No internet connection. 1 item waits until there is one.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Try anyway" })).toBeEnabled(); // the button says the same as the line
    const list = (name: string) => screen.getByRole("list", { name });
    expect(within(list("Waiting")).getByText("Search in all databases")).toBeInTheDocument();
    expect(within(list("Did not work")).getByRole("alert")).toHaveTextContent("No free copy of this paper was found.");
    expect(within(list("Done")).getByText("Could not be read")).toBeInTheDocument();
    expect(within(list("Done")).getByRole("link", { name: "Open the library" })).toHaveAttribute("href", "/library");
    await user.click(within(list("Done")).getByRole("button", { name: "Show papers" }));
    expect(within(list("Done")).getByRole("link", { name: PAPER.title })).toBeInTheDocument();

    await user.click(within(list("Did not work")).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(posts(mock, "/api/v1/online/queue/run").length).toBe(2)); // put back, and run again
    expect(posts(mock, "/api/v1/online/queue")[0]!.body).toMatchObject({ kind: "download", payload: { paper: { title: "Lost paper" } } });
    expect(mock.calls.some((c) => c.method === "DELETE" && c.path === "/api/v1/online/queue/q2")).toBe(true);

    await user.click(within(within(list("Waiting")).getByText("sleep and memory").closest("li")!).getByRole("button", { name: "More" }));
    await user.click(await screen.findByRole("menuitem", { name: "Remove from the queue" }));
    await waitFor(() => expect(screen.queryByText("sleep and memory")).not.toBeInTheDocument());
    expect(document.body).not.toHaveFocus(); // the keyboard stays in the queue
    expect(mock.calls.some((c) => c.method === "DELETE" && c.path === "/api/v1/online/queue/q1")).toBe(true);
  });

  it("the queue says what is running, and Stop cancels the run", async () => {
    const events = openStream();
    const queue = queueOf([item("q1", "search", "pending", "first words"), item("q2", "search", "pending", "second words")]);
    const mock = mockApi(base({
      ...queue.routes, "GET /api/v1/online/status": ON(2),
      "POST /api/v1/online/queue/run": () => { queue.items[0]!.status = "running"; return { jobId: "qr" }; },
      "GET /api/v1/jobs/qr/events": events.response, "POST /api/v1/jobs/qr/cancel": { ok: true },
    }));
    const user = await goTo("Fetch queue");
    await waitFor(() => expect(posts(mock, "/api/v1/online/queue/run").length).toBe(1));
    events.say("progress", { progress: 0, message: "Item 1 of 2" });
    expect(await screen.findByText("Fetching 1 of 2")).toBeInTheDocument();
    const now = await screen.findByRole("list", { name: "Running" }, { timeout: 3000 }); // the queue is looked at every second while it runs
    expect(within(now).getByText("first words")).toBeInTheDocument();
    expect(within(now).getByText("Searching now")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Stop" }));
    await waitFor(() => expect(posts(mock, "/api/v1/jobs/qr/cancel").length).toBe(1));
    queue.items[0]!.status = "pending";
    events.say("error", { error: "cancelled", cancelled: true });
    events.end();
    expect(await screen.findByRole("button", { name: "Fetch now" })).toBeEnabled();
    expect(screen.queryByRole("list", { name: "Running" })).not.toBeInTheDocument();
  });

  it("the queue tab is closed while online research is off", async () => {
    const mock = mockApi(base());
    await goTo("Fetch queue");
    expect(await screen.findByRole("link", { name: "Open Settings" })).toBeInTheDocument();
    expect(mock.calls.some((c) => c.path === "/api/v1/online/queue")).toBe(false);
  });
});
