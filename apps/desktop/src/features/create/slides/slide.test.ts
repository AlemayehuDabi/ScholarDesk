import { describe, expect, it } from "vitest";
import { diffDocument, type ChartSpec, type Document, type Section } from "@/lib/document";
import { pasteCells, toNumber } from "./ChartPanel";
import { wordAt } from "./LiveText";
import { moveItems } from "./reorder";
import { copySlide } from "./slide";

const slide = (id: string, over: Partial<Section> = {}): Section => ({ id, title: id, level: 1, layout: "title_bullets", blocks: [], notes: null, status: "done", intent: "", ...over });

describe("moving slides", () => {
  const list = ["a", "b", "c", "d", "e"];
  it("moves one slide, or several together, to stand before another", () => {
    expect(moveItems(list, [0], 3)).toEqual(["b", "c", "a", "d", "e"]);
    expect(moveItems(list, [3], 1)).toEqual(["a", "d", "b", "c", "e"]);
    expect(moveItems(list, [0, 3], 5)).toEqual(["b", "c", "e", "a", "d"]);
    expect(moveItems(list, [1, 4], 0)).toEqual(["b", "e", "a", "c", "d"]);
  });
  it("changes nothing when they are already there", () => {
    expect(moveItems(list, [1], 1)).toEqual(list);
    expect(moveItems(list, [1], 2)).toEqual(list);
    expect(moveItems(list, [1, 2], 2)).toEqual(list);
  });
});

describe("a copied slide", () => {
  it("shares no id with the first one, so changing one never changes the other", () => {
    const a = slide("a", { blocks: [{ id: "p", type: "paragraph", text: "x" }] }), b = copySlide(a);
    expect(b).toMatchObject({ title: "a", blocks: [{ type: "paragraph", text: "x" }] });
    expect(b.id).not.toBe(a.id);
    expect(b.blocks[0]!.id).not.toBe("p");
  });
});

describe("the authors of a deck", () => {
  it("are saved when they are changed on the slide", () => {
    const deck = (authors: string[] | null): Document => ({ id: "d", kind: "slides", title: "T", subtitle: null, authors, language: "en", themeId: "atlas", settings: { tone: "neutral" }, sections: [], bibliography: [], version: 1, updatedAt: "" }) as Document;
    expect(diffDocument(deck(null), deck(["Class 7b"]))).toEqual([{ op: "set_meta", patch: { authors: ["Class 7b"] } }]);
    expect(diffDocument(deck(null), deck([]))).toEqual([]);
  });
});

describe("chart data", () => {
  it("reads numbers the way people write them", () => {
    expect(["1,200.5", "12,5", "٤٢", "45 %", "−3", "1\u202f000", "1,200"].map(toNumber)).toEqual([1200.5, 12.5, 42, 45, -3, 1000, 1200]);
    expect(["", "-", "abc", "1.2.3"].map(toNumber)).toEqual([null, null, null, null]);
  });
  const chart: ChartSpec = { type: "bar", title: null, categories: ["Q1", "Q2"], series: [{ name: "S1", values: [1, 2] }] } as ChartSpec;
  it("takes cells pasted from a spreadsheet, and grows to hold them", () => {
    const next = pasteCells(chart, { row: 1, col: 0 }, "5\t6\r\n7\t8\r\n", (n) => `Series ${n}`);
    expect(next.categories).toEqual(["Q1", "Q2", ""]);
    expect(next.series).toEqual([{ name: "S1", values: [1, 5, 7] }, { name: "Series 2", values: [0, 6, 8] }]);
    expect(chart.series[0]!.values).toEqual([1, 2]); // the chart on the slide is replaced, never changed in place
  });
  it("takes a whole table with its headings", () => {
    const next = pasteCells(chart, { row: -1, col: -1 }, "\tRain\tSun\nMay\t3\t9\nJune\t2\t11", (n) => `Series ${n}`);
    expect(next.categories).toEqual(["May", "June"]);
    expect(next.series).toEqual([{ name: "Rain", values: [3, 2] }, { name: "Sun", values: [9, 11] }]);
  });
});

describe("a double click", () => {
  it("means the word under it, also at its end and next to punctuation", () => {
    const pick = (text: string, at: number) => text.slice(...wordAt(text, at));
    expect(pick("The sun, warm.", 5)).toBe("sun");
    expect(pick("The sun, warm.", 9)).toBe("warm");
    expect(pick("The sun", 7)).toBe("sun");
    expect(pick("ترتفع الشمس", 8)).toBe("الشمس");
    expect(wordAt("", 0)).toEqual([0, 0]);
  });
});
