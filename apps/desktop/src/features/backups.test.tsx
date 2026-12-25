import { pickOption } from "@/test/select";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppRoutes } from "@/app/App";
import { initI18n } from "@/lib/i18n";
import { SETTINGS, mockApi, sseResponse, type Mock } from "@/test/mockApi";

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

const PROJECTS = [{ id: "p1", name: "Biology course", created_at: "x" }, { id: "p2", name: "Thesis", created_at: "x" }];
const BACKUPS = [{ name: "biology-course-20261210T100000.scholardesk.zip", bytes: 12_000_000, project: "Biology course", createdAt: "2026-12-10T10:00:00Z", counts: { library_docs: 2, documents: 1, chats: 0, cards: 0, quizzes: 0 } }];
const base = (extra: Record<string, unknown> = {}) => ({ "GET /api/v1/projects": PROJECTS, "GET /api/v1/backups": BACKUPS, ...extra });
const posts = (m: Mock, path: string) => m.calls.filter((c) => c.method === "POST" && c.path === path);
const backups = () => screen.findByRole("region", { name: "Project backups" });
const dialog = (name: string) => screen.findByRole("dialog", { name });

describe("project backups (settings)", () => {
  it("backs up the chosen project and lists existing backups with their size and what is in them", async () => {
    const mock = mockApi(base({ "POST /api/v1/projects/p2/backup": { jobId: "bk" }, "GET /api/v1/jobs/bk/events": sseResponse([["progress", { progress: 0.5, message: "Saving chats" }], ["done", { result: { name: "thesis.scholardesk.zip", bytes: 1, counts: {} } }]]) }));
    renderAt("/settings/backups");
    const user = userEvent.setup();
    const sec = await backups();
    const list = await within(sec).findByRole("list", { name: "Backups on this computer" });
    expect(within(list).getByText("Biology course")).toBeInTheDocument();
    expect(list).toHaveTextContent("12 MB");
    expect(list).toHaveTextContent("2 papers and 1 document");
    await pickOption(user, within(sec).getByLabelText("Project"), "p2");
    await user.click(within(sec).getByRole("button", { name: "Back up" }));
    expect(await within(sec).findByText("Thesis is backed up.")).toBeInTheDocument();
    expect(posts(mock, "/api/v1/projects/p2/backup").length).toBe(1);
  });

  it("says when a backup is empty, and when making one was stopped", async () => {
    const mock = mockApi(base({ "POST /api/v1/projects/p1/backup": { jobId: "bk" }, "GET /api/v1/jobs/bk/events": sseResponse([["done", { result: { counts: { documents: 0, chats: 0 } } }]]) }));
    renderAt("/settings/backups");
    const user = userEvent.setup();
    const make = await screen.findByRole("button", { name: "Back up" });
    await user.click(make);
    expect(await screen.findByRole("alert")).toHaveTextContent("The backup of Biology course is empty");
    mock.routes["GET /api/v1/jobs/bk/events"] = sseResponse([["error", { error: "stop", cancelled: true }]]);
    await user.click(make);
    expect(await screen.findByText("Stopped. No backup was made.")).toBeInTheDocument();
  });

  it("stops a backup that is being made", async () => {
    let end: () => void = () => undefined;
    const stream = new ReadableStream<Uint8Array>({ start(c) { end = () => { c.enqueue(new TextEncoder().encode(`event: error\ndata: ${JSON.stringify({ error: "stop", cancelled: true })}\n\n`)); c.close(); }; } });
    const mock = mockApi(base({
      "POST /api/v1/projects/p1/backup": { jobId: "bk" }, "GET /api/v1/jobs/bk/events": new Response(stream, { status: 200, headers: { "content-type": "text/event-stream" } }),
      "POST /api/v1/jobs/bk/cancel": () => { end(); return { ok: true }; },
    }));
    renderAt("/settings/backups");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Back up" }));
    expect(await screen.findByText("Backing up Biology course")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Back up" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Stop" }));
    expect(await screen.findByText("Stopped. No backup was made.")).toBeInTheDocument();
    expect(posts(mock, "/api/v1/jobs/bk/cancel").length).toBe(1);
  });

  it("asks before it restores, from the list and from a path, and tells what it restored", async () => {
    const mock = mockApi(base({
      "POST /api/v1/projects/restore": { jobId: "rs" },
      "GET /api/v1/jobs/rs/events": () => sseResponse([["done", { result: { name: "Biology course (restored)", projectId: "p3", renamed: true } }]]),
    }));
    renderAt("/settings/backups");
    const user = userEvent.setup();
    const sec = await backups();
    await user.click(await within(sec).findByRole("button", { name: /^Restore Biology course,/ }));
    const first = await dialog("Restore Biology course?");
    expect(first).toHaveTextContent("Nothing is replaced or deleted.");
    await user.click(within(first).getByRole("button", { name: "Cancel" }));
    expect(posts(mock, "/api/v1/projects/restore").length).toBe(0);
    await user.click(within(sec).getByRole("button", { name: /^Restore Biology course,/ }));
    await user.click(within(await dialog("Restore Biology course?")).getByRole("button", { name: "Restore" }));
    expect(await within(sec).findByText(/Restored as “Biology course \(restored\)”/)).toBeInTheDocument();
    expect(posts(mock, "/api/v1/projects/restore")[0]!.body).toEqual({ name: BACKUPS[0]!.name });

    await user.type(within(sec).getByLabelText("Path of the backup file"), "/media/usb/thesis.scholardesk.zip");
    await user.click(within(sec).getByRole("button", { name: "Restore…" }));
    await user.click(within(await dialog("Restore thesis.scholardesk.zip?")).getByRole("button", { name: "Restore" }));
    await waitFor(() => expect(posts(mock, "/api/v1/projects/restore").length).toBe(2));
    expect(posts(mock, "/api/v1/projects/restore")[1]!.body).toEqual({ path: "/media/usb/thesis.scholardesk.zip" });
  });

  it("shows a readable error when a backup cannot be restored", async () => {
    mockApi(base({ "POST /api/v1/projects/restore": { jobId: "rs" }, "GET /api/v1/jobs/rs/events": sseResponse([["error", { error: "This is not a ScholarDesk backup file, or it is damaged." }]]) }));
    renderAt("/settings/backups");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: /^Restore Biology course,/ }));
    await user.click(within(await dialog("Restore Biology course?")).getByRole("button", { name: "Restore" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("The backup could not be restored. This is not a ScholarDesk backup file");
  });

  it("downloads a copy in a browser and deletes only after confirmation", async () => {
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:x", revokeObjectURL: vi.fn() }));
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    let kept = BACKUPS;
    const mock = mockApi(base({
      "GET /api/v1/backups": () => kept,
      [`GET /api/v1/backups/${BACKUPS[0]!.name}`]: new Response("PK", { status: 200 }),
      [`DELETE /api/v1/backups/${BACKUPS[0]!.name}`]: () => { kept = []; return { ok: true }; },
    }));
    renderAt("/settings/backups");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: /^Save a copy of Biology course,/ }));
    expect(await screen.findByText(`Copy saved: ${BACKUPS[0]!.name}`)).toBeInTheDocument();
    const ask = async () => {
      await user.click(screen.getByRole("button", { name: /^More for Biology course,/ }));
      await user.click(await screen.findByRole("menuitem", { name: "Delete" }));
      return dialog("Delete this backup?");
    };
    await user.click(within(await ask()).getByRole("button", { name: "Cancel" }));
    expect(mock.calls.some((c) => c.method === "DELETE")).toBe(false); // declined
    await user.click(within(await ask()).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(mock.calls.some((c) => c.method === "DELETE")).toBe(true));
    expect(await screen.findByText("No backups yet.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Backups on this computer" })).toHaveFocus(); // the row is gone
  });

  it("says when there is nothing to back up", async () => {
    mockApi({ "GET /api/v1/projects": [], "GET /api/v1/backups": [] });
    renderAt("/settings/backups");
    expect(await screen.findByText("There are no projects to back up yet.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Back up" })).not.toBeInTheDocument();
  });
});

