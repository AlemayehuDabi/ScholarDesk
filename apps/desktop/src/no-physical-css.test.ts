import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const walk = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : p.endsWith(".tsx") ? [p] : []; });
// Physical left/right utilities break right-to-left layouts: use ms-/me-/ps-/pe-/start/end instead (AGENTS rule 6).
const PHYSICAL = /(?:^|[\s"'`])(?:-?m[lr]-|p[lr]-|text-(?:left|right)\b|float-(?:left|right)\b|(?:border|rounded)-(?:l|r)(?:-|\b)|(?:left|right)-\d+(?![\d/]))/;

describe("right-to-left safety", () => {
  it("uses logical CSS utilities only", () => {
    const bad: string[] = [];
    for (const f of walk("src")) {
      readFileSync(f, "utf8").split("\n").forEach((line, i) => { if (/className|class=/.test(line) && PHYSICAL.test(line)) bad.push(`${f}:${i + 1}`); });
    }
    expect(bad).toEqual([]);
  });
});
