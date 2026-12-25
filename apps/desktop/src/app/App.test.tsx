import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Home } from "lucide-react";
import { FEATURES } from "@/features/registry";
import { initI18n, setLanguage } from "@/lib/i18n";
import { DASH, DOC, MODEL, SETTINGS, mockApi } from "@/test/mockApi";
import { useUi } from "@/stores/ui";
import { AppRoutes } from "./App";
import { Layout } from "./Layout";

function renderAt(path: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <AppRoutes />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("app shell", () => {
  beforeEach(async () => {
    vi.unstubAllGlobals();
    useUi.setState({ sidebarOpen: true, menuOpen: false, wide: false });
    await initI18n("en");
  });

  it("renders navigation built from the feature registry and the home page", async () => {
    mockApi();
    renderAt("/");
    expect(await screen.findByRole("navigation", { name: "Main" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /^Good (morning|afternoon|evening)\.$/, level: 1 })).toBeInTheDocument();
    for (const [label, href] of [["Library", "/library"], ["Models", "/models"], ["Chat", "/chat"], ["Settings", "/settings"]]) {
      expect(screen.getByRole("link", { name: label! })).toHaveAttribute("href", href);
    }
  });

  it("a newly registered feature appears in the nav and gets its route, with no core edits", async () => {
    mockApi();
    FEATURES.register({
      id: "demo", order: 55, nav: { to: "/demo", labelKey: "nav.home", icon: Home },
      routes: [{ path: "demo", element: <div>demo feature page</div> }],
    });
    try {
      renderAt("/demo");
      expect(await screen.findByText("demo feature page")).toBeInTheDocument();
      expect(screen.getAllByRole("link", { name: "Home" }).some((a) => a.getAttribute("href") === "/demo")).toBe(true);
    } finally {
      act(() => FEATURES.unregister("demo"));
    }
  });

  it("shows engine status and the offline badge when the online switch is off", async () => {
    mockApi({ "GET /api/v1/settings": { ...SETTINGS, online_enabled: false } });
    renderAt("/");
    await waitFor(() => expect(screen.getByText("Engine ready")).toBeInTheDocument());
    expect(screen.getByText("Offline mode")).toBeInTheDocument();
  });

  it("the sidebar search opens the command palette and its groups fold away", async () => {
    mockApi();
    renderAt("/");
    const nav = await screen.findByRole("navigation", { name: "Main" });
    await userEvent.click(screen.getByRole("button", { name: /^Search/ }));
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    const settings = nav.querySelector('a[href="/settings"]');
    expect(settings).not.toBeNull();
    const group = screen.getByRole("button", { name: "On this computer" });
    await userEvent.click(group);
    expect(group).toHaveAttribute("aria-expanded", "false");
    expect(nav.querySelector('a[href="/settings"]')).toBeNull();
    expect(screen.getByRole("link", { name: "New chat" })).toHaveAttribute("href", "/chat");
  });

  it("in a narrow window the menu folds to named icons and the lamp opens it over the page", async () => {
    vi.stubGlobal("innerWidth", 900);
    mockApi();
    renderAt("/");
    const nav = await screen.findByRole("navigation", { name: "Main" });
    expect(within(nav).getByRole("link", { name: "Library" })).not.toHaveTextContent("Library"); // its name is said, not written
    await userEvent.click(screen.getByRole("button", { name: "Menu" }));
    const menu = await screen.findByRole("dialog", { name: "Menu" });
    expect(within(menu).queryByRole("button", { name: "Expand menu" })).toBeNull(); // there is no room to keep it open
    await userEvent.click(within(menu).getByRole("link", { name: "Library" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(await screen.findByRole("heading", { name: "Library" })).toBeInTheDocument();
  });

  it("the menu folds by hand and can be kept open again", async () => {
    mockApi();
    renderAt("/");
    await userEvent.click(await screen.findByRole("button", { name: "Collapse menu" }));
    expect(useUi.getState().sidebarOpen).toBe(false);
    await userEvent.click(screen.getByRole("button", { name: "Menu" }));
    await userEvent.click(within(await screen.findByRole("dialog", { name: "Menu" })).getByRole("button", { name: "Expand menu" }));
    expect(useUi.getState().sidebarOpen).toBe(true);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("an unknown address says so and leads home", async () => {
    mockApi();
    renderAt("/nowhere");
    expect(await screen.findByRole("heading", { name: "Page not found", level: 1 })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Go to Home" })).toHaveAttribute("href", "/");
  });

  it("the current tab lists its recent work, and only that tab", async () => {
    mockApi({
      "GET /api/v1/chats": [{ id: "c1", title: "Krebs cycle questions", created_at: "2026-12-01T10:00:00Z" }],
      "GET /api/v1/documents": [{ id: "d1", project_id: "p", kind: "slides", title: "Photosynthesis deck", head_version: 1, updated_at: "2026-12-02T10:00:00Z" }],
    });
    renderAt("/chat");
    const list = await screen.findByRole("list", { name: "Recent in Chat" });
    expect(within(list).getByRole("link", { name: "Krebs cycle questions" })).toHaveAttribute("href", "/chat/c1");
    expect(screen.queryByRole("list", { name: "Recent in Create" })).toBeNull();
    expect(screen.queryByText("Photosynthesis deck")).toBeNull();
  });

  it("shows a persistent indicator when online research is on", async () => {
    mockApi({ "GET /api/v1/settings": { ...SETTINGS, online_enabled: true } });
    renderAt("/");
    expect(await screen.findByText("Online research on")).toBeInTheDocument();
  });

  it("switching to Arabic flips the layout to RTL and translates the UI", async () => {
    mockApi();
    renderAt("/");
    await screen.findByRole("navigation", { name: "Main" });
    await act(async () => { await setLanguage("ar"); });
    expect(document.documentElement.dir).toBe("rtl");
    expect(await screen.findByRole("link", { name: "المكتبة" })).toBeInTheDocument();
    await act(async () => { await setLanguage("en"); });
  });

  it("opens the command palette with Ctrl+K, filters, and navigates", async () => {
    mockApi();
    renderAt("/");
    await screen.findByRole("navigation", { name: "Main" });
    const user = userEvent.setup();
    await user.keyboard("{Control>}k{/Control}");
    const input = await screen.findByPlaceholderText("Find a page or an action…");
    await user.type(input, "models");
    await user.keyboard("{Enter}");
    expect(await screen.findByRole("heading", { name: "Models" })).toBeInTheDocument();
  });

  it("keeps Layout importable on its own", () => {
    expect(Layout).toBeTypeOf("function");
  });
});

/** The app at an address, with the address it has moved to readable. */
function visit(path: string) {
  const Where = () => { const l = useLocation(); return <output data-testid="where">{l.pathname + l.search}</output>; };
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><AppRoutes /><Where /></MemoryRouter>
    </QueryClientProvider>,
  );
  return () => screen.getByTestId("where").textContent;
}

const WORK = {
  "GET /api/v1/documents": [{ id: "d1", project_id: null, kind: "report", title: "Lab report on maize", head_version: 1, updated_at: "2020-03-05T10:00:00Z" }],
  "GET /api/v1/chats": [{ id: "c1", title: "Krebs cycle questions", created_at: "2020-04-02T10:00:00Z" }],
  "GET /api/v1/study/dashboard": DASH({ weak_topics: [{ topic: "Photorespiration", score: 0.57, questions: 7 }] }),
  "GET /api/v1/decks": [{ id: "k0", name: "Done deck", total: 4, due: 0 }, { id: "k1", name: "Photosynthesis", total: 8, due: 5 }],
};
const NOTHING = { "GET /api/v1/documents": [], "GET /api/v1/decks": [], "GET /api/v1/study/dashboard": DASH({ cards_total: 0, cards_due: 0, reviews_today: 0, streak_days: 0, week: [] }) };
const NO_MODEL = { "GET /api/v1/models/engine": { found: true, path: "/x", running: false, model_id: null, loading: null, log_tail: "", backends: [] } };

describe("home", () => {
  beforeEach(async () => {
    vi.unstubAllGlobals();
    useUi.setState({ sidebarOpen: true, menuOpen: false, wide: false, paletteOpen: false });
    await initI18n("en");
  });
  const main = () => within(screen.getByRole("main"));

  it("lists the work to pick up, newest first, with its kind and a readable date", async () => {
    mockApi(WORK);
    visit("/");
    const list = await screen.findByRole("list", { name: "Pick up where you left off" });
    const rows = within(list).getAllByRole("listitem");
    expect(within(rows[0]!).getByRole("link", { name: "Krebs cycle questions" })).toHaveAttribute("href", "/chat/c1");
    expect(rows[0]).toHaveTextContent("Chat");
    expect(within(rows[1]!).getByRole("link", { name: "Lab report on maize" })).toHaveAttribute("href", "/create/d1");
    expect(rows[1]).toHaveTextContent("Report");
    expect(rows[1]).toHaveTextContent("Mar 5, 2020");
    expect(list).not.toHaveTextContent("2020-03-05");
  });

  it("starting something new is one link to the place where it is made", async () => {
    mockApi(WORK);
    visit("/");
    const start = await screen.findByRole("region", { name: "Start something new" });
    for (const [name, href] of [["New presentation", "/create/new/presentation"], ["New document", "/create/new/document"], ["Make flashcards", "/study/flashcards"], ["Compare papers", "/research"]]) {
      expect(within(start).getByRole("link", { name: name! })).toHaveAttribute("href", href);
    }
  });

  it("today says what is due, the weakest topic and the last week, and starts the review", async () => {
    mockApi(WORK);
    const where = visit("/");
    const today = await screen.findByRole("complementary", { name: "Today" });
    expect(await within(today).findByText("5 cards are due")).toBeInTheDocument();
    expect(today).toHaveTextContent(/Starts with “.?Photosynthesis.?”, 5 cards\./);
    expect(today).toHaveTextContent("Photorespiration");
    expect(today).toHaveTextContent("57%");
    expect(today).toHaveTextContent("You have studied 4 days in a row.");
    expect(within(today).getAllByRole("listitem")).toHaveLength(7);
    expect(within(today).getAllByRole("listitem")[6]).toHaveAttribute("aria-current", "date");
    await userEvent.click(within(today).getByRole("button", { name: "Start review" }));
    expect(where()).toBe("/study/review/k1");
  });

  it("with nothing due it says so, and offers no review", async () => {
    mockApi({ ...WORK, "GET /api/v1/study/dashboard": DASH({ cards_due: 0 }), "GET /api/v1/decks": [] });
    visit("/");
    expect(await screen.findByText("Nothing due today.")).toBeInTheDocument();
    expect(screen.getByText("You did 3 reviews today.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Start review" })).toBeNull();
  });

  it("without flashcards it opens the page that makes them, asking at once", async () => {
    mockApi({ ...WORK, ...NOTHING, "GET /api/v1/documents": WORK["GET /api/v1/documents"] });
    const where = visit("/");
    await userEvent.click(await screen.findByRole("button", { name: "Make flashcards from your documents" }));
    expect(where()).toBe("/study/flashcards");
  });

  it("asks the library from the question box with Enter; Shift+Enter is a new line", async () => {
    mockApi(WORK);
    const where = visit("/");
    const box = await screen.findByRole("textbox", { name: "Ask your library" });
    expect(screen.getByRole("button", { name: "Ask" })).toBeDisabled();
    await userEvent.type(box, "What is{Shift>}{Enter}{/Shift}RuBisCO?");
    expect(where()).toBe("/");
    await userEvent.type(box, "{Enter}");
    expect(where()).toContain("/chat");
  });

  it("says when no model is active and leads to one", async () => {
    mockApi({ ...WORK, ...NO_MODEL });
    const where = visit("/");
    expect(await screen.findByText("No model is active, so questions cannot be answered yet.")).toBeInTheDocument();
    await userEvent.click(main().getByRole("button", { name: "Choose a model" }));
    expect(where()).toBe("/models");
  });

  it("choosing an installed model starts it and hands the keyboard back to the question", async () => {
    const mock = mockApi({ ...WORK, ...NO_MODEL, "GET /api/v1/models/installed": [{ ...MODEL, installed: true }], "POST /api/v1/models/activate": () => new Promise(() => {}) });
    visit("/");
    await userEvent.click(await screen.findByRole("button", { name: "Choose a model" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: MODEL.name }));
    expect(await screen.findByText(/Your model is loading/)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("textbox", { name: "Ask your library" })).toHaveFocus());
    expect(mock.calls.find((c) => c.path === "/api/v1/models/activate")?.body).toEqual({ id: MODEL.id });
  });

  it("the first time, gives the steps in order instead of empty places", async () => {
    mockApi({ ...NOTHING, ...NO_MODEL });
    const where = visit("/");
    const steps = await screen.findByRole("region", { name: "Start here" });
    expect(within(steps).getAllByRole("listitem")[0]).toHaveAttribute("aria-current", "step");
    expect(within(steps).getByRole("button", { name: "Open Models" })).toBeInTheDocument();
    expect(within(steps).getByRole("link", { name: "New presentation" })).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "Ask your library" })).toBeNull();
    expect(screen.queryByRole("complementary", { name: "Today" })).toBeNull();
    expect(screen.queryByRole("region", { name: "Pick up where you left off" })).toBeNull();
    await userEvent.click(within(steps).getByRole("button", { name: "Add documents" }));
    expect(where()).toBe("/library");
  });

  it("once documents are added, the first step is done and questions can be asked", async () => {
    mockApi({ ...NOTHING, ...NO_MODEL, "GET /api/v1/library": [DOC()] });
    visit("/");
    const steps = await screen.findByRole("region", { name: "Start here" });
    expect(screen.getByRole("textbox", { name: "Ask your library" })).toBeInTheDocument();
    const [docs, model] = within(steps).getAllByRole("listitem");
    expect(docs).toHaveTextContent("Done");
    expect(model).toHaveAttribute("aria-current", "step");
    expect(within(steps).queryByRole("button", { name: "Add documents" })).toBeNull();
  });

  it("someone who has only taken quizzes keeps today's overview, with the weakest topic", async () => {
    mockApi({ ...NOTHING, "GET /api/v1/study/dashboard": DASH({ cards_total: 0, cards_due: 0, weak_topics: [{ topic: "Osmosis", score: 0.4, questions: 5 }], recent_attempts: [{ id: "a1", score: 0.4, finished_at: "2026-12-01T10:00:00Z", kind: "quiz" }] }), "GET /api/v1/library": [DOC()] });
    visit("/");
    expect(await within(await screen.findByRole("complementary", { name: "Today" })).findByText("Osmosis")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Start here" })).toBeNull();
  });

  it("while the half that failed is tried again, what did load stays and the keyboard stays in its place", async () => {
    const mock = mockApi({ ...WORK, "GET /api/v1/documents": () => new Response("{}", { status: 500 }) });
    visit("/");
    const retry = await screen.findByRole("button", { name: "Try again" });
    let answer!: (v: unknown) => void;
    mock.routes["GET /api/v1/documents"] = () => new Promise((r) => { answer = r; });
    await userEvent.click(retry);
    expect(screen.getByRole("link", { name: "Krebs cycle questions" })).toBeInTheDocument();
    expect(screen.queryByRole("status", { name: "Loading your recent work" })).toBeNull();
    expect(screen.getByRole("region", { name: "Pick up where you left off" })).toHaveFocus();
    expect(mock.calls.filter((c) => c.path === "/api/v1/chats")).toHaveLength(1); // only what failed is asked again
    await act(async () => { answer(WORK["GET /api/v1/documents"]); });
    expect(await screen.findByRole("link", { name: "Lab report on maize" })).toBeInTheDocument();
  });

  it("says when recent work or the study overview cannot be loaded, and tries again", async () => {
    const gone = () => new Response("{}", { status: 500 });
    const mock = mockApi({ ...WORK, "GET /api/v1/documents": gone, "GET /api/v1/study/dashboard": gone });
    visit("/");
    expect(await screen.findByText("Some of your recent work could not be loaded.")).toBeInTheDocument();
    expect(screen.getByText("Your study overview could not be loaded.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Krebs cycle questions" })).toBeInTheDocument(); // what did load stays
    mock.routes["GET /api/v1/documents"] = WORK["GET /api/v1/documents"];
    mock.routes["GET /api/v1/study/dashboard"] = WORK["GET /api/v1/study/dashboard"];
    for (const retry of screen.getAllByRole("button", { name: "Try again" })) await userEvent.click(retry);
    expect(await screen.findByRole("link", { name: "Lab report on maize" })).toBeInTheDocument();
    expect(await screen.findByText("5 cards are due")).toBeInTheDocument();
  });
});

describe("engine status", () => {
  beforeEach(async () => {
    vi.unstubAllGlobals();
    useUi.setState({ sidebarOpen: true, menuOpen: false, wide: false, paletteOpen: false });
    await initI18n("en");
  });

  it("says when the engine is not reachable, and says nothing of the network then", async () => {
    mockApi({ "GET /api/v1/health": () => new Response("{}", { status: 500 }) });
    visit("/");
    expect(await screen.findByText("Engine not reachable")).toBeInTheDocument();
    expect(screen.queryByText("Online research on")).toBeNull();
    expect(screen.queryByText("Offline mode")).toBeNull();
  });

  it("does not ask again and again for a switch that cannot be read", async () => {
    const mock = mockApi({ "GET /api/v1/settings": () => new Response("{}", { status: 500 }) });
    visit("/");
    await screen.findByText("Engine ready");
    await act(async () => { await new Promise((r) => setTimeout(r, 300)); });
    expect(mock.calls.filter((c) => c.path === "/api/v1/settings").length).toBeLessThanOrEqual(2);
    expect(screen.queryByText("Offline mode")).toBeNull(); // not known is not "off"
  });

  it("says when online research is on but the computer has no connection, also as the single dot", async () => {
    const onLine = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    useUi.setState({ sidebarOpen: false });
    mockApi();
    visit("/");
    expect(await screen.findByText("Engine ready. No internet")).toBeInTheDocument();
    onLine.mockReturnValue(true);
    act(() => { window.dispatchEvent(new Event("online")); });
    expect(screen.getByText("Engine ready. Online research on")).toBeInTheDocument();
    onLine.mockRestore();
  });
});

describe("search window", () => {
  beforeEach(async () => {
    vi.unstubAllGlobals();
    useUi.setState({ sidebarOpen: true, menuOpen: false, wide: false, paletteOpen: false, theme: "light" });
    await initI18n("en");
  });
  const open = async () => {
    await screen.findByRole("navigation", { name: "Main" });
    await userEvent.keyboard("{Control>}k{/Control}");
    return screen.findByRole("dialog", { name: "Find a page or an action" });
  };

  it("says when nothing matches, and where documents are searched", async () => {
    mockApi();
    visit("/");
    const box = await open();
    await userEvent.type(within(box).getByRole("combobox"), "qqqq");
    expect(within(box).getByText("Nothing matches “qqqq”.")).toBeInTheDocument();
    expect(within(box).getByText(/To search inside your documents, open the Library\./)).toBeInTheDocument();
    expect(within(box).queryAllByRole("option")).toHaveLength(0);
  });

  it("the words typed win over letters found here and there, which still help when nothing else does", async () => {
    mockApi();
    visit("/");
    const box = await open();
    const field = within(box).getByRole("combobox");
    await userEvent.type(field, "menu"); // "documents, pdf, upload" has these letters in order too
    expect(within(box).getAllByRole("option").map((o) => o.textContent)).toEqual(["Collapse menu"]);
    await userEvent.clear(field);
    await userEvent.type(field, "stdy");
    expect(within(box).getAllByRole("option")[0]).toHaveTextContent("Study");
  });

  it("names actions by what they will do, and marks the language in use", async () => {
    mockApi();
    visit("/");
    const box = await open();
    expect(within(box).getByRole("option", { name: "Switch language to English In use" })).toBeInTheDocument();
    expect(within(box).getByRole("option", { name: "Collapse menu" })).toBeInTheDocument();
    await userEvent.click(within(box).getByRole("option", { name: "Use the dark theme" }));
    expect(useUi.getState().theme).toBe("dark");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("offers the side panel only on the page that has one", async () => {
    mockApi();
    visit("/");
    const box = await open();
    expect(within(box).queryByRole("option", { name: "Show or hide the side panel" })).toBeNull();
    await userEvent.keyboard("{Escape}");
    cleanup();
    visit("/reader/d1");
    expect(within(await open()).getByRole("option", { name: "Show or hide the side panel" })).toBeInTheDocument();
  });

  it("closes with Escape and gives the focus back", async () => {
    mockApi();
    visit("/");
    const button = await screen.findByRole("button", { name: /^Search/ });
    await userEvent.click(button);
    expect(await screen.findByRole("combobox")).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() => expect(button).toHaveFocus());
  });

  it("finds a language by its name typed without accents", async () => {
    mockApi();
    visit("/");
    const box = await open();
    await userEvent.type(within(box).getByRole("combobox"), "francais");
    expect(within(box).getAllByRole("option").map((o) => o.textContent)).toEqual(["Switch language to Français"]);
  });

  it("a shortcut does not leave a window that waits for an answer", async () => {
    mockApi();
    const where = visit("/");
    await screen.findByRole("navigation", { name: "Main" });
    const asking = document.body.appendChild(document.createElement("div"));
    asking.setAttribute("aria-modal", "true");
    await userEvent.keyboard("{Control>}{Shift>}n{/Shift}{/Control}");
    expect(where()).toBe("/");
    asking.remove();
  });

  it("prints a shortcut that works: New chat", async () => {
    mockApi();
    const where = visit("/");
    expect(within(await open()).getByRole("option", { name: /^New chat/ })).toHaveTextContent("Ctrl+Shift+N");
    await userEvent.keyboard("{Escape}");
    await userEvent.keyboard("{Control>}{Shift>}n{/Shift}{/Control}");
    expect(where()).toBe("/chat");
  });
});
