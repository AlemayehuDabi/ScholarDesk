import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppRoutes } from "@/app/App";
import { Gate } from "@/app/App";
import { initI18n } from "@/lib/i18n";
import { DOC, MODEL, SETTINGS, mockApi, sseResponse } from "@/test/mockApi";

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
  it("shows hardware, the recommended model, and downloads then activates it", async () => {
    const mock = mockApi({
      "POST /api/v1/models/download": { jobId: "dl" },
      "GET /api/v1/jobs/dl/events": sseResponse([["progress", { progress: 0.5, message: "1 / 2 MB" }], ["done", { result: { modelId: MODEL.id } }]]),
      "POST /api/v1/models/activate": { jobId: "act" },
      "GET /api/v1/jobs/act/events": sseResponse([["done", { result: {} }]]),
    });
    renderAt("/models");
    expect(await screen.findByText("Qwen3 4B (small)")).toBeInTheDocument();
    expect(screen.getByText("Recommended")).toBeInTheDocument();
    expect(screen.getByText(/5.5 GB free of 8 GB/)).toBeInTheDocument();
    expect(screen.getByText("Model engine ready")).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole("button", { name: /Download/ }));
    await waitFor(() => {
      const posts = mock.calls.filter((c) => c.method === "POST").map((c) => c.path);
      expect(posts).toEqual(["/api/v1/models/download", "/api/v1/models/activate"]);
    });
    expect(mock.calls.find((c) => c.path === "/api/v1/models/download")?.body).toEqual({ id: MODEL.id });
  });

  it("warns when the engine is missing and when a model needs more memory", async () => {
    mockApi({
      "GET /api/v1/models/engine": { found: false, path: null, running: false, model_id: null, log_tail: "", backends: [] },
      "GET /api/v1/models/catalog": [{ ...MODEL, fits: false }],
    });
    renderAt("/models");
    expect(await screen.findByText("The model engine was not found on this computer.")).toBeInTheDocument();
    expect(await screen.findByText("Needs more free memory than is available now")).toBeInTheDocument();
  });

  it("lists installed models and disables delete for the active one", async () => {
    mockApi({
      "GET /api/v1/models/installed": [
        { id: "a", name: "Active one", filename: "a", size_bytes: 1e9, sha256: "x", catalog_id: null, context: 4096, chat_template_kwargs: {}, backend: "llama-server", active: true },
        { id: "b", name: "Other", filename: "b", size_bytes: 2e9, sha256: "y", catalog_id: null, context: 4096, chat_template_kwargs: {}, backend: "llama-server", active: false },
      ],
    });
    renderAt("/models");
    expect(await screen.findByText("Active one")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Delete Active one" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Delete Other" })).toBeEnabled();
    expect(screen.getByText("In use")).toBeInTheDocument();
  });
});

describe("chat page", () => {
  const active = [{ id: "m", name: "M", filename: "m", size_bytes: 1, sha256: "s", catalog_id: null, context: 4096, chat_template_kwargs: {}, backend: "llama-server", active: true }];

  it("tells the user to choose a model when none is active", async () => {
    mockApi();
    renderAt("/chat");
    expect(await screen.findByRole("alert")).toHaveTextContent("No model is active.");
    expect(screen.getByRole("link", { name: "Choose a model" })).toHaveAttribute("href", "/models");
    expect(screen.getByRole("button", { name: "Send" })).toHaveAttribute("aria-disabled", "true");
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
    await waitFor(() => expect(screen.getByRole("button", { name: "Send" })).toHaveAttribute("aria-disabled", "true")); // empty input
    await userEvent.setup({ delay: null }).type(box, "What is photosynthesis?{Enter}"); // no per-key pause: the rich message box is slow to type into under load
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
    expect(await screen.findByText(/The reply failed: No model is active/)).toBeInTheDocument();
  });
});

describe("onboarding", () => {
  it("appears on first launch, switches language, and finishes by creating a project", async () => {
    const mock = mockApi({ "GET /api/v1/settings": { ...SETTINGS, onboarding_done: false } });
    renderAt("/", true);
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("heading", { name: "Welcome to ScholarDesk" })).toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(within(dialog).getByRole("radio", { name: "Français" }));
    expect(await within(dialog).findByRole("heading", { name: "Bienvenue dans ScholarDesk" })).toBeInTheDocument();
    await user.click(within(dialog).getByRole("radio", { name: "English" }));
    await user.click(within(dialog).getByRole("button", { name: "Continue" }));
    expect(await within(dialog).findByText(/We recommend Qwen3 4B \(small\) \(2.3 GB\)/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Continue" }));
    await user.click(within(dialog).getByRole("button", { name: "Skip for now" }));
    await user.click(within(dialog).getByRole("button", { name: "Continue" }));
    await user.click(within(dialog).getByRole("button", { name: "Start using ScholarDesk" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(mock.calls.find((c) => c.path === "/api/v1/projects")?.body).toEqual({ name: "My first project" });
    const saved = mock.calls.filter((c) => c.method === "PUT" && c.path === "/api/v1/settings").at(-1)?.body as { onboarding_done: boolean };
    expect(saved.onboarding_done).toBe(true);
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
    expect(screen.getByLabelText("Sources")).toHaveTextContent("1 · Biology · p. 2");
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
    expect(await screen.findByRole("button", { name: "Ask your documents" })).toBeInTheDocument(); // the mode menu shows the chosen mode
    expect(await screen.findByRole("button", { name: "Search in: Document: Biology" })).toBeInTheDocument();
    await user.type(await screen.findByLabelText("Your message"), "What is the Calvin cycle?{Enter}");
    await waitFor(() => expect(mock.calls.find((c) => c.method === "POST" && c.path === "/api/v1/chats")?.body).toEqual({ mode: "qa", scope: { doc_id: "d1" }, title: null, project_id: null }));
  });
});
