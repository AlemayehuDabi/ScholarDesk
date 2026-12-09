import { describe, expect, it } from "vitest";
import { formatInterval, mmss, pct } from "./format";

describe("formatInterval", () => {
  it("picks a sensible unit", () => {
    expect(formatInterval(0.0001, "en")).toMatch(/^</);
    expect(formatInterval(10 / 1440, "en")).toBe("10 min");
    expect(formatInterval(3 / 24, "en")).toBe("3 hr");
    expect(formatInterval(2, "en")).toBe("2 days");
    expect(formatInterval(75, "en")).toBe("3 mths");
    // minutes and months must never look alike (the narrow style rendered both as "m")
    expect(formatInterval(10 / 1440, "en")).not.toBe(formatInterval(300, "en"));
  });
  it("localises digits and units", () => {
    expect(formatInterval(2, "fr")).toContain("2");
    expect(formatInterval(2, "ar")).not.toBe(formatInterval(2, "en"));
  });
});

describe("helpers", () => {
  it("formats timers and percentages", () => {
    expect(mmss(65)).toBe("1:05");
    expect(mmss(-3)).toBe("0:00");
    expect(pct(0.756)).toBe(76);
    expect(pct(null)).toBe(0);
  });
});
