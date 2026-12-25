import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { initI18n } from "@/lib/i18n";
import { Check, Field, inputClass, SearchBox, Switch } from "./fields";
import { Failed, Row, List, Tabs, useConfirm, Window, Working } from "./page";
import { TipProvider } from "./tools";

const show = (ui: React.ReactNode) => render(<MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><TipProvider>{ui}</TipProvider></MemoryRouter>);

describe("the shared parts of a page", () => {
  beforeEach(async () => { await initI18n("en"); });

  it("tabs move with the arrow keys, wrap around and take the focus along", async () => {
    const T = () => { const [v, set] = useState<"a" | "b" | "c">("a"); return <Tabs label="Views" value={v} onChange={set} items={[{ value: "a", label: "One" }, { value: "b", label: "Two", count: 3 }, { value: "c", label: "Three" }]} />; };
    show(<T />);
    await userEvent.tab();
    await userEvent.keyboard("{ArrowRight}");
    expect(screen.getByRole("tab", { name: /Two/ })).toHaveFocus();
    expect(screen.getByRole("tab", { name: /Two/ })).toHaveAttribute("aria-selected", "true");
    await userEvent.keyboard("{Home}{ArrowLeft}");
    expect(screen.getByRole("tab", { name: "Three" })).toHaveFocus();
  });

  it("a question is answered yes, no, or no by Escape, and starts on Cancel", async () => {
    const said = vi.fn();
    const Q = () => { const [ask, asking] = useConfirm(); return <><button onClick={() => void ask({ title: "Delete “Notes”?", action: "Delete", danger: true }).then(said)}>go</button>{asking}</>; };
    show(<Q />);
    await userEvent.click(screen.getByText("go"));
    await waitFor(() => expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus()); // also when a menu gave the focus back first
    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(said).toHaveBeenLastCalledWith(true));
    await userEvent.click(screen.getByText("go"));
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(said).toHaveBeenLastCalledWith(false));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByText("go")).toHaveFocus();
  });

  it("a row opens as a whole and keeps its own buttons", async () => {
    const open = vi.fn(), ask = vi.fn();
    show(<List label="Things"><Row title="Notes" sub="6 pages" onOpen={open}><button onClick={ask}>Ask</button></Row></List>);
    const row = within(screen.getByRole("list", { name: "Things" }));
    await userEvent.click(row.getByRole("button", { name: "Notes" }));
    await userEvent.click(row.getByRole("button", { name: "Ask" }));
    expect(open).toHaveBeenCalledTimes(1);
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it("fields say their name, help and error; search empties with Escape", async () => {
    const change = vi.fn(), set = vi.fn(), tick = vi.fn();
    show(<><Field label="Port" error="Use a number">{(a) => <input {...a} className={inputClass} />}</Field><SearchBox label="Find" value="leaf" onChange={change} /><Switch aria-label="Online" checked={false} onChange={set} /><Check checked={false} onChange={tick}>Short answer</Check></>);
    expect(screen.getByLabelText("Port")).toHaveAccessibleDescription("Use a number");
    expect(screen.getByLabelText("Port")).toBeInvalid();
    fireEvent.keyDown(screen.getByRole("searchbox", { name: "Find" }), { key: "Escape" });
    expect(change).toHaveBeenCalledWith("");
    await userEvent.click(screen.getByRole("switch", { name: "Online" }));
    expect(set).toHaveBeenCalledWith(true);
    await userEvent.click(screen.getByLabelText("Short answer"));
    expect(tick).toHaveBeenCalledWith(true);
  });

  it("a failure is announced and can be tried again; a job can be stopped; a window closes", async () => {
    const again = vi.fn(), stop = vi.fn(), close = vi.fn();
    show(<><Failed onRetry={again} /><Working label="Reading page 2" value={0.4} onStop={stop} /><Window title="Edit card" onClose={close} foot={<button>Save</button>}>body</Window></>);
    expect(screen.getByRole("alert")).toHaveTextContent("This could not be loaded.");
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    await userEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "40");
    await userEvent.click(within(screen.getByRole("dialog", { name: "Edit card" })).getByRole("button", { name: "Close" }));
    expect([again, stop, close].map((f) => f.mock.calls.length)).toEqual([1, 1, 1]);
  });
});
