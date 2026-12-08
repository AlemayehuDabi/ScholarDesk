import { describe, expect, it } from "vitest";
import { applyUiToDocument, resolveTheme, useUi } from "./ui";

describe("ui store", () => {
  it("clamps text scale to 90-150%", () => {
    useUi.getState().setTextScale(3);
    expect(useUi.getState().textScale).toBe(1.5);
    useUi.getState().setTextScale(0.1);
    expect(useUi.getState().textScale).toBe(0.9);
  });
  it("resolves the system theme", () => {
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("light", true)).toBe("light");
  });
  it("applies theme, scale and dyslexia font to the document", () => {
    applyUiToDocument({ theme: "dark", textScale: 1.25, dyslexiaFont: true });
    const root = document.documentElement;
    expect(root.dataset.theme).toBe("dark");
    expect(root.style.getPropertyValue("--font-scale")).toBe("1.25");
    expect(root.dataset.font).toBe("dyslexia");
    applyUiToDocument({ theme: "light", textScale: 1, dyslexiaFont: false });
    expect(root.dataset.font).toBeUndefined();
  });
});
