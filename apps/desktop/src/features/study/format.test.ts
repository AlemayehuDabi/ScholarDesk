import { describe, expect, it } from "vitest";
import { formatInterval, mmss, pct, sizeOf } from "./format";

describe("formatInterval", () => {
  it("picks a sensible unit", () => {
    expect(formatInterval(0.0001, "en")).toBe("in 1 min."); // never "in 0 min."
    expect(formatInterval(10 / 1440, "en")).toBe("in 10 min.");
    expect(formatInterval(3 / 24, "en")).toBe("in 3 hr.");
    expect(formatInterval(2, "en")).toBe("in 2 days");
    expect(formatInterval(75, "en")).toBe("in 3 months");
    // minutes and months must never look alike (the narrow style rendered both as "m")
    expect(formatInterval(10 / 1440, "en")).not.toBe(formatInterval(300, "en"));
  });
  it("localises digits and units", () => {
    expect(formatInterval(2, "fr")).toContain("2");
    expect(formatInterval(2, "ar")).not.toBe(formatInterval(2, "en"));
    expect(formatInterval(2, "de")).toBe("in 2 Tagen"); // the case that "in" asks for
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

describe("sizeOf", () => {
  it("sets a short text large and a long one small", () => {
    expect(["Why?", "x".repeat(91), "x".repeat(500)].map((x) => sizeOf(x, [90, 200, 420]))).toEqual([0, 1, 3]);
  });
  it("counts wide characters twice", () => {
    expect(sizeOf("光".repeat(46), [90, 200, 420])).toBe(sizeOf("x".repeat(92), [90, 200, 420]));
  });
});
