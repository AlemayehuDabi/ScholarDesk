import { pickOption } from "@/test/select";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppRoutes } from "@/app/App";
import { keepFocus } from "@/features/settings/parts";
import { initI18n } from "@/lib/i18n";
import { mockApi, sseResponse, type Mock } from "@/test/mockApi";
import { useUi } from "@/stores/ui";

function renderAt(path: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><AppRoutes /></MemoryRouter>
    </QueryClientProvider>,
  );
}
beforeEach(async () => {
  vi.unstubAllGlobals();
  useUi.setState({ language: "en", theme: "system", textScale: 1, dyslexiaFont: false });
  Object.assign(window, { innerWidth: 1280 });
  await initI18n("en");
});
afterEach(() => { vi.restoreAllMocks(); });

const posts = (m: Mock, path: string) => m.calls.filter((c) => c.method === "POST" && c.path === path);
const puts = (m: Mock) => m.calls.filter((c) => c.method === "PUT" && c.path === "/api/v1/settings").map((c) => c.body as Record<string, unknown>);
const region = (name: string) => screen.findByRole("region", { name });
const no = (status: number, detail: string) => new Response(JSON.stringify({ detail }), { status, headers: { "content-type": "application/json" } });

describe("settings sections", () => {
  it("shows one section at a time and marks it in the list", async () => {
    mockApi();
    renderAt("/settings");
    const user = userEvent.setup();
    const list = await screen.findByRole("navigation", { name: "Settings sections" });
    expect(await region("Appearance")).toBeInTheDocument();
    expect(within(list).getByRole("link", { name: "Appearance" })).toHaveAttribute("aria-current", "page");
    await user.click(within(list).getByRole("link", { name: "Language" }));
    expect(await region("Language")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Appearance" })).not.toBeInTheDocument();
    expect(within(list).getByRole("link", { name: "Language" })).toHaveAttribute("aria-current", "page");
    expect(within(list).getByRole("link", { name: "Appearance" })).not.toHaveAttribute("aria-current");
  });

  it("keeps what was typed in a section while another one is shown", async () => {
    mockApi({ "GET /api/v1/classroom/status": { host: { running: false }, client: { saved: false, connected: false } } });
    renderAt("/settings/classroom");
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText("Class name"), "Room 12");
    await user.click(screen.getByRole("link", { name: "Updates" }));
    expect(await region("Updates")).toBeInTheDocument();
    await user.click(screen.getByRole("link", { name: /Classroom/ }));
    expect(screen.getByLabelText("Class name")).toHaveValue("Room 12");
  });

  it("offers the sections as a menu when the window is narrow", async () => {
    Object.assign(window, { innerWidth: 700 });
    mockApi();
    renderAt("/settings");
    const user = userEvent.setup();
    expect(await region("Appearance")).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "Settings sections" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Settings sections: Appearance" }));
    await user.click(await screen.findByRole("menuitem", { name: /Updates/ }));
    expect(await region("Updates")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Settings sections: Updates" })).toBeInTheDocument();
  });
});

describe("appearance and language", () => {
  it("saves the theme and the dyslexia font at once", async () => {
    const mock = mockApi();
    renderAt("/settings/appearance");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("radio", { name: "Dark" }));
    await waitFor(() => expect(puts(mock).at(-1)).toMatchObject({ theme: "dark" }));
    expect(useUi.getState().theme).toBe("dark");
    await user.click(screen.getByRole("switch", { name: "Dyslexia-friendly font" }));
    await waitFor(() => expect(puts(mock).at(-1)).toMatchObject({ dyslexia_font: true }));
    expect(useUi.getState().dyslexiaFont).toBe(true);
    expect(await screen.findByText("Saved")).toBeInTheDocument();
  });

  it("changes the text size when the slider is let go, not while it moves", async () => {
    const mock = mockApi();
    renderAt("/settings/appearance");
    const slider = await screen.findByRole("slider", { name: "Text size" });
    fireEvent.change(slider, { target: { value: "1.2" } });
    expect(slider).toHaveAttribute("aria-valuetext", "120%");
    expect(useUi.getState().textScale).toBe(1); // only the sample follows
    expect(puts(mock).length).toBe(0);
    fireEvent.keyUp(slider, { key: "ArrowRight" });
    await waitFor(() => expect(puts(mock).at(-1)).toMatchObject({ text_scale: 1.2 }));
    expect(useUi.getState().textScale).toBe(1.2);
  });

  it("lists every language by its own name and changes the app at once", async () => {
    const mock = mockApi();
    renderAt("/settings/language");
    const user = userEvent.setup();
    const english = await screen.findByRole("button", { name: /^English/ }), french = screen.getByRole("button", { name: /^Français/ });
    expect(english).toHaveAttribute("aria-pressed", "true");
    english.focus();
    await user.keyboard("{ArrowDown}"); // moving through the list changes nothing
    await user.click(english); // nor does choosing the language that is on
    expect(puts(mock).length).toBe(0);
    await user.click(french);
    expect(await screen.findByRole("region", { name: "Langue" })).toBeInTheDocument();
    expect(french).toHaveAttribute("aria-pressed", "true");
    await waitFor(() => expect(puts(mock).at(-1)).toMatchObject({ language: "fr" }));
    expect(useUi.getState().language).toBe("fr");
  });
});

