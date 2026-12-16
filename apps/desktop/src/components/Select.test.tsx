import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { pickOption } from "@/test/select";
import { Dialog } from "./Dialog";
import { Select, type SelectOption } from "./Select";

const OPTIONS: SelectOption[] = [
  { value: "", label: "Keep as is" },
  { value: "school", label: "High school" },
  { value: "undergrad", label: "Undergraduate" },
  { value: "phd", label: "PhD", disabled: true },
];

function Harness({ initial = "", onChange = () => {}, disabled = false }: { initial?: string; onChange?: (v: string) => void; disabled?: boolean }) {
  const [v, setV] = useState(initial);
  return <Select aria-label="Level" value={v} disabled={disabled} onChange={(x) => { setV(x); onChange(x); }} options={OPTIONS} />;
}

describe("Select", () => {
  it("shows the selected option's label and opens a list of options on click", async () => {
    const user = userEvent.setup();
    render(<Harness initial="school" />);
    const trigger = screen.getByRole("combobox", { name: "Level" });
    expect(trigger).toHaveTextContent("High school");
    await user.click(trigger);
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual(["Keep as is", "High school", "Undergraduate", "PhD"]);
    expect(screen.getByRole("option", { name: "High school" })).toHaveAttribute("aria-selected", "true");
  });

  it("reports the chosen value and shows it", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    await pickOption(user, screen.getByRole("combobox", { name: "Level" }), "undergrad");
    expect(onChange).toHaveBeenCalledWith("undergrad");
    expect(screen.getByRole("combobox", { name: "Level" })).toHaveTextContent("Undergraduate");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument(); // picking closes the list
  });

  it("supports a real empty-string choice", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Harness initial="school" onChange={onChange} />);
    await pickOption(user, screen.getByRole("combobox", { name: "Level" }), "");
    expect(onChange).toHaveBeenCalledWith("");
    expect(screen.getByRole("combobox", { name: "Level" })).toHaveTextContent("Keep as is");
  });

  it("works from the keyboard: open, move, choose", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Harness initial="school" onChange={onChange} />);
    await user.tab();
    expect(screen.getByRole("combobox", { name: "Level" })).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(await screen.findByRole("listbox")).toBeInTheDocument();
    await user.keyboard("{ArrowDown}{Enter}");
    expect(onChange).toHaveBeenCalledWith("undergrad");
  });

  it("does not open or change when disabled, and a disabled option cannot be picked", async () => {
    const user = userEvent.setup();
    const { unmount } = render(<Harness disabled />);
    await user.click(screen.getByRole("combobox", { name: "Level" }));
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    unmount();

    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    await user.click(screen.getByRole("combobox", { name: "Level" }));
    await user.click(await screen.findByRole("option", { name: "PhD" }));
    expect(onChange).not.toHaveBeenCalled();
  });

  it("falls back to the placeholder when the value matches no option", () => {
    render(<Select aria-label="Paper" value="zzz" onChange={() => {}} options={OPTIONS} placeholder="Choose a paper" />);
    expect(screen.getByRole("combobox", { name: "Paper" })).toHaveTextContent("Choose a paper");
  });

  it("closes only the list on Escape when it is inside a dialog", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<Dialog label="Settings" onClose={onClose}><Harness initial="school" /></Dialog>);
    await user.click(screen.getByRole("combobox", { name: "Level" }));
    await screen.findByRole("listbox");
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    await user.keyboard("{Escape}"); // a second Escape, with nothing open, closes the dialog
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
