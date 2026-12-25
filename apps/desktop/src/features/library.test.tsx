import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppRoutes } from "@/app/App";
import { initI18n } from "@/lib/i18n";
import { DOC, mockApi, sseResponse, type Mock } from "@/test/mockApi";
import { excerpt, marks, ranges, sayError, sayStep, sayWarnings, shorten, tellsMore, wordsOf } from "./library/text";
import { useWork } from "./library/work";
import { useUi } from "@/stores/ui";
import { queryDefaults } from "@/lib/query";

const fresh = useWork.getState(); // what the library remembers between visits must not carry from one test to the next

function Where() { const l = useLocation(); return <div data-testid="where">{l.pathname + l.search}</div>; }
function renderAt(path: string) {
  const qc = new QueryClient({ defaultOptions: { ...queryDefaults, queries: { ...queryDefaults.queries, retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <AppRoutes /><Where />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
beforeEach(async () => {
  vi.unstubAllGlobals();
  useWork.setState(fresh, true);
  sessionStorage.clear();
  Object.assign(window, { innerWidth: 1280 });
  useUi.setState({ textScale: 1, sidebarOpen: true });
  await initI18n("en");
});

const sent = (m: Mock, method: string, path: string) => m.calls.filter((c) => c.method === method && c.path === path);
const refused = (status: number, detail: string) => () => new Response(JSON.stringify({ detail }), { status, headers: { "content-type": "application/json" } });
/** A job stream that stays open: `say` sends an event, `end` closes it. */
function openStream() {
  const out = new TextEncoder();
  let box!: ReadableStreamDefaultController<Uint8Array>;
  const body = new ReadableStream<Uint8Array>({ start: (c) => { box = c; } });
  return {
    reply: new Response(body, { headers: { "content-type": "text/event-stream" } }),
    say: (event: string, data: unknown) => act(async () => { box.enqueue(out.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)); }),
    end: () => act(async () => { box.close(); }),
  };
}
const rowOf = (title: string) => within(screen.getByRole("main")).getByTitle(title).closest("li")!;
const fileBox = () => screen.getByLabelText<HTMLInputElement>("Add documents", { selector: "input" });
const choose = (...files: File[]) => act(async () => { fireEvent.change(fileBox(), { target: { files } }); });
const collection = (id: string, name: string, doc_count = 0) => ({ id, name, doc_count, project_id: null });
const EMBEDDING = { installed: false, active_model: "hashing-v1", download_id: "e", size_bytes: 135e6, license: "MIT" };

describe("library", () => {
  it("says in an empty library what to drop and what it reads, and shows nothing to search", async () => {
    mockApi();
    renderAt("/library");
    expect(await screen.findByRole("heading", { name: "Drop your first documents here" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Choose files" })).toBeInTheDocument();
    expect(await screen.findByText(/ScholarDesk reads PDF, Word, PowerPoint, EPUB, text and Markdown files\./)).toBeInTheDocument(); // no OCR: no photos
    expect(screen.getByText("Photos and scanned pages need text recognition, which is not installed.")).toBeInTheDocument();
    expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();
  });

  it("offers the search model on one line, shows how far it is and can stop it", async () => {
    const job = openStream();
    const mock = mockApi({ "GET /api/v1/models/embedding": EMBEDDING, "POST /api/v1/models/embedding/download": { jobId: "emb" }, "GET /api/v1/jobs/emb/events": () => job.reply, "POST /api/v1/jobs/emb/cancel": {} });
    renderAt("/library");
    await userEvent.setup().click(await screen.findByRole("button", { name: "Download (135 MB)" }));
    await job.say("progress", { progress: 0.4, message: "half" });
    expect(await screen.findByText("Downloading the search model, 68 MB of 135 MB")).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole("button", { name: "Stop" }));
    expect(sent(mock, "POST", "/api/v1/jobs/emb/cancel")).toHaveLength(1);
    await job.say("error", { error: "cancelled", cancelled: true });
    await job.end();
    expect(await screen.findByRole("button", { name: "Download (135 MB)" })).toBeInTheDocument(); // stopped is not a failure
  });

  it("does not offer to stop while the documents are prepared for the new model", async () => {
    const job = openStream();
    mockApi({ "GET /api/v1/models/embedding": EMBEDDING, "POST /api/v1/models/embedding/download": { jobId: "emb" }, "GET /api/v1/jobs/emb/events": () => job.reply });
    renderAt("/library");
    await userEvent.setup().click(await screen.findByRole("button", { name: "Download (135 MB)" }));
    await job.say("progress", { progress: 0.9, message: "Indexing 1 of 2 passages" });
    expect(await screen.findByText("Preparing your documents for the search model")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Stop" })).not.toBeInTheDocument();
    await job.say("done", { result: {} });
    await job.end();
  });

  it("says why the search model did not arrive, tries again and says when it is there", async () => {
    let answer: [string, unknown][] = [["error", { error: "Connection reset" }]];
    const mock = mockApi({ "GET /api/v1/models/embedding": EMBEDDING, "POST /api/v1/models/embedding/download": { jobId: "emb" }, "GET /api/v1/jobs/emb/events": () => sseResponse(answer) });
    renderAt("/library");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Download (135 MB)" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("The search model was not downloaded. Check your internet connection and try again.");
    answer = [["done", { result: {} }]];
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Search now also finds passages that mean the same.")).toBeInTheDocument();
    expect(sent(mock, "POST", "/api/v1/models/embedding/download")).toHaveLength(2);
  });

  it("says how a file is only when it is not simply ready, and the whole row opens a ready one", async () => {
    mockApi({
      "GET /api/v1/library": [
        DOC({ original_name: "smith-2020.pdf", warnings: ["page 3 has no text and needs OCR (install the OCR component)", "page 4 has no text and needs OCR (install the OCR component)", "page 9 has no text and needs OCR (install the OCR component)"] }),
        DOC({ id: "d2", title: "Broken", original_name: "broken.pdf", status: "error", error: "This file could not be read (FileDataError). It may be damaged or password protected." }),
        DOC({ id: "d3", title: "Slides", original_name: "slides.pptx", status: "embedding" }),
        DOC({ id: "d4", title: "Old", original_name: "old.pdf", status: "parsing", created_at: "2000-01-01T00:00:00Z" }),
        DOC({ id: "d5", title: "Halted", original_name: "halted.pdf", status: "error", error: "JobCancelled: " }),
        DOC({ id: "d6", title: "My notes, week 9", original_name: "my-notes-week-9.md" }),
      ],
    });
    renderAt("/library");
    expect(await within(await screen.findByRole("main")).findByRole("link", { name: "Biology" })).toHaveAttribute("href", "/reader/d1");
    expect(screen.queryByText("Ready")).not.toBeInTheDocument();
    expect(within(rowOf("Biology")).getByText("Pages 3–4 and 9 are scans without text. Search and answers leave them out.")).toBeInTheDocument();
    expect(within(rowOf("Broken")).getByText("This file is damaged or needs a password. Add a copy that opens without one.")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument(); // an old failure is not announced on every visit
    expect(within(rowOf("Broken")).getByRole("button", { name: "Try again: Broken" })).toBeInTheDocument();
    expect(within(rowOf("Slides")).getByText("Preparing search")).toBeInTheDocument();
    for (const stopped of ["Old", "Halted"]) expect(within(rowOf(stopped)).getByText("Reading was stopped before it was finished.")).toBeInTheDocument();
    for (const no of ["Broken", "Slides", "Old"]) expect(screen.queryByRole("link", { name: no })).not.toBeInTheDocument(); // not read: cannot open yet
    expect(within(rowOf("Biology")).getByText("smith-2020.pdf")).toBeInTheDocument(); // tells more than the title
    expect(within(rowOf("My notes, week 9")).queryByText("my-notes-week-9.md")).not.toBeInTheDocument(); // says nothing new
    await userEvent.setup().click(within(rowOf("Biology")).getByRole("button", { name: "Ask about Biology" }));
    expect(screen.getByTestId("where")).toHaveTextContent("/chat?mode=qa&doc=d1");
  });

  it("reads a failed file again and shows how far it is", async () => {
    const job = openStream();
    const mock = mockApi({ "GET /api/v1/library": [DOC({ status: "error", error: "ValueError: x" })], "POST /api/v1/library/d1/reingest": { jobId: "again" }, "GET /api/v1/jobs/again/events": () => job.reply });
    renderAt("/library");
    await userEvent.setup().click(await screen.findByRole("button", { name: "Try again: Biology" }));
    expect(sent(mock, "POST", "/api/v1/library/d1/reingest")).toHaveLength(1);
    await job.say("progress", { progress: 0.2, message: "Reading page 4 of 10" });
    expect(await screen.findByRole("progressbar", { name: "Reading page 4 of 10" })).toHaveAttribute("aria-valuenow", "20");
    await job.say("error", { error: "ValueError: again", cancelled: false });
    await job.end();
    expect(await screen.findByRole("alert")).toHaveTextContent("Something went wrong while reading this file."); // it failed while being watched
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
  });

  it("adds files straight into the open collection, one after another, and follows the reading", async () => {
    const mock = mockApi({
      "GET /api/v1/collections": [collection("c1", "Thesis")],
      "POST /api/v1/library/upload": { docId: "d9", jobId: "ing", duplicate: false },
      "GET /api/v1/jobs/ing/events": () => sseResponse([["done", { result: {} }]]),
    });
    renderAt("/library");
    await userEvent.setup().click(await screen.findByRole("button", { name: "Thesis, 0 documents" }));
    expect(await screen.findByRole("heading", { name: /Nothing in .?Thesis.? yet/ })).toBeInTheDocument(); // named, though the library is empty too
    await choose(new File(["%PDF"], "a.pdf"), new File(["%PDF"], "b.pdf"));
    await waitFor(() => expect(sent(mock, "GET", "/api/v1/jobs/ing/events")).toHaveLength(2));
    const uploads = vi.mocked(fetch).mock.calls.filter(([url]) => String(url).endsWith("/library/upload"));
    expect(uploads.map(([, init]) => (init!.body as FormData).get("collection_id"))).toEqual(["c1", "c1"]);
  });

  it("does not copy a file it cannot read or a folder, and says why", async () => {
    const mock = mockApi();
    renderAt("/library");
    await screen.findByText("Photos and scanned pages need text recognition, which is not installed."); // the readable kinds are known
    await choose(new File(["x"], "table.xyz"));
    expect(await screen.findByText(/Not added: .?table\.xyz.?\. ScholarDesk reads PDF/)).toBeInTheDocument();
    fireEvent.drop(screen.getByRole("button", { name: "Choose files" }), { dataTransfer: { types: ["Files"], files: [new File([], "Seminar")], items: [{ kind: "file", webkitGetAsEntry: () => ({ isDirectory: true }) }] } });
    expect(await screen.findByText(/Not added: .?Seminar.?\. Folders cannot be added, but the files in them can\./)).toBeInTheDocument();
    expect(sent(mock, "POST", "/api/v1/library/upload")).toHaveLength(0);
  });

  it("says which file is there already, with a way to open it", async () => {
    mockApi({ "POST /api/v1/library/upload": { docId: "d1", jobId: null, duplicate: true } });
    renderAt("/library");
    await screen.findByRole("button", { name: "Choose files" });
    await choose(new File(["x"], "a.pdf"));
    const link = await screen.findByRole("link", { name: /a\.pdf/ });
    expect(link).toHaveAttribute("href", "/reader/d1");
    expect(screen.getByText("Already in your library:", { exact: false })).toBeInTheDocument();
  });

  it("keeps a file that could not be saved for another try", async () => {
    let answers = 0;
    const mock = mockApi({ "POST /api/v1/library/upload": () => (answers++ ? { docId: "d9", jobId: null, duplicate: false } : refused(507, "The disk is full.")()) });
    renderAt("/library");
    await screen.findByRole("button", { name: "Choose files" });
    await choose(new File(["x"], "a.pdf"));
    expect(await screen.findByRole("alert")).toHaveTextContent(/Not added: .?a\.pdf.?\. The disk is full\./);
    await userEvent.setup().click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
    expect(sent(mock, "POST", "/api/v1/library/upload")).toHaveLength(2);
  });

  it("tries a file again without losing what is said about the others, and not into a collection that is gone", async () => {
    let answers = 0, shelves = [collection("c1", "Thesis")];
    mockApi({
      "GET /api/v1/collections": () => shelves,
      "DELETE /api/v1/collections/c1": () => { shelves = []; return { ok: true }; },
      "POST /api/v1/library/upload": () => (answers++ ? { docId: "d9", jobId: null, duplicate: false } : refused(507, "The disk is full.")()),
    });
    renderAt("/library");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Thesis, 0 documents" }));
    await waitFor(() => expect(fileBox().accept).toContain(".pdf")); // the readable kinds are known
    await choose(new File(["x"], "a.pdf"), new File(["x"], "table.xyz"));
    expect(await screen.findByRole("alert")).toHaveTextContent("The disk is full.");
    await user.click(within(screen.getByRole("group", { name: "Thesis" })).getByRole("button", { name: "More" }));
    await user.click(await screen.findByRole("menuitem", { name: "Delete collection" }));
    await user.click(screen.getByRole("button", { name: "Delete collection" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: /^Thesis/ })).not.toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
    expect(screen.getByText(/Not added: .?table\.xyz/)).toBeInTheDocument();
    const uploads = vi.mocked(fetch).mock.calls.filter(([url]) => String(url).endsWith("/library/upload"));
    expect(uploads.map(([, init]) => (init!.body as FormData).get("collection_id"))).toEqual(["c1", null]);
  });

  it("follows a reading again after the window was loaded anew, and does not call it stopped", async () => {
    sessionStorage.setItem("scholardesk-reading", JSON.stringify({ d1: "ing" }));
    const job = openStream();
    mockApi({ "GET /api/v1/library": [DOC({ status: "parsing", created_at: "2000-01-01T00:00:00Z" })], "GET /api/v1/jobs/ing/events": () => job.reply });
    renderAt("/library");
    await job.say("progress", { progress: 0.5, message: "Reading page 5 of 10" });
    expect(await screen.findByRole("progressbar", { name: "Reading page 5 of 10" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Try again/ })).not.toBeInTheDocument();
    await job.say("done", { result: {} });
    await job.end();
    await waitFor(() => expect(sessionStorage.getItem("scholardesk-reading")).toBe("{}"));
  });

  it("calls a reading stopped when its job is not known any more", async () => {
    sessionStorage.setItem("scholardesk-reading", JSON.stringify({ d1: "gone" }));
    mockApi({ "GET /api/v1/library": [DOC({ status: "parsing", created_at: "2000-01-01T00:00:00Z" })] });
    renderAt("/library");
    expect(await screen.findByRole("button", { name: "Try again: Biology" })).toBeInTheDocument();
    await waitFor(() => expect(sessionStorage.getItem("scholardesk-reading")).toBe("{}"));
  });

  it("goes on searching when the computer loses the internet, since the library is on it", async () => {
    mockApi({ "GET /api/v1/library": [DOC()], "GET /api/v1/library/search": { grounded: false, hits: [] } });
    renderAt("/library");
    const box = await screen.findByRole("searchbox");
    window.dispatchEvent(new Event("offline"));
    try {
      await userEvent.setup().type(box, "cells");
      expect(await screen.findByRole("heading", { name: /Nothing found for/ }, { timeout: 3000 })).toBeInTheDocument();
    } finally { window.dispatchEvent(new Event("online")); }
  });

  it("takes files dropped anywhere on the page", async () => {
    const mock = mockApi({ "GET /api/v1/library": [DOC()], "POST /api/v1/library/upload": { docId: "d9", jobId: null, duplicate: false } });
    renderAt("/library");
    const row = await within(await screen.findByRole("main")).findByRole("link", { name: "Biology" });
    const dataTransfer = { types: ["Files"], files: [new File(["x"], "a.pdf")], items: [] };
    fireEvent.dragEnter(row, { dataTransfer });
    expect(screen.getByText("Drop to add to your library")).toBeInTheDocument();
    fireEvent.dragEnter(row.parentElement!, { dataTransfer }); // moving over a part of the page keeps the answer up
    fireEvent.dragLeave(row, { dataTransfer });
    expect(screen.getByText("Drop to add to your library")).toBeInTheDocument();
    fireEvent.drop(row, { dataTransfer });
    expect(screen.queryByText("Drop to add to your library")).not.toBeInTheDocument();
    await waitFor(() => expect(sent(mock, "POST", "/api/v1/library/upload")).toHaveLength(1));
  });

  it("deletes a document from its more menu, only after asking", async () => {
    const mock = mockApi({ "GET /api/v1/library": [DOC()], "DELETE /api/v1/library/d1": { ok: true } });
    renderAt("/library");
    const user = userEvent.setup();
    const open = async () => {
      await user.click(within(await screen.findByRole("group", { name: "Biology" })).getByRole("button", { name: "More" }));
      await user.click(await screen.findByRole("menuitem", { name: "Delete document" }));
    };
    await open();
    expect(screen.getByRole("dialog")).toHaveTextContent("Your highlights and notes in it are deleted too. Files elsewhere on your computer are not touched.");
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(sent(mock, "DELETE", "/api/v1/library/d1")).toHaveLength(0);
    await open();
    await user.click(screen.getByRole("button", { name: "Delete document" }));
    await waitFor(() => expect(sent(mock, "DELETE", "/api/v1/library/d1")).toHaveLength(1));
  });

  it("finds passages, marks the words and leads to the exact place", async () => {
    const hit = { docId: "d1", title: "Biology", slide: null, pageEnd: 3, score: 0.1, boxes: [] };
    mockApi({
      "GET /api/v1/library": [DOC()],
      "GET /api/v1/library/search": { grounded: true, hits: [{ ...hit, chunkId: "c7", page: 3, heading: "C4 plants", text: "C4 plants separate carbon fixation in space." }, { ...hit, chunkId: "c8", page: 5, heading: "Summary", text: "Plants with the C4 path waste less." }] },
    });
    renderAt("/library");
    await userEvent.setup().type(await screen.findByRole("searchbox", { name: "Search all documents" }), "C4 plants");
    const link = await screen.findByRole("link", { name: /separate carbon fixation/ }, { timeout: 3000 });
    expect(link).toHaveTextContent("C4 plants separate carbon fixation in space."); // the heading does not swallow the start of the sentence
    expect(link).toHaveAttribute("href", "/reader/d1?page=3&hl=c7");
    expect(screen.getByText("2 passages found")).toBeInTheDocument();
    expect(screen.getAllByRole("heading", { name: "Biology" })).toHaveLength(1); // two passages of one document, named once
    expect([...link.querySelectorAll("mark")].map((m) => m.textContent)).toEqual(["C4", "plants", "C4", "plants"]);
  });

  it("says when nothing is found and how to leave the search", async () => {
    mockApi({
      "GET /api/v1/library": [DOC()], "GET /api/v1/collections": [collection("c1", "Thesis", 1)],
      "GET /api/v1/library/search": { grounded: false, hits: [{ chunkId: "c7", docId: "d1", title: "Biology", page: 1, slide: null, heading: "", text: "Something else entirely." }] },
    });
    renderAt("/library");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Thesis, 1 document" }));
    await user.type(screen.getByRole("searchbox", { name: /Search in .?Thesis/ }), "quantum");
    expect(await screen.findByRole("heading", { name: /Nothing found for .*quantum/ }, { timeout: 3000 })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "The closest passages" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Search all documents" }));
    expect(screen.getByRole("searchbox", { name: "Search all documents" })).toHaveValue("quantum");
    await user.click(await screen.findByRole("button", { name: "Clear search" }, { timeout: 3000 }));
    expect(await within(screen.getByRole("main")).findByRole("link", { name: "Biology" })).toBeInTheDocument();
    expect(screen.getByRole("searchbox")).toHaveValue("");
  });

  it("makes a collection in place and opens it", async () => {
    const made: unknown[] = [];
    const mock = mockApi({ "GET /api/v1/library": [DOC()], "GET /api/v1/collections": () => made, "POST /api/v1/collections": () => { made.push(collection("c1", "Biology 101")); return made[0]; } });
    renderAt("/library");
    const user = userEvent.setup();
    const add = await screen.findByRole("button", { name: "New collection" });
    await user.click(add);
    await user.keyboard("{Escape}");
    expect(screen.queryByLabelText("Collection name")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "New collection" })).toHaveFocus();
    await user.click(screen.getByRole("button", { name: "New collection" }));
    await user.type(screen.getByLabelText("Collection name"), "Biology 101{Enter}");
    expect(sent(mock, "POST", "/api/v1/collections")[0]!.body).toEqual({ name: "Biology 101", project_id: null });
    expect(await screen.findByRole("searchbox", { name: /Search in .?Biology 101/ })).toBeInTheDocument();
  });

  it("deletes a collection only after saying that its documents stay", async () => {
    const mock = mockApi({ "GET /api/v1/library": [DOC()], "GET /api/v1/collections": [collection("c1", "Thesis", 1)], "DELETE /api/v1/collections/c1": { ok: true } });
    renderAt("/library");
    const user = userEvent.setup();
    await user.click(within(await screen.findByRole("group", { name: "Thesis" })).getByRole("button", { name: "More" }));
    await user.click(await screen.findByRole("menuitem", { name: "Delete collection" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("Its documents stay in your library.");
    expect(sent(mock, "DELETE", "/api/v1/collections/c1")).toHaveLength(0);
    await user.click(screen.getByRole("button", { name: "Delete collection" }));
    await waitFor(() => expect(sent(mock, "DELETE", "/api/v1/collections/c1")).toHaveLength(1));
    expect(sent(mock, "DELETE", "/api/v1/library/d1")).toHaveLength(0);
  });

  it("keeps the column in the smallest window, since choosing a collection is one click there too", async () => {
    Object.assign(window, { innerWidth: 900 });
    mockApi({ "GET /api/v1/collections": [collection("c1", "Thesis", 1)] });
    renderAt("/library");
    expect(await within(await screen.findByRole("navigation", { name: "Collections" })).findByRole("button", { name: "Thesis, 1 document" })).toBeInTheDocument();
  });

  it("keeps the collections in reach as a menu where large text leaves no room for the column", async () => {
    Object.assign(window, { innerWidth: 900 });
    useUi.setState({ textScale: 1.25 });
    mockApi({
      "GET /api/v1/library": ({ url }: { url: URL }) => (url.searchParams.get("collection_id") ? [DOC()] : [DOC(), DOC({ id: "d2", title: "Chemistry" })]),
      "GET /api/v1/collections": [collection("c1", "Thesis", 1)],
    });
    renderAt("/library");
    const user = userEvent.setup();
    await screen.findByRole("link", { name: "Chemistry" });
    expect(screen.queryByRole("navigation", { name: "Collections" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Collections: All documents" }));
    expect(screen.getByRole("menuitem", { name: "New collection" })).toBeInTheDocument();
    await user.click(screen.getByRole("menuitem", { name: /Thesis.*\(1\)/ }));
    await waitFor(() => expect(screen.queryByRole("link", { name: "Chemistry" })).not.toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: /Collections: Thesis/ }));
    expect(screen.getByRole("menuitem", { name: "Delete collection" })).toBeInTheDocument();
  });

  it("says when the collections or the list cannot be loaded and tries again", async () => {
    Object.assign(window, { innerWidth: 900 });
    useUi.setState({ textScale: 1.25 });
    let down = true;
    mockApi({
      "GET /api/v1/library": () => (down ? refused(500, "no")() : [DOC()]),
      "GET /api/v1/collections": () => (down ? refused(500, "no")() : []),
    });
    renderAt("/library");
    expect(await screen.findByText("Your documents could not be loaded.")).toBeInTheDocument();
    expect(screen.getByText("Collections could not be loaded.")).toBeInTheDocument();
    down = false;
    const user = userEvent.setup();
    for (const retry of screen.getAllByRole("button", { name: "Try again" })) await user.click(retry);
    expect(await within(screen.getByRole("main")).findByRole("link", { name: "Biology" })).toBeInTheDocument();
    expect(screen.queryByText("Collections could not be loaded.")).not.toBeInTheDocument();
  });
});

describe("what the library says about a file", () => {
  const t = (await_: string, values?: Record<string, unknown>) => `${await_}${values ? ` ${Object.values(values).join("/")}` : ""}`;

  it("turns the backend's sentences into ones a person can act on", () => {
    expect(sayError("This file could not be read (FileDataError). It may be damaged or password protected.", t)).toBe("why.damaged");
    expect(sayError("No readable text was found in this document. page 1 has no text and needs OCR (install the OCR component).", t)).toBe("why.scan");
    expect(sayError("Reading text from photos needs the OCR component, which is not installed.", t)).toBe("why.photo");
    expect(sayError("ValueError: could not convert", t)).toBe("why.other");
    expect(sayError("Your disk is full.", t)).toBe("Your disk is full.");
    expect(sayStep("Running OCR on page 14", "ocr", t)).toBe("reading.scan 14");
    expect(sayStep("Indexing 48 of 80 passages", "embedding", t)).toBe("reading.passages 48/80");
    expect(sayStep("", "queued", t)).toBe("status.queued");
  });

  it("says the pages without text once, in as few words as it can", () => {
    expect(ranges([9, 3, 4, 5, 3], t, "en")).toBe("3–5 and 9");
    expect(sayWarnings(["page 2 has no text and needs OCR", "page 1 has no text and needs OCR", "Odd fonts"], t, "en")).toEqual(["scans 2/1–2", "Odd fonts"]);
  });

  it("repeats a file name only when it tells more than the title, and keeps both ends of a long one", () => {
    expect(tellsMore("My notes, week 9", "my-notes-week-09.md")).toBe(false);
    expect(tellsMore("Stomatal traits", "nakamura-2011.pdf")).toBe(true);
    expect(tellsMore("Report 100", "report-10.pdf")).toBe(true);
    expect(shorten(`${"a".repeat(60)}-final.pdf`)).toBe(`${"a".repeat(28)}…${"a".repeat(6)}-final.pdf`);
  });

  it("finds the words in a passage whatever their case or accents, and not inside other words", () => {
    const hits = (text: string, query: string) => marks(text, wordsOf(query)).filter((p) => p.hit).map((p) => p.text);
    expect(hits("Photosynthèse et PHOTOSYNTHESE", "photosynthese")).toEqual(["Photosynthèse", "PHOTOSYNTHESE"]);
    expect(hits("Stomata and stomatal pores", "stomata")).toEqual(["Stomata", "stomatal"]);
    expect(hits("ATP is made at night, patpat", "atp")).toEqual(["ATP"]);
    expect(wordsOf("what is the RuBisCO")).toEqual(["rubisco"]);
  });

  it("shows a passage from a little before the words, keeping the lines of slides", () => {
    const slide = excerpt({ heading: "Light", text: "Light\nAbsorbs light\nSplits water", page: null, slide: 2 }, ["water"]);
    expect(slide).toBe("Absorbs light\nSplits water");
    expect(excerpt({ heading: "", text: "one line\nends here. 3", page: 3, slide: null }, [])).toBe("one line ends here.");
    expect(excerpt({ heading: "C4 plants", text: "C4 plants separate the steps.", page: 1, slide: null }, [])).toBe("C4 plants separate the steps."); // a sentence, not a heading
    expect(excerpt({ heading: "", text: `${"word ".repeat(60)}needle ${"x".repeat(100)}`, page: 1, slide: null }, ["needle"])).toMatch(/^… .*needle/);
    // cut by the backend at 400 letters: a half word goes, but not a whole passage written without spaces
    expect(excerpt({ heading: "", text: `${"word ".repeat(79)}halfw`, page: null, slide: null }, [])).toMatch(/word …$/);
    expect(excerpt({ heading: "", text: `第3章 ${"光合作用".repeat(100)}`, page: null, slide: null }, [])).toHaveLength(406);
  });
});