/** A job stream that ends only when the test says so. */
function held() {
  let send: (events: [string, unknown][]) => void = () => undefined;
  const body = new ReadableStream<Uint8Array>({ start(c) { send = (events) => { c.enqueue(new TextEncoder().encode(events.map(([e, d]) => `event: ${e}\ndata: ${JSON.stringify(d)}\n\n`).join(""))); c.close(); }; } });
  return { response: new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } }), send: (events: [string, unknown][]) => send(events) };
}

describe("encrypted vault settings", () => {
  const vault = (over: object = {}) => ({ enabled: false, locked: false, idleMinutes: 10, minLength: 8, recoveryPossible: false, ...over });

  it("says what it does not protect, and turns on when the two passphrases match", async () => {
    let on = false;
    const mock = mockApi({
      "GET /api/v1/vault/status": () => vault({ enabled: on }),
      "POST /api/v1/vault/enable": { jobId: "en" },
      "GET /api/v1/jobs/en/events": () => { on = true; return sseResponse([["done", { result: {} }]]); },
    });
    renderAt("/settings/vault");
    const user = userEvent.setup();
    const sec = await region("Encrypted vault");
    expect(await within(sec).findByText("What it does not protect")).toBeInTheDocument();
    expect(within(sec).getByText("If you forget the passphrase")).toBeInTheDocument();
    const turnOn = within(sec).getByRole("button", { name: "Turn on the vault" });
    const pass = within(sec).getByLabelText("Passphrase"), again = within(sec).getByLabelText("Repeat the passphrase");
    await user.type(pass, "correct horse");
    await user.type(again, "correct"); // a beginning of the first: not wrong yet
    expect(within(sec).queryByText("The two passphrases are different.")).not.toBeInTheDocument();
    await user.tab(); // left like that, it is
    expect(within(sec).getByText("The two passphrases are different.")).toBeInTheDocument();
    expect(turnOn).toBeDisabled();
    await user.type(again, " horse");
    expect(within(sec).queryByText("The two passphrases are different.")).not.toBeInTheDocument();
    await user.click(turnOn);
    expect(await within(sec).findByText("Your data is now encrypted.")).toBeInTheDocument();
    expect(posts(mock, "/api/v1/vault/enable")[0]!.body).toEqual({ passphrase: "correct horse", idle_minutes: 10 });
    expect(await within(sec).findByRole("button", { name: "Lock now" })).toBeInTheDocument();
  });

  it("changes the passphrase in a window, and says when the current one is wrong", async () => {
    let tries = 0;
    const mock = mockApi({ "GET /api/v1/vault/status": vault({ enabled: true }), "POST /api/v1/vault/change-passphrase": () => (++tries === 1 ? no(403, "That passphrase is not right.") : vault({ enabled: true })) });
    renderAt("/settings/vault");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Change passphrase…" }));
    const win = await screen.findByRole("dialog", { name: "Change passphrase" });
    await user.type(within(win).getByLabelText("Current passphrase"), "old passphrase");
    await user.type(within(win).getByLabelText("New passphrase"), "new passphrase");
    await user.type(within(win).getByLabelText("Repeat the new passphrase"), "new passphrase");
    await user.click(within(win).getByRole("button", { name: "Change passphrase" }));
    expect(await within(win).findByRole("alert")).toHaveTextContent("That passphrase is not right.");
    await user.click(within(win).getByRole("button", { name: "Change passphrase" }));
    expect(await screen.findByText("The passphrase was changed.")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(posts(mock, "/api/v1/vault/change-passphrase")[1]!.body).toEqual({ old: "old passphrase", new: "new passphrase" });
  });

  it("still says that a change failed when its window was closed while it was on the way", async () => {
    let answer: (r: Response) => void = () => undefined;
    mockApi({ "GET /api/v1/vault/status": vault({ enabled: true }), "POST /api/v1/vault/change-passphrase": () => new Promise<Response>((r) => { answer = r; }) });
    renderAt("/settings/vault");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Change passphrase…" }));
    const win = await screen.findByRole("dialog", { name: "Change passphrase" });
    await user.type(within(win).getByLabelText("Current passphrase"), "old passphrase");
    await user.type(within(win).getByLabelText("New passphrase"), "new passphrase");
    await user.type(within(win).getByLabelText("Repeat the new passphrase"), "new passphrase");
    await user.click(within(win).getByRole("button", { name: "Change passphrase" }));
    expect(within(win).queryByRole("button", { name: "Cancel" })).not.toBeInTheDocument(); // it cannot be called back
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await act(async () => answer(no(403, "That passphrase is not right.")));
    expect(await screen.findByRole("alert")).toHaveTextContent("This change was not saved. That passphrase is not right.");
  });

  it("keeps its window in sight when the address moves to another section", async () => {
    mockApi({ "GET /api/v1/vault/status": vault({ enabled: true }) });
    renderAt("/settings/vault");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Change passphrase…" }));
    await user.click(screen.getByRole("link", { name: "Updates" })); // as the command palette or Back would
    expect(await region("Updates")).toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "Change passphrase" })).toBeVisible();
  });

  it("turns off after the passphrase, and keeps a failure in sight when the window was closed", async () => {
    let on = true, stream = held();
    mockApi({ "GET /api/v1/vault/status": () => vault({ enabled: on }), "POST /api/v1/vault/disable": { jobId: "dis" }, "GET /api/v1/jobs/dis/events": () => stream.response });
    renderAt("/settings/vault");
    const user = userEvent.setup();
    const start = async () => {
      await user.click(screen.getByRole("button", { name: "Turn off…" }));
      const win = await screen.findByRole("dialog", { name: "Turn the vault off?" });
      await user.type(within(win).getByLabelText("Passphrase"), "my passphrase");
      await user.click(within(win).getByRole("button", { name: "Turn the vault off" }));
      return win;
    };
    await screen.findByRole("button", { name: "Turn off…" });
    const win = await start();
    expect(await within(win).findByText("Decrypting your data")).toBeInTheDocument();
    await user.keyboard("{Escape}");
    await act(async () => stream.send([["error", { error: "The disk is full." }]]));
    expect(await screen.findByRole("alert")).toHaveTextContent("The disk is full.");
    stream = held();
    await start();
    await act(async () => { on = false; stream.send([["done", { result: {} }]]); });
    expect(await screen.findByText("The vault is off. ScholarDesk opens without a passphrase.")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("saves the time to lock, puts it back when that fails, and locks on request", async () => {
    let fail = false, minutes = 10;
    const mock = mockApi({
      "GET /api/v1/vault/status": () => vault({ enabled: true, idleMinutes: minutes }),
      "POST /api/v1/vault/idle": ({ body }: { body: unknown }) => { if (fail) return no(500, "The disk is full."); minutes = (body as { minutes: number }).minutes; return vault({ enabled: true, idleMinutes: minutes }); },
      "POST /api/v1/vault/lock": vault({ enabled: true, locked: true }),
    });
    renderAt("/settings/vault");
    const user = userEvent.setup();
    const pick = await screen.findByLabelText("Lock automatically");
    await pickOption(user, pick, "30");
    await waitFor(() => expect(posts(mock, "/api/v1/vault/idle")[0]!.body).toEqual({ minutes: 30 }));
    expect(await screen.findByText("Saved")).toBeInTheDocument();
    expect(pick).toHaveTextContent("30");
    fail = true;
    await pickOption(user, pick, "60");
    expect(await screen.findByRole("alert")).toHaveTextContent("This change was not saved. The disk is full.");
    expect(pick).toHaveTextContent("30");
    await user.click(screen.getByRole("button", { name: "Lock now" }));
    await waitFor(() => expect(posts(mock, "/api/v1/vault/lock")[0]!.body).toEqual({ force: true }));
  });
});

describe("updates", () => {
  it("looks for a new version only when asked, and says what it found", async () => {
    let answer: () => unknown = () => ({ current: "1.0.0", latest: "1.0.0", available: false, notes: "", url: "" });
    const mock = mockApi({ "POST /api/v1/system/update-check": () => answer() });
    renderAt("/settings/updates");
    const user = userEvent.setup();
    const check = await screen.findByRole("button", { name: "Check for updates" });
    expect(posts(mock, "/api/v1/system/update-check").length).toBe(0);
    await user.click(check);
    expect(await screen.findByText("You have the latest version.")).toBeInTheDocument();
    answer = () => ({ current: "1.0.0", latest: "1.2.0", available: true, notes: "Faster.", url: "https://example.org/download" });
    await user.click(check);
    expect(await screen.findByText("Version 1.2.0 is available.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open the download page" })).toHaveAttribute("href", "https://example.org/download");
    answer = () => no(502, "Could not reach the update server.");
    await user.click(check);
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not reach the update server.");
    expect(screen.queryByText("Version 1.2.0 is available.")).not.toBeInTheDocument();
  });
});

describe("focus after a button that had to wait", () => {
  it("comes back from nowhere and from around the button, but not from another control", async () => {
    render(<div tabIndex={-1} data-testid="box"><button>Start</button><input aria-label="other" /></div>);
    const button = screen.getByRole("button"), settle = () => new Promise((r) => setTimeout(r, 80));
    screen.getByTestId("box").focus(); // where a second click on a disabled button leaves it
    keepFocus(Promise.resolve(), button);
    await settle();
    expect(button).toHaveFocus();
    screen.getByLabelText("other").focus();
    keepFocus(Promise.resolve(), button);
    await settle();
    expect(screen.getByLabelText("other")).toHaveFocus();
  });
});
