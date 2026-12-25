import { describe, expect, it } from "vitest";
import type { Block } from "@/lib/document";
import { blockLines, blockPairs, linePairs, wordPair, type LinePair } from "./lines";

const show = (p: LinePair) => [p.before, p.after].map((x) => x?.map((w) => (w.op === "equal" ? w.text : w.op === "delete" ? `-${w.text}-` : `+${w.text}+`)).join("") ?? null);
const list = (...items: string[]): Block => ({ id: "l", type: "bullets", ordered: false, items });

describe("before and after, line by line", () => {
  it("marks only the words that went and came, as whole phrases", () => {
    expect(show(wordPair("Light reactions make ATP and NADPH", "Light reactions quickly make ATP"))).toEqual(["Light reactions make ATP- and NADPH-", "Light reactions +quickly +make ATP"]);
    expect(show(wordPair("The stages depend on the other", "The stages rely upon the other"))).toEqual(["The stages -depend on- the other", "The stages +rely upon+ the other"]);
  });
  it("marks nothing when a line was written anew: both are easier to read plain", () => {
    expect(show(wordPair("It releases the oxygen we breathe", "Animals need plants to live"))).toEqual(["It releases the oxygen we breathe", "Animals need plants to live"]);
  });
  it("finds the words of a language without spaces", () => {
    expect(show(wordPair("植物把光能变成化学能", "植物把光能变成糖"))[1]).toContain("+糖+");
  });
  it("leaves out the lines that stayed, and shows lines that came or went alone", () => {
    expect(linePairs(["a", "b", "c"], ["a", "x", "c"]).map(show)).toEqual([["b", "x"]]);
    expect(linePairs(["a", "c"], ["a", "b", "c"]).map(show)).toEqual([[null, "b"]]);
    expect(linePairs(["a", "b", "c", "d"], ["d"]).map(show)).toEqual([["a", null], ["b", null], ["c", null]]);
    expect(linePairs(["a"], ["x", "y", "z"]).map(show)).toEqual([["a", "x"], [null, "y"], [null, "z"]]);
    expect(linePairs(["a", "b"], ["a", "b"])).toEqual([]);
  });
  it("reads a list by its points and a table by its rows, without the marks of the text format", () => {
    expect(blockLines(list("**Light** reactions [@cite:r1]", "Calvin *cycle*"))).toEqual(["Light reactions", "Calvin cycle"]);
    expect(blockLines({ id: "t", type: "table", caption: null, header: ["A", "B"], rows: [["1", "2"]] })).toEqual(["A | B", "1 | 2"]);
    expect(blockPairs([list("One", "Two")], [list("One", "Three")]).map(show)).toEqual([["Two", "Three"]]);
  });
});
