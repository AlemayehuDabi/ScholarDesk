import { describe, expect, it } from "vitest";
import type { Block, Section } from "@/lib/document";
import { addItem, bigNumber, changeTable, fieldFor, nextCell, readBlocks, readLine, refsOf, removeItem, sameField, tidy, writeBlocks, writeLine, type BlocksField, type Field, type LineField } from "./fields";

const sec = (blocks: Block[], over: Partial<Section> = {}): Section => ({ id: "s1", title: "Plants", level: 1, layout: "title_bullets", blocks, notes: null, status: "done", intent: "", ...over });
const p = (id: string, text: string): Block => ({ id, type: "paragraph", text });
const list = (id: string, ...items: string[]): Block => ({ id, type: "bullets", ordered: false, items });
const chart: Block = { id: "ch", type: "chart", caption: null, chart: { type: "bar", categories: ["a"], series: [{ name: "x", values: [1] }] } };
const items = (s: Section, id = "b"): string[] => { const b = s.blocks.find((x) => x.id === id); return b?.type === "bullets" ? b.items : []; };
const line = (s: Section, f: Field | null) => readLine(s, f as LineField, { authors: ["Ana", "Li"] });

describe("what a click on the drawing edits", () => {
  it("knows the title, the authors, captions, sources and table cells by their marks", () => {
    const s = sec([]);
    expect(fieldFor(s, "title", "title", ["title"])).toEqual({ kind: "title" });
    expect(line(s, fieldFor(s, "caption", "authors", ["authors"]))).toBe("Ana, Li");
    expect(fieldFor(s, "caption", "i1.caption", ["i1.caption"])).toEqual({ kind: "caption", id: "i1" });
    expect(fieldFor(s, "source", "q.source", ["q.source"])).toEqual({ kind: "source", id: "q" });
  });
  it("ordinary text is edited as one piece, whatever blocks it is made of", () => {
    const s = sec([p("a", "One"), chart, list("b", "x", "y")]);
    expect(fieldFor(s, "body", "b.1", ["body", "a", "b.0", "b.1"])).toEqual({ kind: "blocks", ids: ["a", "b"], cuts: [] });
    expect(fieldFor(s, "kicker", "", [])).toBeNull();
    expect(fieldFor(s, "page", "", [])).toBeNull();
  });
  it("an empty text box starts as a list where the layout is made of bullets, else as a paragraph", () => {
    const f: BlocksField = { kind: "blocks", ids: [], cuts: [] };
    expect(readBlocks(sec([]), f)[0]).toMatchObject({ type: "bullets", items: [""] });
    expect(readBlocks(sec([], { layout: "quote" }), f)[0]).toMatchObject({ type: "paragraph", text: "" });
  });
});

