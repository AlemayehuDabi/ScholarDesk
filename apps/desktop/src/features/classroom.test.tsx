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

const classroom = () => screen.findByRole("region", { name: "Classroom" });

describe("Classroom: teacher (host)", () => {
  it("starts a class and shows the code, addresses, queue and students", async () => {
    let running = false;
    const mock = mockApi({
      "GET /api/v1/classroom/status": () => status(running ? RUNNING : IDLE_HOST),
      "POST /api/v1/classroom/host/start": () => { running = true; return RUNNING; },
    });
    renderAt("/settings/classroom");
    const user = userEvent.setup();
    const sec = await classroom();
    await user.type(await within(sec).findByLabelText("Class name"), "Room 12");
    await pickOption(user, within(sec).getByLabelText("Answer at the same time"), "3");
    await user.click(within(sec).getByRole("button", { name: "Start the class" }));
    expect(posts(mock, "/api/v1/classroom/host/start")[0]!.body).toEqual({ name: "Room 12", port: 8766, concurrency: 3 });
    expect(await within(sec).findByText("Code K 7 M 2 Q X")).toBeInTheDocument(); // as a screen reader says it
    expect(sec).toHaveTextContent("K7M2QX"); // as the class reads it
    expect(within(sec).getByText("192.168.1.20")).toBeInTheDocument(); // the usual port is not read out
    const q = within(sec).getByRole("group", { name: "Queue" });
    const fact = (name: string) => within(q).getByText(name).nextElementSibling;
    expect(fact("Answering now")).toHaveTextContent("1");
    expect(fact("Waiting")).toHaveTextContent("2");
    expect(fact("Answered")).toHaveTextContent("17");
    const [alice, bob] = within(within(sec).getByRole("list", { name: "Students" })).getAllByRole("listitem");
    expect(alice).toHaveTextContent("Alice");
    expect(alice).toHaveTextContent("Asking now");
    expect(alice).toHaveTextContent("4 questions");
    expect(bob).toHaveTextContent("Last active 12 seconds ago");
    expect(bob).toHaveTextContent("2 questions");
    expect(within(sec).queryByRole("heading", { name: "Join a class" })).not.toBeInTheDocument(); // a host does not also join
    expect(screen.getByRole("link", { name: /Classroom/ })).toHaveTextContent("Class is running"); // the list of sections says so
  });

  it("removes a student, gets a new code, and stops the class after asking", async () => {
    const mock = mockApi({
      "GET /api/v1/classroom/status": status(RUNNING), "DELETE /api/v1/classroom/host/students/s1": RUNNING,
      "POST /api/v1/classroom/host/rotate-code": { ...RUNNING, code: "ZZZ999" }, "POST /api/v1/classroom/host/stop": IDLE_HOST,
    });
    renderAt("/settings/classroom");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Remove Alice" }));
    await waitFor(() => expect(mock.calls.some((c) => c.method === "DELETE" && c.path === "/api/v1/classroom/host/students/s1")).toBe(true));
    await waitFor(() => expect(screen.getByRole("heading", { name: /^Students/ })).toHaveFocus()); // the row is gone
    await user.click(screen.getByRole("button", { name: "New code" }));
    await user.click(screen.getByRole("button", { name: "Stop the class" }));
    const first = await screen.findByRole("dialog", { name: "Stop the class?" }); // students are connected
    await user.click(within(first).getByRole("button", { name: "Cancel" }));
    expect(posts(mock, "/api/v1/classroom/host/stop").length).toBe(0);
    await user.click(screen.getByRole("button", { name: "Stop the class" }));
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Stop the class" }));
    await waitFor(() => expect(posts(mock, "/api/v1/classroom/host/stop").length).toBe(1));
    expect(posts(mock, "/api/v1/classroom/host/rotate-code").length).toBe(1);
  });

  it("stops a class that nobody has joined without asking", async () => {
    const mock = mockApi({ "GET /api/v1/classroom/status": status({ ...RUNNING, students: [] }), "POST /api/v1/classroom/host/stop": IDLE_HOST });
    renderAt("/settings/classroom");
    await userEvent.setup().click(await screen.findByRole("button", { name: "Stop the class" }));
    await waitFor(() => expect(posts(mock, "/api/v1/classroom/host/stop").length).toBe(1));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("says plainly what the host receives, and shows why starting failed", async () => {
    mockApi({ "GET /api/v1/classroom/status": status(), "POST /api/v1/classroom/host/start": () => new Response(JSON.stringify({ detail: "Choose a model first: the host needs a model on this computer." }), { status: 409, headers: { "content-type": "application/json" } }) });
    renderAt("/settings/classroom");
    const user = userEvent.setup();
    expect(await screen.findByText(/Anyone on this network with the code can join/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Start the class" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Choose a model first");
  });

  it("asks for a model before a class can start", async () => {
    mockApi({ "GET /api/v1/classroom/status": status(), "GET /api/v1/models/engine": { found: true, path: "/x", running: false, model_id: null, loading: null, log_tail: "", backends: [] } });
    renderAt("/settings/classroom");
    expect(await screen.findByText(/The class uses the model that runs on this computer/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Start the class" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Choose a model" })).toBeInTheDocument();
  });

  it("is hidden when the classroom feature flag is off", async () => {
    mockApi({ "GET /api/v1/settings": { ...SETTINGS, feature_flags: { classroom: false } }, "GET /api/v1/classroom/status": status() });
    renderAt("/settings/classroom");
    await screen.findByRole("heading", { name: "Settings" });
    await waitFor(() => expect(screen.queryByRole("region", { name: "Classroom" })).not.toBeInTheDocument());
    expect(screen.queryByRole("link", { name: "Classroom" })).not.toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Appearance" })).toBeInTheDocument();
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
    renderAt("/settings/classroom");
    const user = userEvent.setup();
    const sec = await classroom();
    expect(await within(sec).findByText(/sent to the teacher's computer/)).toBeInTheDocument(); // the privacy note is always shown
    await user.click(within(sec).getByRole("button", { name: "Look for classes" }));
    await user.click(await within(sec).findByRole("button", { name: /Room 12/ }));
    expect(within(sec).getByLabelText("Teacher's address")).toHaveValue("192.168.1.20");
    expect(within(sec).getByLabelText("Class code")).toHaveFocus(); // the next thing to type
    await user.type(within(sec).getByLabelText("Class code"), "k7m2qx");
    expect(within(sec).getByLabelText("Class code")).toHaveValue("K7M2QX"); // codes are shown in capitals
    await user.type(within(sec).getByLabelText("Your name"), "Alice");
    await user.click(within(sec).getByRole("button", { name: "Connect" }));
    expect(await within(sec).findByText("Connected to Room 12")).toBeInTheDocument();
    expect(posts(mock, "/api/v1/classroom/join")[0]!.body).toEqual({ host: "192.168.1.20", port: 8766, code: "K7M2QX", name: "Alice" });
    expect(within(sec).queryByRole("heading", { name: "Start a class" })).not.toBeInTheDocument(); // a student does not also host
    expect(screen.getByRole("link", { name: /Classroom/ })).toHaveTextContent("Connected to a class");
  });

  it("works with a typed address when nothing is found, and explains a wrong code", async () => {
    const mock = mockApi({
      "GET /api/v1/classroom/status": status(), "POST /api/v1/classroom/discover": { jobId: "ds" },
      "GET /api/v1/jobs/ds/events": sseResponse([["done", { result: { hosts: [] } }]]),
      "POST /api/v1/classroom/join": () => new Response(JSON.stringify({ detail: "That code is not right. Check it with your teacher." }), { status: 409, headers: { "content-type": "application/json" } }),
    });
    renderAt("/settings/classroom");
    const user = userEvent.setup();
    const sec = await classroom();
    await user.click(await within(sec).findByRole("button", { name: "Look for classes" }));
    expect(await within(sec).findByText(/No class was found/)).toBeInTheDocument();
    const connect = within(sec).getByRole("button", { name: "Connect" });
    expect(connect).toBeDisabled();
    await user.type(within(sec).getByLabelText("Teacher's address"), "192.168.1.20");
    await user.type(within(sec).getByLabelText("Class code"), "AAAAAA");
    await user.click(connect);
    expect(await within(sec).findByRole("alert")).toHaveTextContent("That code is not right");
    expect(posts(mock, "/api/v1/classroom/join")[0]!.body).toMatchObject({ host: "192.168.1.20", port: 8766, name: "Student" });
  });

  it("takes another port from the address the teacher's screen shows", async () => {
    const mock = mockApi({ "GET /api/v1/classroom/status": status(), "POST /api/v1/classroom/join": status() });
    renderAt("/settings/classroom");
    const user = userEvent.setup();
    const sec = await classroom();
    await user.type(await within(sec).findByLabelText("Teacher's address"), "http://192.168.1.20:8770/");
    await user.type(within(sec).getByLabelText("Class code"), "K7M2QX");
    await user.click(within(sec).getByRole("button", { name: "Connect" }));
    await waitFor(() => expect(posts(mock, "/api/v1/classroom/join")[0]?.body).toMatchObject({ host: "192.168.1.20", port: 8770 }));
  });

  it("leaves the class", async () => {
    let left = false;
    const mock = mockApi({
      "GET /api/v1/classroom/status": () => status(IDLE_HOST, left ? NOT_CONNECTED : { saved: true, connected: true, hostName: "Room 12", model: "qwen3-4b" }),
      "POST /api/v1/classroom/leave": () => { left = true; return status(); },
    });
    renderAt("/settings/classroom");
    const user = userEvent.setup();
    expect(await screen.findByText("Model: qwen3-4b")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Leave the class" }));
    await waitFor(() => expect(posts(mock, "/api/v1/classroom/leave").length).toBe(1));
    expect(await screen.findByRole("button", { name: "Connect" })).toBeInTheDocument();
  });

  it("reminds a returning student which class they were in, with the address and name filled in", async () => {
    mockApi({ "GET /api/v1/classroom/status": status(IDLE_HOST, { saved: true, connected: false, hostName: "Room 12", url: "http://192.168.1.20:8766", name: "Alice" }) });
    renderAt("/settings/classroom");
    expect(await screen.findByText(/You were connected to Room 12/)).toBeInTheDocument();
    expect(screen.getByLabelText("Teacher's address")).toHaveValue("192.168.1.20");
    expect(screen.getByLabelText("Your name")).toHaveValue("Alice");
    expect(screen.getByLabelText("Class code")).toHaveValue("");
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
    await user.click(within(dialog).getByRole("button", { name: "Continue" })); // language, then the model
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
    await user.click(within(dialog).getByRole("button", { name: "Continue" })); // language, then the model
    expect(await within(dialog).findByRole("button", { name: "Download the recommended model" })).toBeInTheDocument();
    expect(within(dialog).queryByRole("button", { name: "Connect to a Classroom host" })).not.toBeInTheDocument();
  });
});
