import { describe, expect, it, vi } from "vitest";
import { Registry } from "./registry";

describe("Registry", () => {
  it("sorts by order then id and rejects duplicates", () => {
    const r = new Registry<{ id: string; order?: number }>("t");
    r.register({ id: "b", order: 2 });
    r.register({ id: "a", order: 2 });
    r.register({ id: "z", order: 1 });
    expect(r.all().map((x) => x.id)).toEqual(["z", "a", "b"]);
    expect(() => r.register({ id: "a" })).toThrow(/already registered/);
    r.register({ id: "a", order: 9 }, { replace: true });
    expect(r.all().map((x) => x.id)).toEqual(["z", "b", "a"]);
  });
  it("notifies subscribers and keeps the snapshot stable between changes", () => {
    const r = new Registry<{ id: string }>("t");
    const fn = vi.fn();
    const off = r.subscribe(fn);
    r.register({ id: "x" });
    expect(fn).toHaveBeenCalledTimes(1);
    expect(r.all()).toBe(r.all());
    off();
    r.register({ id: "y" });
    expect(fn).toHaveBeenCalledTimes(1);
  });
});