describe("cards, steps and key figures", () => {
  const s = sec([list("b", "**Light**: is absorbed", "Water: is split", "Only text")], { layout: "cards" });
  const at = (index: number, part: "head" | "body" | null): LineField => ({ kind: "item", id: "b", index, part });

  it("reads the heading and the text of an item, and writes one without touching the other", () => {
    expect([line(s, at(0, "head")), line(s, at(0, "body")), line(s, at(1, "head")), line(s, at(2, null))]).toEqual(["Light", "is absorbed", "Water", "Only text"]);
    expect(items(writeLine(s, at(0, "head"), "Sunlight").section)[0]).toBe("**Sunlight**: is absorbed");
    expect(items(writeLine(s, at(1, "body"), "is *split*").section)[1]).toBe("**Water**: is *split*");
    expect(items(writeLine(s, at(0, "body"), "").section)[0]).toBe("**Light**");
    expect(items(writeLine(s, at(0, "head"), "").section)[0]).toBe("is absorbed");
  });
  it("a long heading stays a heading, and a heading typed with its text becomes both", () => {
    const long = writeLine(s, at(1, "head"), "A heading that has far more than five words").section;
    expect(line(long, at(1, "head"))).toBe("A heading that has far more than five words");
    const only = sec([list("b", "**Light**")], { layout: "cards" });
    expect(items(writeLine(only, at(0, "head"), "Light: is absorbed").section)[0]).toBe("**Light**: is absorbed");
  });
  it("a key figure keeps its number apart from its label", () => {
    const k = sec([list("b", "**42%** of students", "8 in 10 agree")], { layout: "kpis" });
    expect([line(k, at(0, "head")), line(k, at(0, "body")), line(k, at(1, "head"))]).toEqual(["42%", "of students", "8"]);
    expect(items(writeLine(k, at(0, "head"), "Half").section)[0]).toBe("**Half** of students");
  });
  it("Enter adds an item after this one, and an empty item can be taken away again", () => {
    const more = addItem(s, at(0, "body") as Extract<Field, { kind: "item" }>);
    expect(items(more.section)).toHaveLength(4);
    expect(more.field).toEqual(at(1, null));
    const back = removeItem(more.section, more.field as Extract<Field, { kind: "item" }>)!;
    expect(items(back.section)).toEqual(items(s));
    expect(back.field).toEqual(at(0, "body"));
    expect(removeItem(sec([list("b", "x")]), at(0, null) as Extract<Field, { kind: "item" }>)).toBeNull();
  });
  it("typing in the place of the first item makes the list", () => {
    const got = writeLine(sec([], { layout: "steps" }), { kind: "item", id: "new", index: 0, part: null }, "Plan");
    expect(got.section.blocks).toMatchObject([{ type: "bullets", ordered: true, items: ["Plan"] }]);
    expect(refsOf(got.field, got.section)[0]).toBe(`${got.section.blocks[0]!.id}.0`);
  });
});

describe("one big number", () => {
  const big = (blocks: Block[]) => sec(blocks, { layout: "big_number" });
  it("is found like the layout finds it", () => {
    expect(bigNumber(big([{ id: "h", type: "heading", level: 1, text: "120 Gt" }, p("a", "of carbon")]))).toEqual({ number: "120 Gt", numberId: "h", label: "of carbon", labelId: "a" });
    expect(bigNumber(big([p("a", "**62%** of birds")]))).toEqual({ number: "62%", numberId: "a", label: "of birds", labelId: "a" });
  });
  it("editing a number that shares its text with the label keeps both", () => {
    const { section } = writeLine(big([p("a", "**62%** of birds"), chart]), { kind: "number" }, "70%");
    expect(bigNumber(section)).toMatchObject({ number: "70%", label: "of birds" });
    expect(section.blocks.map((b) => b.type)).toEqual(["heading", "paragraph", "chart"]);
    expect(bigNumber(writeLine(big([p("a", "**62%** of birds")]), { kind: "label" }, "of bats").section)).toMatchObject({ number: "62%", label: "of bats" });
  });
  it("typing a long one never splits it or adds text", () => {
    let s = big([]);
    for (const text of ["1", "120 million", "120 million people a year"]) s = writeLine(s, { kind: "number" }, text).section;
    expect(s.blocks).toHaveLength(1);
    expect(bigNumber(s)).toMatchObject({ number: "120 million people a year", label: "" });
    s = writeLine(s, { kind: "label" }, "move").section;
    expect(bigNumber(s)).toMatchObject({ number: "120 million people a year", label: "move" });
  });
});

