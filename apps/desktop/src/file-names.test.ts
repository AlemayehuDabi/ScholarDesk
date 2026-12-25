import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const walk = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? [p, ...walk(p)] : [p]; });

// Windows and macOS do not tell "Paper.tsx" from "paper.ts": the import finds the wrong file there, and only there.
describe("file names", () => {
  it("differ by more than capital letters, also without the extension", () => {
    const seen = new Map<string, string>(), clashes: string[] = [];
    for (const path of walk("src")) {
      const name = path.replace(/\.tsx?$/, ""), other = seen.get(name.toLowerCase());
      if (other !== undefined && other !== name) clashes.push(`${other} and ${name}`);
      seen.set(name.toLowerCase(), name);
    }
    expect(clashes).toEqual([]);
  });
});
