import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Gate } from "@/app/App";
import { Dialog } from "@/components/Dialog";
import { initI18n } from "@/lib/i18n";
import { mockApi } from "@/test/mockApi";

function renderUi(ui: React.ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>{ui}</MemoryRouter></QueryClientProvider>);
}
beforeEach(async () => { vi.unstubAllGlobals(); await initI18n("en"); });
afterEach(() => { vi.restoreAllMocks(); });
const ST = (over: object = {}) => ({ enabled: true, locked: false, idleMinutes: 10, minLength: 8, recoveryPossible: false, ...over });

describe("app lock", () => {
  it("shows only the lock screen while locked and unlocks with the passphrase", async () => {
    let locked = true;
    const mock = mockApi({
      "GET /api/v1/vault/status": () => ST({ locked }),
      "POST /api/v1/vault/unlock": ({ body }: { body: unknown }) => { if ((body as { passphrase: string }).passphrase === "right pass") { locked = false; return ST(); } return new Response(JSON.stringify({ detail: "That passphrase is not right." }), { status: 403, headers: { "content-type": "application/json" } }); },
    });
    renderUi(<Gate />);
    const user = userEvent.setup();
    expect(await screen.findByRole("heading", { name: "ScholarDesk is locked" })).toBeInTheDocument();
    expect(screen.queryByRole("navigation")).not.toBeInTheDocument(); // nothing of the app is reachable behind it
    await user.type(screen.getByLabelText("Passphrase"), "wrong");
    await user.click(screen.getByRole("button", { name: "Unlock" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("not right");
    await user.clear(screen.getByLabelText("Passphrase"));
    await user.type(screen.getByLabelText("Passphrase"), "right pass");
    await user.click(screen.getByRole("button", { name: "Unlock" }));
    await waitFor(() => expect(screen.queryByRole("heading", { name: "ScholarDesk is locked" })).not.toBeInTheDocument());
    expect(mock.calls.filter((c) => c.path === "/api/v1/vault/unlock").length).toBe(2);
  });

  it("locks by itself after the idle time", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let locked = false;
    const mock = mockApi({ "GET /api/v1/vault/status": () => ST({ locked, idleMinutes: 5 }), "POST /api/v1/vault/lock": () => { locked = true; return ST({ locked }); } });
    renderUi(<Gate />);
    await waitFor(() => expect(mock.calls.some((c) => c.path === "/api/v1/vault/status")).toBe(true));
    await vi.advanceTimersByTimeAsync(5 * 60_000 + 100);
    await waitFor(() => expect(mock.calls.some((c) => c.method === "POST" && c.path === "/api/v1/vault/lock")).toBe(true));
    expect(await screen.findByRole("heading", { name: "ScholarDesk is locked" })).toBeInTheDocument();
    vi.useRealTimers();
  });
});

describe("Dialog", () => {
  function Host() {
    const [open, setOpen] = useState(false);
    return (<><button onClick={() => setOpen(true)}>Open</button>{open && <Dialog label="Demo" onClose={() => setOpen(false)}><input aria-label="first" /><button>last</button></Dialog>}</>);
  }
  it("moves focus in, keeps Tab inside, closes on Escape and returns focus", async () => {
    render(<Host />);
    const user = userEvent.setup();
    const opener = screen.getByRole("button", { name: "Open" });
    await user.click(opener);
    const dlg = screen.getByRole("dialog", { name: "Demo" });
    expect(within(dlg).getByLabelText("first")).toHaveFocus();
    await user.tab();
    expect(within(dlg).getByRole("button", { name: "last" })).toHaveFocus();
    await user.tab();
    expect(within(dlg).getByLabelText("first")).toHaveFocus(); // wrapped round: focus never leaves the dialog
    await user.tab({ shift: true });
    expect(within(dlg).getByRole("button", { name: "last" })).toHaveFocus();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });
});
