import { pickOption } from "@/test/select";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppRoutes, Gate } from "@/app/App";
import { initI18n } from "@/lib/i18n";
import { SETTINGS, mockApi, sseResponse, type Mock } from "@/test/mockApi";

function renderAt(path: string, onboarding = false) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>{onboarding ? <Gate /> : <AppRoutes />}</MemoryRouter>
    </QueryClientProvider>,
  );
}
beforeEach(async () => { vi.unstubAllGlobals(); await initI18n("en"); });
afterEach(() => { vi.restoreAllMocks(); });

const IDLE_HOST = { running: false, name: "", code: "", port: 0, addresses: [] as string[], model: "", concurrency: 2, active: 0, waiting: 0, served: 0, students: [] as unknown[] };
const RUNNING = { ...IDLE_HOST, running: true, name: "Room 12", code: "K7M2QX", port: 8766, addresses: ["192.168.1.20:8766"], model: "qwen3-4b", active: 1, waiting: 2, served: 17, students: [{ id: "s1", name: "Alice", ip: "192.168.1.31", requests: 4, inflight: 1, idleSeconds: 0 }, { id: "s2", name: "Bob", ip: "192.168.1.32", requests: 2, inflight: 0, idleSeconds: 12 }] };
const NOT_CONNECTED = { saved: false, connected: false };
const status = (host = IDLE_HOST, client: Record<string, unknown> = NOT_CONNECTED) => ({ host, client });
const posts = (m: Mock, path: string) => m.calls.filter((c) => c.method === "POST" && c.path === path);

describe("Classroom: teacher (host)", () => {
  it("starts a class and shows the code, addresses, queue and students", async () => {
    let running = false;
    const mock = mockApi({
      "GET /api/v1/classroom/status": () => status(running ? RUNNING : IDLE_HOST),
      "POST /api/v1/classroom/host/start": () => { running = true; return RUNNING; },
    });
    renderAt("/settings");
    const user = userEvent.setup();
    const sec = await screen.findByRole("region", { name: "Classroom" });
    await user.type(await within(sec).findByLabelText("Class name"), "Room 12");
    await pickOption(user, within(sec).getByLabelText("Answer at the same time"), "3");
    await user.click(within(sec).getByRole("button", { name: "Start the class" }));
    expect(posts(mock, "/api/v1/classroom/host/start")[0]!.body).toEqual({ name: "Room 12", port: 8766, concurrency: 3 });
    expect(await within(sec).findByText("K7M2QX")).toBeInTheDocument();
    expect(within(sec).getByText("192.168.1.20:8766")).toBeInTheDocument();
    const q = within(sec).getByRole("group", { name: "Queue" });
    expect(within(q).getByText("1 running")).toBeInTheDocument();
    expect(within(q).getByText("2 waiting")).toBeInTheDocument();
    expect(within(q).getByText("17 answered")).toBeInTheDocument();
    const list = within(sec).getByRole("region", { name: "Students" });
    expect(within(list).getByText("Alice")).toBeInTheDocument();
    expect(within(list).getByText("working · 4 questions")).toBeInTheDocument();
    expect(within(list).getByText("idle 12 s · 2 questions")).toBeInTheDocument();
    expect(within(sec).queryByRole("heading", { name: "Join a class" })).not.toBeInTheDocument(); // a host does not also join
  });

  it("removes a student, gets a new code, and stops the class", async () => {
    const mock = mockApi({
      "GET /api/v1/classroom/status": status(RUNNING), "DELETE /api/v1/classroom/host/students/s1": RUNNING,
      "POST /api/v1/classroom/host/rotate-code": { ...RUNNING, code: "ZZZ999" }, "POST /api/v1/classroom/host/stop": IDLE_HOST,
    });
    renderAt("/settings");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Remove Alice" }));
    await waitFor(() => expect(mock.calls.some((c) => c.method === "DELETE" && c.path === "/api/v1/classroom/host/students/s1")).toBe(true));
    await user.click(screen.getByRole("button", { name: "New code" }));
    await user.click(screen.getByRole("button", { name: "Stop the class" }));
    await waitFor(() => expect(posts(mock, "/api/v1/classroom/host/stop").length).toBe(1));
    expect(posts(mock, "/api/v1/classroom/host/rotate-code").length).toBe(1);
  });

  it("says plainly what the host receives, and shows why starting failed", async () => {
    mockApi({ "GET /api/v1/classroom/status": status(), "POST /api/v1/classroom/host/start": () => new Response(JSON.stringify({ detail: "Choose a model first: the host needs a model on this computer." }), { status: 409, headers: { "content-type": "application/json" } }) });
    renderAt("/settings");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Start the class" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Choose a model first");
  });

  it("is hidden when the classroom feature flag is off", async () => {
    mockApi({ "GET /api/v1/settings": { ...SETTINGS, feature_flags: { classroom: false } }, "GET /api/v1/classroom/status": status() });
    renderAt("/settings");
    await screen.findByRole("heading", { name: "Settings" });
    await waitFor(() => expect(screen.queryByRole("region", { name: "Classroom" })).not.toBeInTheDocument());
  });
});

