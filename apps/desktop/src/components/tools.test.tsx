import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Undo2 } from "lucide-react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { Notice, Segmented, TipProvider, ToolButton, shortcut } from "./tools";

function Sides() {
  const [side, setSide] = useState<"slides" | "outline" | "notes">("slides");
  return (
    <Segmented label="View" value={side} onChange={setSide} options={[{ value: "slides", label: "Slides" }, { value: "outline", label: "Outline" }, { value: "notes", label: "Notes" }]} />
  );
}

describe("tools", () => {
  it("an icon button says its name and shortcut on keyboard focus", async () => {
    const click = vi.fn();
    render(<TipProvider><ToolButton icon={Undo2} label="Undo" keys="mod+z" onClick={click} /></TipProvider>);
    const user = userEvent.setup();
    await user.tab();
    const button = screen.getByRole("button", { name: "Undo" });
    expect(button).toHaveFocus();
    expect(button).toHaveAttribute("aria-keyshortcuts", "Control+Z");
    expect(await screen.findByRole("tooltip")).toHaveTextContent("UndoCtrl+Z");
    await user.keyboard("{Enter}");
    expect(click).toHaveBeenCalledOnce();
    expect(shortcut("mod+shift+up")).toBe("Ctrl+Shift+↑");
  });

  it("a written label needs no tip, and a toggle says whether it is on", () => {
    render(<ToolButton icon={Undo2} label="Notes" showLabel pressed />); // no provider: nothing to show
    expect(screen.getByRole("button", { name: "Notes", pressed: true })).toHaveTextContent("Notes");
  });

  it("arrow keys move a segmented choice, mirrored in right-to-left", async () => {
    const user = userEvent.setup();
    const { unmount } = render(<Sides />);
    await user.tab();
    await user.keyboard("{ArrowRight}");
    expect(screen.getByRole("radio", { name: "Outline" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "Outline" })).toHaveFocus();
    await user.keyboard("{ArrowLeft}{ArrowLeft}");
    expect(screen.getByRole("radio", { name: "Notes" })).toBeChecked(); // around the end
    unmount();
    document.documentElement.dir = "rtl";
    render(<Sides />);
    await user.tab();
    await user.keyboard("{ArrowLeft}");
    expect(screen.getByRole("radio", { name: "Outline" })).toBeChecked();
    document.documentElement.dir = "ltr";
  });

  it("an error is announced and offers the way out", () => {
    render(<Notice tone="danger" action={<button type="button">Try again</button>}>Not saved</Notice>);
    expect(screen.getByRole("alert")).toHaveTextContent("Not saved");
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });
});
