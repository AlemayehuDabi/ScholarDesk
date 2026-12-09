import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { NumberField } from "./NumberField";

function Harness() {
  const [v, setV] = useState(20);
  return (<><NumberField label="Count" value={v} onChange={setV} min={1} max={80} /><output data-testid="v">{v}</output></>);
}

describe("NumberField", () => {
  it("can be cleared and retyped without being clamped per keystroke", async () => {
    render(<Harness />);
    const input = screen.getByLabelText("Count");
    const user = userEvent.setup();
    await user.clear(input);
    expect(input).toHaveValue(null); // genuinely empty while typing
    await user.type(input, "12");
    expect(input).toHaveValue(12);
    expect(screen.getByTestId("v")).toHaveTextContent("12");
  });
  it("clamps on blur and restores a sensible value for empty or out-of-range input", async () => {
    render(<Harness />);
    const input = screen.getByLabelText("Count");
    const user = userEvent.setup();
    await user.clear(input); await user.type(input, "500"); await user.tab();
    expect(input).toHaveValue(80);
    await user.clear(input); await user.tab();
    expect(input).toHaveValue(1);
    expect(screen.getByTestId("v")).toHaveTextContent("1");
  });
});