describe("Classroom: student (join)", () => {
  it("finds classes on the network, fills the address, and connects with the code", async () => {
    let joined = false;
    const mock = mockApi({
      "GET /api/v1/classroom/status": () => status(IDLE_HOST, joined ? { saved: true, connected: true, hostName: "Room 12", model: "qwen3-4b" } : NOT_CONNECTED),
      "POST /api/v1/classroom/discover": { jobId: "ds" },
      "GET /api/v1/jobs/ds/events": sseResponse([["done", { result: { hosts: [{ name: "Room 12", host: "192.168.1.20", port: 8766, model: "qwen3-4b" }] } }]]),
      "POST /api/v1/classroom/join": () => { joined = true; return status(IDLE_HOST, { saved: true, connected: true, hostName: "Room 12" }); },
    });
    renderAt("/settings");
    const user = userEvent.setup();
    const sec = await screen.findByRole("region", { name: "Classroom" });
    expect(await within(sec).findByText(/sent to the teacher's computer/)).toBeInTheDocument(); // the privacy note is always shown
    await user.click(within(sec).getByRole("button", { name: "Look for classes on this network" }));
    await user.click(await within(sec).findByRole("button", { name: /Room 12/ }));
    expect(within(sec).getByLabelText("Teacher's address")).toHaveValue("192.168.1.20");
    await user.type(within(sec).getByLabelText("Class code"), "k7m2qx");
    expect(within(sec).getByLabelText("Class code")).toHaveValue("K7M2QX"); // codes are shown in capitals
    await user.type(within(sec).getByLabelText("Your name"), "Alice");
    await user.click(within(sec).getByRole("button", { name: "Connect" }));
    expect(await within(sec).findByText("Connected to Room 12")).toBeInTheDocument();
    expect(posts(mock, "/api/v1/classroom/join")[0]!.body).toEqual({ host: "192.168.1.20", port: 8766, code: "K7M2QX", name: "Alice" });
    expect(within(sec).queryByRole("heading", { name: "Share this computer's model with a class" })).not.toBeInTheDocument(); // a student does not also host
  });

  it("works with a typed address when nothing is found, and explains a wrong code", async () => {
    const mock = mockApi({
      "GET /api/v1/classroom/status": status(), "POST /api/v1/classroom/discover": { jobId: "ds" },
      "GET /api/v1/jobs/ds/events": sseResponse([["done", { result: { hosts: [] } }]]),
      "POST /api/v1/classroom/join": () => new Response(JSON.stringify({ detail: "That code is not right. Check it with your teacher." }), { status: 409, headers: { "content-type": "application/json" } }),
    });
    renderAt("/settings");
    const user = userEvent.setup();
    const sec = await screen.findByRole("region", { name: "Classroom" });
    await user.click(await within(sec).findByRole("button", { name: "Look for classes on this network" }));
    expect(await within(sec).findByText(/No class was found/)).toBeInTheDocument();
    const connect = within(sec).getByRole("button", { name: "Connect" });
    expect(connect).toBeDisabled();
    await user.type(within(sec).getByLabelText("Teacher's address"), "192.168.1.20");
    await user.type(within(sec).getByLabelText("Class code"), "AAAAAA");
    await user.click(connect);
    expect(await within(sec).findByRole("alert")).toHaveTextContent("That code is not right");
    expect(posts(mock, "/api/v1/classroom/join")[0]!.body).toMatchObject({ host: "192.168.1.20", port: 8766, name: "Student" });
  });

  it("leaves the class", async () => {
    let left = false;
    const mock = mockApi({
      "GET /api/v1/classroom/status": () => status(IDLE_HOST, left ? NOT_CONNECTED : { saved: true, connected: true, hostName: "Room 12", model: "qwen3-4b" }),
      "POST /api/v1/classroom/leave": () => { left = true; return status(); },
    });
    renderAt("/settings");
    const user = userEvent.setup();
    expect(await screen.findByText("Model: qwen3-4b")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Leave the class" }));
    await waitFor(() => expect(posts(mock, "/api/v1/classroom/leave").length).toBe(1));
    expect(await screen.findByRole("button", { name: "Connect" })).toBeInTheDocument();
  });

  it("reminds a returning student which class they were in", async () => {
    mockApi({ "GET /api/v1/classroom/status": status(IDLE_HOST, { saved: true, connected: false, hostName: "Room 12" }) });
    renderAt("/settings");
    expect(await screen.findByText(/You were connected to Room 12/)).toBeInTheDocument();
  });
});

describe("Classroom in onboarding", () => {
  it("offers to connect to a host instead of downloading a model, and counts that as having a model", async () => {
    let joined = false;
    mockApi({
      "GET /api/v1/settings": { ...SETTINGS, onboarding_done: false },
      "GET /api/v1/classroom/status": () => status(IDLE_HOST, joined ? { saved: true, connected: true, hostName: "Room 12" } : NOT_CONNECTED),
      "POST /api/v1/classroom/join": () => { joined = true; return status(IDLE_HOST, { saved: true, connected: true, hostName: "Room 12" }); },
    });
    renderAt("/", true);
    const user = userEvent.setup();
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Continue" }));
    await user.click(within(dialog).getByRole("button", { name: "Continue" }));
    await user.click(await within(dialog).findByRole("button", { name: "Connect to a Classroom host" }));
    await user.type(within(dialog).getByLabelText("Teacher's address"), "192.168.1.20");
    await user.type(within(dialog).getByLabelText("Class code"), "K7M2QX");
    await user.click(within(dialog).getByRole("button", { name: "Connect" }));
    expect(await within(dialog).findByText("Your model is ready.")).toBeInTheDocument();
  });

  it("does not offer it when the feature flag is off", async () => {
    mockApi({ "GET /api/v1/settings": { ...SETTINGS, onboarding_done: false, feature_flags: { classroom: false } }, "GET /api/v1/classroom/status": status() });
    renderAt("/", true);
    const user = userEvent.setup();
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Continue" }));
    await user.click(within(dialog).getByRole("button", { name: "Continue" }));
    expect(await within(dialog).findByRole("button", { name: "Download the recommended model" })).toBeInTheDocument();
    expect(within(dialog).queryByRole("button", { name: "Connect to a Classroom host" })).not.toBeInTheDocument();
  });
});