describe("online research settings", () => {
  const puts = (m: Mock) => m.calls.filter((c) => c.method === "PUT" && c.path === "/api/v1/settings");

  it("saves the optional contact email when the field loses focus, not on every key", async () => {
    const mock = mockApi();
    renderAt("/settings/online");
    const user = userEvent.setup();
    const box = await screen.findByLabelText(/Contact email/);
    await user.type(box, "me@example.org");
    expect(puts(mock).length).toBe(0);
    await user.tab();
    await waitFor(() => expect(puts(mock)[0]?.body).toMatchObject({ ...SETTINGS, contact_email: "me@example.org" }));
    expect(await screen.findByText("Saved")).toBeInTheDocument();
  });

  it("does not save half an email address", async () => {
    const mock = mockApi();
    renderAt("/settings/online");
    const user = userEvent.setup();
    const box = await screen.findByLabelText(/Contact email/);
    await user.type(box, "me@example");
    await user.tab();
    expect(await screen.findByRole("alert")).toHaveTextContent("This email address is not complete, so it was not saved.");
    expect(box).toHaveValue("me@example"); // kept, to be finished
    expect(puts(mock).length).toBe(0);
    await user.type(box, ".org");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("puts a switch back when it cannot be saved, and tries again on request", async () => {
    let fail = true;
    const mock = mockApi({ "PUT /api/v1/settings": ({ body }: { body: unknown }) => (fail ? new Response(JSON.stringify({ detail: "The disk is full." }), { status: 500, headers: { "content-type": "application/json" } }) : body) });
    renderAt("/settings/online");
    const user = userEvent.setup();
    const on = await screen.findByRole("switch", { name: "Use the internet for research" });
    expect(on).toBeChecked();
    await user.click(on);
    expect(await screen.findByRole("alert")).toHaveTextContent("This change was not saved. The disk is full.");
    expect(on).toBeChecked(); // back to what is saved
    expect(screen.queryByText("Saved")).not.toBeInTheDocument();
    fail = false;
    await user.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(on).not.toBeChecked());
    expect(await screen.findByText("Saved")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(on).toHaveFocus();
    expect(puts(mock).at(-1)?.body).toMatchObject({ online_enabled: false });
  });
});
