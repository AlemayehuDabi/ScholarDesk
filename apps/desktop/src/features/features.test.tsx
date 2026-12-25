import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppRoutes } from "@/app/App";
import { Gate } from "@/app/App";
import { ModelNotice, useModel } from "@/features/models/ChooseModel";
import { resetModelJobs } from "@/features/models/jobs";
import { initI18n } from "@/lib/i18n";
import { useUi } from "@/stores/ui";
import { DOC, MODEL, SETTINGS, mockApi, sseResponse, type Mock } from "@/test/mockApi";

function renderAt(path: string, withGate = false) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        {withGate ? <Gate /> : <AppRoutes />}
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(async () => {
  vi.unstubAllGlobals();
  await initI18n("en");
});

describe("models page", () => {
  const stopped = { found: true, path: "/x", running: false, model_id: null, loading: null, log_tail: "", backends: [] };
  const mine = (id: string, name: string, over: Record<string, unknown> = {}) => ({ id, name, filename: id, size_bytes: 2 * 1024 ** 3, sha256: "x", catalog_id: null, context: 4096, chat_template_kwargs: {}, backend: "llama-server", active: false, ...over });
  const running = { ...stopped, running: true, model_id: "a" };
  const two = [mine("a", "Active one", { active: true }), mine("b", "Other")];
  const posts = (mock: Mock) => mock.calls.filter((c) => c.method === "POST").map((c) => c.path);
  const deletes = (mock: Mock) => mock.calls.filter((c) => c.method === "DELETE").map((c) => c.path);
  /** A job's stream that stays open until the test ends it. */
  const openStream = () => {
    let ctl!: ReadableStreamDefaultController<Uint8Array>;
    const body = new ReadableStream<Uint8Array>({ start: (c) => { ctl = c; } });
    const send = (event: string, data: unknown) => ctl.enqueue(new TextEncoder().encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
    return { response: new Response(body), send, end: () => ctl.close() };
  };
  beforeEach(() => resetModelJobs());

  it("with no model offers the recommended one for this computer, downloads it and starts it", async () => {
    const mock = mockApi({
      "GET /api/v1/models/engine": stopped,
      "POST /api/v1/models/download": { jobId: "dl" },
      "GET /api/v1/jobs/dl/events": sseResponse([["progress", { progress: 0.5, message: "1 / 2 MB" }], ["done", { result: { modelId: MODEL.id } }]]),
      "POST /api/v1/models/activate": { jobId: "act" },
      "GET /api/v1/jobs/act/events": sseResponse([["done", { result: {} }]]),
    });
    renderAt("/models");
    expect(await screen.findByRole("heading", { level: 2, name: "No model yet" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 3, name: "Qwen3 4B (small) Recommended" })).toBeInTheDocument();
    expect(screen.getByText("2.3 GB to download")).toBeInTheDocument();
    expect(await screen.findByText("5.5 GB free of 8 GB memory")).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole("button", { name: "Download and use" }));
    await waitFor(() => expect(posts(mock)).toEqual(["/api/v1/models/download", "/api/v1/models/activate"]));
    expect(mock.calls.find((c) => c.path === "/api/v1/models/download")?.body).toEqual({ id: MODEL.id });
  });

  it("warns when the engine is missing and when a model needs more memory, without putting one forward", async () => {
    mockApi({
      "GET /api/v1/models/engine": { ...stopped, found: false, path: null },
      "GET /api/v1/models/catalog": [{ ...MODEL, fits: false, fit_note: "needs about 3.3 GB free RAM but only 1.0 GB is free" }],
    });
    renderAt("/models");
    expect(await screen.findByRole("heading", { level: 2, name: "The model engine is missing" })).toBeInTheDocument();
    expect(screen.getByText(/Install ScholarDesk again/)).toBeInTheDocument();
    const tight = screen.getByRole("region", { name: "Need more free memory than is available now" });
    expect(within(tight).getByText("Needs about 3.3 GB of free memory")).toBeInTheDocument();
    expect(within(tight).getByRole("button", { name: /^Download Qwen3 4B/ })).toBeEnabled(); // still possible, to start it later
    expect(screen.queryByRole("button", { name: "Download and use" })).not.toBeInTheDocument(); // it could not be used
  });

  it("says which model is answering, keeps it from being deleted, and deletes another only after asking", async () => {
    const mock = mockApi({ "GET /api/v1/models/engine": running, "GET /api/v1/models/installed": two, "DELETE /api/v1/models/b": { ok: true } });
    renderAt("/models");
    const user = userEvent.setup();
    expect(await screen.findByRole("heading", { level: 2, name: /Active one. is answering/ })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /^More for .Active one/ }));
    expect(await screen.findByRole("menuitem", { name: "Cannot delete while in use" })).toHaveAttribute("aria-disabled", "true");
    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("button", { name: /^More for .Other/ }));
    await user.click(await screen.findByRole("menuitem", { name: "Delete" }));
    const ask = await screen.findByRole("dialog", { name: /^Delete .Other/ });
    expect(ask).toHaveTextContent("The 2.0 GB file is removed from this computer.");
    await user.click(within(ask).getByRole("button", { name: "Cancel" }));
    expect(deletes(mock)).toEqual([]);
    await user.click(screen.getByRole("button", { name: /^More for .Other/ }));
    await user.click(await screen.findByRole("menuitem", { name: "Delete" }));
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(deletes(mock)).toEqual(["/api/v1/models/b"]));
  });

  it("shows how far a download is, keeps showing it after leaving the page, and stops it", async () => {
    const stream = openStream();
    const mock = mockApi({
      "GET /api/v1/models/engine": stopped, "POST /api/v1/models/download": { jobId: "dl" },
      "GET /api/v1/jobs/dl/events": () => stream.response, "POST /api/v1/jobs/dl/cancel": { ok: true },
    });
    const first = renderAt("/models");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Download and use" }));
    await waitFor(() => expect(mock.calls.some((c) => c.path === "/api/v1/jobs/dl/events")).toBe(true));
    stream.send("progress", { progress: 0.4, message: "450 / 1107 MB" });
    expect(await screen.findByText("429 MB of 1.0 GB")).toBeInTheDocument();
    first.unmount();
    renderAt("/models");
    expect(await screen.findByText("429 MB of 1.0 GB")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Download and use" })).not.toBeInTheDocument(); // cannot be started twice
    await user.click(screen.getByRole("button", { name: "Stop" }));
    await waitFor(() => expect(posts(mock)).toContain("/api/v1/jobs/dl/cancel"));
    stream.send("error", { error: "cancelled", cancelled: true });
    stream.end();
    expect(await screen.findByText("Stopped. Next time it continues from here.")).toBeInTheDocument();
    expect(posts(mock)).not.toContain("/api/v1/models/activate");
  });

  it("says what to do when a download fails", async () => {
    mockApi({
      "GET /api/v1/models/engine": stopped, "POST /api/v1/models/download": { jobId: "dl" },
      "GET /api/v1/jobs/dl/events": sseResponse([["error", { error: "connection lost and retries exhausted: ConnectError" }]]),
    });
    renderAt("/models");
    await userEvent.setup().click(await screen.findByRole("button", { name: "Download and use" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Check your internet connection and try again");
  });

  it("says why another model did not start while one is answering", async () => {
    mockApi({
      "GET /api/v1/models/engine": running, "GET /api/v1/models/installed": two, "POST /api/v1/models/activate": { jobId: "act" },
      "GET /api/v1/jobs/act/events": sseResponse([["error", { error: "Not enough free memory to load this model." }]]),
    });
    renderAt("/models");
    await userEvent.setup().click(await screen.findByRole("button", { name: "Use this model" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Not enough free memory to load this model.");
    expect(screen.getByRole("heading", { level: 2, name: /Active one. is answering/ })).toBeInTheDocument();
  });

  it("says so in the other pages' notice too when a switch fails while one is answering", async () => {
    mockApi({
      "GET /api/v1/models/engine": running, "GET /api/v1/models/installed": two, "POST /api/v1/models/activate": { jobId: "act" },
      "GET /api/v1/jobs/act/events": sseResponse([["error", { error: "Not enough free memory to load this model." }]]),
    });
    function Probe() {
      const model = useModel();
      return <><button type="button" disabled={!model.installed.length} onClick={() => void model.use("b")}>switch</button><ModelNotice model={model} text="No model." /></>;
    }
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><Probe /></QueryClientProvider>);
    await waitFor(() => expect(screen.getByRole("button", { name: "switch" })).toBeEnabled());
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole("button", { name: "switch" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Not enough free memory to load this model.");
    expect(screen.queryByText("No model.")).not.toBeInTheDocument();
  });

  it("imports a model file under a name, from a window opened in the bar", async () => {
    const mock = mockApi({ "POST /api/v1/models/import": { jobId: "im" }, "GET /api/v1/jobs/im/events": sseResponse([["done", { result: { modelId: "local-x" } }]]) });
    renderAt("/models");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Import a model file" }));
    const win = await screen.findByRole("dialog", { name: "Import a model file" });
    expect(within(win).getByRole("button", { name: "Import model" })).toBeDisabled();
    await user.type(within(win).getByLabelText("Path to a .gguf file"), "/media/usb/soil.gguf");
    await user.type(within(win).getByLabelText("Name (optional)"), "Soil");
    await user.click(within(win).getByRole("button", { name: "Import model" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(mock.calls.find((c) => c.path === "/api/v1/models/import")?.body).toEqual({ path: "/media/usb/soil.gguf", name: "Soil" });
  });

  it("says when a class host's model answers, and still lets the person take one of their own", async () => {
    const mock = mockApi({
      "GET /api/v1/models/engine": { ...running, model_id: "remote:http://host" }, "GET /api/v1/models/installed": [mine("b", "Other")],
      "POST /api/v1/models/activate": { jobId: "act" }, "GET /api/v1/jobs/act/events": sseResponse([["done", { result: {} }]]),
    });
    renderAt("/models");
    expect(await screen.findByRole("heading", { level: 2, name: "A class host’s model is answering" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open class settings" })).toHaveAttribute("href", "/settings/classroom");
    await userEvent.setup().click(screen.getByRole("button", { name: "Use this model" }));
    await waitFor(() => expect(posts(mock)).toEqual(["/api/v1/models/activate"]));
  });

  it("does not start a model whose download was stopped while it was being checked", async () => {
    const stream = openStream();
    const mock = mockApi({
      "GET /api/v1/models/engine": stopped, "POST /api/v1/models/download": { jobId: "dl" },
      "GET /api/v1/jobs/dl/events": () => stream.response, "POST /api/v1/jobs/dl/cancel": { ok: true },
    });
    renderAt("/models");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Download and use" }));
    await waitFor(() => expect(mock.calls.some((c) => c.path === "/api/v1/jobs/dl/events")).toBe(true));
    await user.click(screen.getByRole("button", { name: "Stop" }));
    await waitFor(() => expect(posts(mock)).toContain("/api/v1/jobs/dl/cancel"));
    stream.send("done", { result: { modelId: MODEL.id } }); // too late for the backend to stop
    stream.end();
    expect(await screen.findByRole("button", { name: "Download and use" })).toBeEnabled();
    expect(posts(mock)).not.toContain("/api/v1/models/activate");
  });

  it("does not repeat on the page an import failure that was read in the window", async () => {
    mockApi({ "POST /api/v1/models/import": { jobId: "im" }, "GET /api/v1/jobs/im/events": sseResponse([["error", { error: "That file does not exist." }]]) });
    renderAt("/models");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Import a model file" }));
    const win = await screen.findByRole("dialog");
    await user.type(within(win).getByLabelText("Path to a .gguf file"), "/nowhere/x.gguf");
    await user.click(within(win).getByRole("button", { name: "Import model" }));
    expect(await within(win).findByRole("alert")).toHaveTextContent("That file does not exist.");
    await user.click(within(win).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("chat page", () => {
  const active = [{ id: "m", name: "M", filename: "m", size_bytes: 1, sha256: "s", catalog_id: null, context: 4096, chat_template_kwargs: {}, backend: "llama-server", active: true }];

  it("tells the user to choose a model when none is active", async () => {
    mockApi({ "GET /api/v1/models/engine": { found: true, path: "/x", running: false, model_id: null, loading: null, log_tail: "", backends: [] } });
    renderAt("/chat");
    expect(await screen.findByText("No model is active.")).toBeInTheDocument();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Your message"), "hello{Enter}"); // writing stays possible, sending does not
    expect(screen.getByLabelText("Your message")).toHaveValue("hello");
    expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Choose a model" })); // none is installed, so this leads to the models
    expect(await screen.findByRole("heading", { level: 1, name: "Models" })).toBeInTheDocument();
  });

  it("sends a message and streams the reply token by token", async () => {
    const chat = { id: "c1", title: "Hi", mode: "free", messages: [] as unknown[] };
    const mock = mockApi({
      "GET /api/v1/models/installed": active,
      "POST /api/v1/chats": chat,
      "GET /api/v1/chats/c1": () => chat,
      "POST /api/v1/chats/c1/messages": { jobId: "j1" },
      // like the real backend: the reply is persisted by the time the stream ends
      "GET /api/v1/jobs/j1/events": () => {
        chat.messages.push(
          { id: "u", role: "user", content: "What is photosynthesis?" },
          { id: "a", role: "assistant", content: "Photosynthesis is…" },
        );
        return sseResponse([
          ["progress", { progress: 0.05, message: "Thinking" }], ["token", { text: "Photo" }], ["token", { text: "synthesis is…" }], ["done", { result: {} }],
        ]);
      },
    });
    renderAt("/chat");
    const box = await screen.findByLabelText("Your message");
    expect(screen.getByRole("button", { name: "Send" })).toBeDisabled(); // empty input
    await userEvent.setup({ delay: null }).type(box, "What is photosynthesis?{Enter}");
    await waitFor(() => expect(mock.calls.some((c) => c.path === "/api/v1/chats/c1/messages")).toBe(true));
    expect(mock.calls.find((c) => c.path === "/api/v1/chats/c1/messages")?.body).toEqual({ text: "What is photosynthesis?" });
    // after the job ends the persisted conversation is re-fetched and shown
    expect(await screen.findByText("Photosynthesis is…", {}, { timeout: 8000 })).toBeInTheDocument(); // generous: the full suite runs in parallel
  });

  it("shows a readable error when the reply fails", async () => {
    mockApi({
      "GET /api/v1/models/installed": active,
      "POST /api/v1/chats": { id: "c2", title: "x", mode: "free", messages: [] },
      "GET /api/v1/chats/c2": { id: "c2", title: "x", mode: "free", messages: [] },
      "POST /api/v1/chats/c2/messages": { jobId: "bad" },
      "GET /api/v1/jobs/bad/events": sseResponse([["error", { error: "No model is active. Open Models and choose one first." }]]),
    });
    renderAt("/chat");
    await userEvent.setup().type(await screen.findByLabelText("Your message"), "hello{Enter}");
    expect(await screen.findByText(/The reply failed: \u2068No model is active/, {}, { timeout: 8000 })).toBeInTheDocument(); // as above
  });
});

describe("onboarding", () => {
  beforeEach(() => useUi.setState({ language: "en" }));
  const first = (over: Parameters<typeof mockApi>[0] = {}) => mockApi({ "GET /api/v1/settings": { ...SETTINGS, onboarding_done: false }, ...over });
  const open = async () => {
    renderAt("/", true);
    const dialog = await screen.findByRole("dialog");
    return { ui: within(dialog), user: userEvent.setup() };
  };
  const sent = (mock: Mock, path: string, method = "POST") => mock.calls.filter((c) => c.method === method && c.path === path);
  const toModel = async () => {
    const o = await open();
    await o.user.click(o.ui.getByRole("button", { name: "Continue" }));
    await o.ui.findByRole("heading", { name: "Qwen3 4B (small)" });
    return o;
  };
  const jobs = (over: Parameters<typeof mockApi>[0] = {}) => ({
    "POST /api/v1/models/download": { jobId: "dl" }, "POST /api/v1/models/activate": { jobId: "ac" }, "POST /api/v1/models/import": { jobId: "im" },
    "GET /api/v1/jobs/ac/events": () => sseResponse([["done", { result: {} }]]), ...over,
  });

  it("appears on first launch, switches language at once, and finishes by creating a project", async () => {
    const mock = first();
    const { ui, user } = await open();
    expect(ui.getByRole("heading", { name: "Welcome to ScholarDesk" })).toBeInTheDocument();
    expect(ui.getByRole("radio", { name: "English" })).toHaveFocus();
    await user.click(ui.getByRole("radio", { name: "Français" }));
    expect(await ui.findByRole("heading", { name: "Bienvenue dans ScholarDesk" })).toBeInTheDocument();
    await user.click(ui.getByRole("radio", { name: "العربية" }));
    await waitFor(() => expect(document.documentElement.dir).toBe("rtl"));
    await user.click(ui.getByRole("radio", { name: "English" }));
    await user.keyboard("{ArrowRight}"); // one radio group: the arrows move the choice
    expect(ui.getByRole("radio", { name: "Español" })).toBeChecked();
    await user.keyboard("{ArrowLeft}");
    await user.click(ui.getByRole("button", { name: "Continue" }));
    expect(await ui.findByRole("heading", { name: "Qwen3 4B (small)" })).toBeInTheDocument();
    expect(ui.getByText(/8 GB of memory, 5.5 GB of it free now/)).toBeInTheDocument();
    expect(ui.getByText("2.3 GB to download")).toBeInTheDocument();
    await user.click(ui.getByRole("button", { name: "Skip for now" }));
    expect(ui.getByRole("heading", { name: "Three things to do first" })).toBeInTheDocument();
    expect(ui.getByText(/need a model/)).toBeInTheDocument();
    await user.click(ui.getByRole("button", { name: "Start using ScholarDesk" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(sent(mock, "/api/v1/projects").map((c) => c.body)).toEqual([{ name: "My first project" }]);
    expect(sent(mock, "/api/v1/settings", "PUT").at(-1)!.body).toMatchObject({ onboarding_done: true, language: "en", ui_language_confirmed: true });
    await user.keyboard("{Control>}k{/Control}"); // the app's shortcuts are back
    expect(await screen.findByRole("combobox")).toBeInTheDocument();
    useUi.setState({ paletteOpen: false }); // the store outlives the test
  });

  it("keeps the project name on the way back and forth, and makes no project when it is left empty", async () => {
    const mock = first();
    const { ui, user } = await toModel();
    await user.click(ui.getByRole("button", { name: "Skip for now" }));
    const name = ui.getByLabelText("Project name");
    await user.clear(name);
    await user.type(name, "Thesis");
    await user.click(ui.getByRole("button", { name: "Back" }));
    await user.click(ui.getByRole("button", { name: "Skip for now" }));
    expect(ui.getByLabelText("Project name")).toHaveValue("Thesis");
    await user.clear(ui.getByLabelText("Project name"));
    await user.type(ui.getByLabelText("Project name"), "{Enter}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(sent(mock, "/api/v1/projects")).toHaveLength(0);
  });

  it("does not let a double click, or the app's search shortcut, get past a step", async () => {
    first();
    const { ui, user } = await toModel();
    fireEvent.click(ui.getByRole("button", { name: "Skip for now" }), { detail: 2 }); // the second half of a double click on Continue
    expect(ui.getByRole("heading", { name: "Get a model" })).toBeInTheDocument();
    await user.keyboard("{Control>}k{/Control}");
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
  });

  it("offers the download when the memory of the computer cannot be read", async () => {
    first({ "GET /api/v1/system/hardware": () => new Response(JSON.stringify({ detail: "no" }), { status: 500, headers: { "content-type": "application/json" } }) });
    const { ui } = await toModel();
    expect(ui.getByRole("button", { name: "Download the recommended model" })).toBeEnabled();
    expect(ui.queryByText(/of it free now/)).not.toBeInTheDocument();
  });

  it("keeps offering the model that was asked for when the recommendation changes under it", async () => {
    let asked = 0;
    const other = { ...MODEL, id: "other", name: "Another model" };
    first(jobs({
      "GET /api/v1/models/catalog": () => (asked++ === 0 ? [MODEL] : [other, { ...MODEL, recommended: false }]),
      "GET /api/v1/jobs/dl/events": () => sseResponse([["error", { error: "cancelled", cancelled: true }]]),
    }));
    const { ui, user } = await toModel();
    await user.click(ui.getByRole("button", { name: "Download the recommended model" }));
    expect(await ui.findByText("Stopped. Next time it continues from here.")).toBeInTheDocument();
    await waitFor(() => expect(asked).toBeGreaterThan(1));
    expect(ui.getByRole("heading", { level: 2, name: MODEL.name })).toBeInTheDocument();
  });

  it("downloads the recommended model, starts it and says which one is ready", async () => {
    const mock = first(jobs({ "GET /api/v1/jobs/dl/events": () => sseResponse([["done", { result: {} }]]) }));
    const { ui, user } = await toModel();
    await user.click(ui.getByRole("button", { name: "Download the recommended model" }));
    expect(await ui.findByText("Your model is ready.")).toBeInTheDocument();
    expect(sent(mock, "/api/v1/models/activate")[0]!.body).toEqual({ id: MODEL.id });
    await waitFor(() => expect(ui.getByRole("button", { name: "Continue" })).toHaveFocus()); // the button that was pressed is gone
    await user.keyboard("{Enter}");
    expect(ui.queryByText(/need a model/)).not.toBeInTheDocument();
  });

  it("shows how far the download is, keeps it through Back, and can stop it", async () => {
    let ctl!: ReadableStreamDefaultController<Uint8Array>;
    const send = (event: string, data: unknown) => ctl.enqueue(new TextEncoder().encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
    const mock = first(jobs({
      "GET /api/v1/jobs/dl/events": () => new Response(new ReadableStream<Uint8Array>({ start: (c) => { ctl = c; send("progress", { progress: 0.5, message: "500 / 1000 MB" }); } })),
      "POST /api/v1/jobs/dl/cancel": () => { send("error", { error: "cancelled", cancelled: true }); ctl.close(); return { ok: true }; },
    }));
    const { ui, user } = await toModel();
    await user.click(ui.getByRole("button", { name: "Download the recommended model" }));
    await waitFor(() => expect(ui.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "50"));
    expect(ui.getByRole("button", { name: "Skip for now" })).toBeDisabled();
    await user.click(ui.getByRole("button", { name: "Back" }));
    await user.click(ui.getByRole("button", { name: "Continue" }));
    expect(ui.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "50");
    await user.click(ui.getByRole("button", { name: "Stop" }));
    expect(await ui.findByText("Stopped. Next time it continues from here.")).toBeInTheDocument();
    expect(ui.getByRole("button", { name: "Skip for now" })).toBeEnabled();
    expect(sent(mock, "/api/v1/models/activate")).toHaveLength(0);
  });

  it("says why a download failed and lets the step be passed", async () => {
    first(jobs({ "GET /api/v1/jobs/dl/events": () => sseResponse([["error", { error: "ConnectError: name resolution failed" }]]) }));
    const { ui, user } = await toModel();
    await user.click(ui.getByRole("button", { name: "Download the recommended model" }));
    expect(await ui.findByRole("alert")).toHaveTextContent("The connection failed");
    expect(ui.getByRole("button", { name: "Download the recommended model" })).toBeEnabled();
    expect(ui.getByRole("button", { name: "Skip for now" })).toBeEnabled();
  });

  it("takes a model from a file and starts it", async () => {
    const mock = first(jobs({ "GET /api/v1/jobs/im/events": () => sseResponse([["done", { result: { modelId: "local-tiny" } }]]) }));
    const { ui, user } = await toModel();
    await user.click(ui.getByRole("button", { name: "I already have a model file" }));
    await user.type(ui.getByLabelText("Path to a .gguf file"), "/media/usb/tiny.gguf{Enter}");
    expect(await ui.findByText("Your model is ready.")).toBeInTheDocument();
    expect(sent(mock, "/api/v1/models/import")[0]!.body).toEqual({ path: "/media/usb/tiny.gguf", name: null });
    expect(sent(mock, "/api/v1/models/activate")[0]!.body).toEqual({ id: "local-tiny" });
  });

  it("shows what is wrong with a file next to it, with the keyboard back in the field", async () => {
    first(jobs({ "GET /api/v1/jobs/im/events": () => sseResponse([["error", { error: "This is not a GGUF model file." }]]) }));
    const { ui, user } = await toModel();
    await user.click(ui.getByRole("button", { name: "I already have a model file" }));
    await user.type(ui.getByLabelText("Path to a .gguf file"), "/media/usb/notes.txt");
    await user.click(ui.getByRole("button", { name: "Use this file" }));
    expect(await ui.findByRole("alert")).toHaveTextContent("This is not a GGUF model file.");
    expect(ui.getByLabelText("Path to a .gguf file")).toHaveValue("/media/usb/notes.txt");
    await waitFor(() => expect(ui.getByLabelText("Path to a .gguf file")).toHaveFocus());
  });

  it("says when finishing failed, and does not make the project twice on the next try", async () => {
    let fail = true;
    const mock = first({ "PUT /api/v1/settings": ({ body }: { body: unknown }) => (fail ? new Response(JSON.stringify({ detail: "disk I/O error" }), { status: 500, headers: { "content-type": "application/json" } }) : body) });
    const { ui, user } = await toModel();
    await user.click(ui.getByRole("button", { name: "Skip for now" }));
    await user.click(ui.getByRole("button", { name: "Start using ScholarDesk" }));
    expect(await ui.findByRole("alert")).toHaveTextContent("Could not finish setting up. disk I/O error");
    fail = false;
    await user.click(ui.getByRole("button", { name: "Start using ScholarDesk" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(sent(mock, "/api/v1/projects")).toHaveLength(1);
  });
});

describe("grounded Q&A in chat", () => {
  const active = [{ id: "m", name: "M", filename: "m", size_bytes: 1, sha256: "s", catalog_id: null, context: 4096, chat_template_kwargs: {}, backend: "llama-server", active: true }];
  const cite = { n: 1, chunkId: "c1", docId: "d1", title: "Biology", label: "p. 2", page: 2, pageEnd: 2, slide: null, heading: "C3 plants", boxes: [], quote: "RuBisCO" };

  it("renders [n] markers as chips that open the reader at the cited page", async () => {
    mockApi({
      "GET /api/v1/models/installed": active,
      "GET /api/v1/chats/c1": { id: "c1", title: "q", mode: "qa", messages: [
        { id: "u", role: "user", content: "Which enzyme?" },
        { id: "a", role: "assistant", content: "C3 plants use RuBisCO [1]. Odd marker [7].", citations: [cite] },
      ] },
    });
    renderAt("/chat/c1");
    const inline = (await screen.findAllByRole("link", { name: "Open p. 2 in Biology" }))[0]!;
    expect(inline).toHaveAttribute("href", "/reader/d1?page=2&hl=c1");
    expect(screen.getByText(/Odd marker \[7\]/)).toBeInTheDocument(); // unknown markers never become fake chips
    expect(screen.getByRole("list", { name: "Sources" })).toHaveTextContent("Biology 1 p. 2");
  });

  it("starts a grounded chat scoped to one document from the library's Ask button", async () => {
    const mock = mockApi({
      "GET /api/v1/models/installed": active,
      "GET /api/v1/library": [DOC()],
      "POST /api/v1/chats": { id: "c9", title: "x", mode: "qa", messages: [] },
      "GET /api/v1/chats/c9": { id: "c9", title: "x", mode: "qa", messages: [] },
      "POST /api/v1/chats/c9/messages": { jobId: "q" },
      "GET /api/v1/jobs/q/events": sseResponse([["done", { result: {} }]]),
    });
    renderAt("/chat?mode=qa&doc=d1");
    const user = userEvent.setup();
    expect(await screen.findByRole("radio", { name: "Ask your documents" })).toBeChecked();
    expect(await screen.findByRole("button", { name: "Search in: Biology" })).toBeInTheDocument();
    await user.type(await screen.findByLabelText("Your message"), "What is the Calvin cycle?{Enter}");
    await waitFor(() => expect(mock.calls.find((c) => c.method === "POST" && c.path === "/api/v1/chats")?.body).toEqual({ mode: "qa", scope: { doc_id: "d1" }, title: null, project_id: null }));
  });
});