describe("ordinary text", () => {
  it("keeps charts and pictures where they are and puts new text next to the text", () => {
    const s = sec([p("a", "One"), chart, p("c", "Two")]);
    const f = fieldFor(s, "body", "a", ["a", "c"]) as BlocksField;
    const got = writeBlocks(s, f, [p("a", "One!"), p("n", "New"), p("c", "Two")]);
    expect(got.section.blocks.map((b) => b.id)).toEqual(["a", "ch", "n", "c"]);
    expect(writeBlocks(s, f, [p("n", "All new")]).section.blocks.map((b) => b.id)).toEqual(["n", "ch"]);
    expect(writeBlocks(sec([chart]), { kind: "blocks", ids: [], cuts: [] }, [p("n", "x")]).section.blocks.map((b) => b.id)).toEqual(["n", "ch"]);
  });
  it("a list shared by two columns is edited one column at a time and stays in its column", () => {
    const s = sec([list("b", "1", "2", "3", "4", "5")], { layout: "two_column" });
    const right = fieldFor(s, "body", "b.3", ["b.3", "b.4"]) as BlocksField;
    const shown = readBlocks(s, right);
    expect(shown).toMatchObject([{ type: "bullets", items: ["4", "5"] }]);
    const got = writeBlocks(s, right, [{ ...shown[0]!, items: ["4", "5", "6"] } as Block]);
    expect(got.section.blocks).toMatchObject([{ id: "b", items: ["1", "2", "3"] }, { items: ["4", "5", "6"] }]);
    const again = writeBlocks(got.section, got.field as BlocksField, [{ ...shown[0]!, items: ["4"] } as Block]);
    expect(again.section.blocks).toMatchObject([{ items: ["1", "2", "3"] }, { items: ["4"] }]);
  });
  it("leaves nothing empty behind, and does not touch a slide that has nothing empty", () => {
    const s = sec([p("a", " "), list("b", "x", ""), chart]);
    expect(tidy(s).blocks).toEqual([list("b", "x"), chart]);
    const clean = sec([p("a", "x")]);
    expect(tidy(clean)).toBe(clean);
  });
});

describe("tables", () => {
  const t = { id: "t", type: "table" as const, caption: null, header: ["A", "B"], rows: [["1", "2"], ["3"]] };
  it("edits a cell, even one the row does not have yet", () => {
    const s = sec([t]);
    const got = writeLine(s, { kind: "cell", id: "t", row: 1, col: 1 }, "4").section.blocks[0];
    expect(got).toMatchObject({ header: ["A", "B"], rows: [["1", "2"], ["3", "4"]] });
    expect(line(s, { kind: "cell", id: "t", row: -1, col: 1 })).toBe("B");
  });
  it("adds and removes rows and columns next to the cell, but never the last one", () => {
    expect(changeTable(t, { row: 0, col: 0 }, "rowBelow")).toMatchObject({ table: { rows: [["1", "2"], ["", ""], ["3"]] }, row: 1 });
    expect(changeTable(t, { row: -1, col: 0 }, "rowAbove")).toMatchObject({ table: { rows: [["", ""], ["1", "2"], ["3"]] }, row: 0 });
    expect(changeTable(t, { row: 0, col: 0 }, "columnAfter").table).toMatchObject({ header: ["A", "", "B"], rows: [["1", "", "2"], ["3", "", ""]] });
    const one = changeTable(t, { row: 0, col: 1 }, "deleteColumn");
    expect(one).toMatchObject({ table: { header: ["A"] }, col: 0 });
    expect(changeTable(one.table, { row: 0, col: 0 }, "deleteColumn").table).toBe(one.table);
    expect(changeTable(t, { row: -1, col: 0 }, "deleteRow").table).toBe(t); // the header stays
  });
  it("moves through the cells in reading order", () => {
    expect(nextCell(t, { row: -1, col: 1 }, 1)).toEqual({ row: 0, col: 0 });
    expect(nextCell(t, { row: -1, col: 0 }, -1)).toBeNull();
    expect(nextCell(t, { row: 1, col: 1 }, 1)).toBeNull();
  });
});

it("knows the same field again after its text changed", () => {
  expect(sameField({ kind: "blocks", ids: ["a"], cuts: [] }, { kind: "blocks", ids: ["a"], cuts: [{ id: "a", from: 0, to: 1, as: "a" }] })).toBe(true);
  expect(sameField({ kind: "title" }, null)).toBe(false);
});
