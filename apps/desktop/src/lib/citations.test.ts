import { describe, expect, it } from "vitest";
import { readerLink, splitCitations } from "./citations";
import { denormalize, normalizeRects } from "./selection";

describe("splitCitations", () => {
  it("turns valid [n] markers into chips and keeps unknown ones as text", () => {
    const segs = splitCitations("Calvin cycle [1][2]. Odd [9] marker.", new Set([1, 2]));
    expect(segs).toEqual([
      { kind: "text", text: "Calvin cycle " },
      { kind: "cite", n: 1 },
      { kind: "cite", n: 2 },
      { kind: "text", text: ". Odd [9] marker." },
    ]);
  });
  it("handles text without markers", () => {
    expect(splitCitations("plain", new Set())).toEqual([{ kind: "text", text: "plain" }]);
    expect(splitCitations("", new Set())).toEqual([]);
  });
});

describe("readerLink", () => {
  it("opens the exact page and highlights the passage", () => {
    expect(readerLink({ docId: "d1", page: 42, slide: null, chunkId: "c9" })).toBe("/reader/d1?page=42&hl=c9");
    expect(readerLink({ docId: "d1", page: 4, slide: 4, chunkId: "c" })).toBe("/reader/d1?page=4&hl=c");
    expect(readerLink({ docId: "d1", page: null, slide: null, chunkId: "c" })).toBe("/reader/d1?hl=c");
  });
});

describe("selection geometry", () => {
  const page = { left: 100, top: 50, width: 500, height: 800 };
  it("normalises to the page and is zoom independent", () => {
    const at1 = normalizeRects([{ left: 150, top: 130, width: 250, height: 20 }], page);
    const at2 = normalizeRects([{ left: 200, top: 210, width: 500, height: 40 }], { left: 100, top: 50, width: 1000, height: 1600 });
    expect(at1[0]!.map((v) => +v.toFixed(3))).toEqual([0.1, 0.1, 0.6, 0.125]);
    expect(at2[0]!.map((v) => +v.toFixed(3))).toEqual(at1[0]!.map((v) => +v.toFixed(3)));
  });
  it("merges the per-word boxes of one line and ignores slivers", () => {
    const r = normalizeRects(
      [
        { left: 150, top: 130, width: 40, height: 20 },
        { left: 192, top: 130, width: 40, height: 20 },
        { left: 150, top: 200, width: 40, height: 20 },
        { left: 300, top: 300, width: 0.5, height: 20 },
      ],
      page,
    );
    expect(r).toHaveLength(2);
    expect(r[0]![2]).toBeCloseTo((232 - 100) / 500, 3);
  });
  it("round-trips back to pixels", () => {
    const px = denormalize([0.1, 0.1, 0.6, 0.125], { width: 500, height: 800 });
    expect([px.left, px.top, px.width, px.height].map((v) => Math.round(v))).toEqual([50, 80, 250, 20]);
  });
});
