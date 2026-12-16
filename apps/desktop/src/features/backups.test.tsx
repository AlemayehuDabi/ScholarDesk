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
const BACKUPS = [{ name: "biology-course-20261210T100000.scholardesk.zip", bytes: 12_000_000, project: "Biology course", createdAt: "2026-12-10T10:00:00Z", counts: {} }];
const base = (extra: Record<string, unknown> = {}) => ({ "GET /api/v1/projects": PROJECTS, "GET /api/v1/backups": BACKUPS, ...extra });
const posts = (m: Mock, path: string) => m.calls.filter((c) => c.method === "POST" && c.path === path);

describe("project backups (settings)", () => {
  it("backs up the chosen project and lists existing backups", async () => {
    const mock = mockApi(base({ "POST /api/v1/projects/p2/backup": { jobId: "bk" }, "GET /api/v1/jobs/bk/events": sseResponse([["progress", { progress: 0.5, message: "Saving chats" }], ["done", { result: { name: "thesis.scholardesk.zip", bytes: 1, counts: {} } }]]) }));
    renderAt("/settings");
    const user = userEvent.setup();
    const sec = await screen.findByRole("region", { name: "Project backups" });
    const list = await within(sec).findByRole("list", { name: "Backups on this computer" });
    expect(within(list).getByText("Biology course")).toBeInTheDocument();
    await pickOption(user, within(sec).getByLabelText("Project"), "p2");
    await user.click(within(sec).getByRole("button", { name: "Back up" }));
    expect(await within(sec).findByText("Backup saved: thesis.scholardesk.zip")).toBeInTheDocument();
    expect(posts(mock, "/api/v1/projects/p2/backup").length).toBe(1);
  });

  it("restores a backup from the list and from a path, and tells what it restored", async () => {
    const mock = mockApi(base({
      "POST /api/v1/projects/restore": { jobId: "rs" },
      "GET /api/v1/jobs/rs/events": sseResponse([["done", { result: { name: "Biology course (restored)", projectId: "p3", renamed: true } }]]),
    }));
    renderAt("/settings");
    const user = userEvent.setup();
    const sec = await screen.findByRole("region", { name: "Project backups" });
    await user.click(await within(sec).findByRole("button", { name: "Restore Biology course" }));
    expect(await within(sec).findByText("Restored as “Biology course (restored)”.")).toBeInTheDocument();
    expect(posts(mock, "/api/v1/projects/restore")[0]!.body).toEqual({ name: BACKUPS[0]!.name });
    await user.type(within(sec).getByLabelText("Path of the backup file"), "/media/usb/thesis.scholardesk.zip");
    await user.click(within(sec).getAllByRole("button", { name: "Restore" })[0]!);
    await waitFor(() => expect(posts(mock, "/api/v1/projects/restore").length).toBe(2));
    expect(posts(mock, "/api/v1/projects/restore")[1]!.body).toEqual({ path: "/media/usb/thesis.scholardesk.zip" });
  });

  it("shows a readable error when a backup cannot be restored", async () => {
    mockApi(base({ "POST /api/v1/projects/restore": { jobId: "rs" }, "GET /api/v1/jobs/rs/events": sseResponse([["error", { error: "This is not a ScholarDesk backup file, or it is damaged." }]]) }));
    renderAt("/settings");
    await userEvent.setup().click(await screen.findByRole("button", { name: "Restore Biology course" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Something went wrong: This is not a ScholarDesk backup file");
  });

  it("downloads a copy in a browser and deletes only after confirmation", async () => {
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:x", revokeObjectURL: vi.fn() }));
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
    const mock = mockApi(base({ [`GET /api/v1/backups/${BACKUPS[0]!.name}`]: new Response("PK", { status: 200 }), [`DELETE /api/v1/backups/${BACKUPS[0]!.name}`]: { ok: true } }));
    renderAt("/settings");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Save a copy of Biology course" }));
    expect(await screen.findByText(`Saved: ${BACKUPS[0]!.name}`)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Delete the backup of Biology course" }));
    expect(mock.calls.some((c) => c.method === "DELETE")).toBe(false); // declined
    await user.click(screen.getByRole("button", { name: "Delete the backup of Biology course" }));
    await waitFor(() => expect(mock.calls.some((c) => c.method === "DELETE")).toBe(true));
    expect(confirm).toHaveBeenCalledTimes(2);
  });

  it("says when there is nothing to back up", async () => {
    mockApi({ "GET /api/v1/projects": [], "GET /api/v1/backups": [] });
    renderAt("/settings");
    expect(await screen.findByText("There are no projects to back up yet.")).toBeInTheDocument();
  });
});

describe("online research settings", () => {
  it("saves the optional contact email when the field loses focus, not on every key", async () => {
    const mock = mockApi(base());
    renderAt("/settings");
    const user = userEvent.setup();
    const box = await screen.findByLabelText(/Contact email/);
    await waitFor(() => expect(box).toBeEnabled()); // the settings have loaded
    await user.type(box, "me@example.org");
    expect(mock.calls.filter((c) => c.method === "PUT" && c.path === "/api/v1/settings").length).toBe(0);
    await user.tab();
    await waitFor(() => expect(mock.calls.find((c) => c.method === "PUT")?.body).toMatchObject({ ...SETTINGS, contact_email: "me@example.org" }));
  });
});
