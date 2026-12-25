import { describe, expect, it } from "vitest";
import { when } from "./when";

const now = new Date("2026-12-23T18:00:00");
describe("when", () => {
  it("says the time today, names yesterday, and adds the year only when it differs", () => {
    expect(when("2026-12-23T16:42:00", "en", now)).toBe("4:42 PM");
    expect(when("2026-12-23", "en", now)).toBe("today");
    expect(when("2026-12-22T09:00:00", "en", now)).toBe("yesterday");
    expect(when("2026-12-17", "en", now)).toBe("Dec 17");
    expect(when("2025-12-17T09:00:00", "en", now)).toBe("Dec 17, 2025");
    expect(when("2026-12-22T09:00:00", "fr", now)).toBe("hier");
  });
  it("is empty for a missing or broken date", () => { expect(when(null, "en")).toBe(""); expect(when("soon", "en")).toBe(""); });
});
