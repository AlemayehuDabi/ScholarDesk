import { describe, expect, it } from "vitest";
import { applySectionUpdate, diffBlocks, diffDocument, wordCount, type Block, type Document } from "@/lib/document";
import { blockToNode, contentToSections, docToContent, emptyBlock, inlineToRich, nodesToBlocks, richToInline } from "./convert";

const doc = (sections: Document["sections"]): Document => ({
  id: "d", kind: "report", title: "T", language: "en", themeId: "academic", settings: {}, sections, bibliography: [], version: 1, updatedAt: "",
});
const sec = (id: string, blocks: Block[], over: Partial<Document["sections"][0]> = {}): Document["sections"][0] => ({ id, title: id, level: 1, blocks, status: "done", intent: "", ...over });

describe("inline RichText", () => {
  it("round-trips bold, italic, code and citations", () => {
    const text = "Plants use **RuBisCO** and *light* with `ATP` [@cite:ref-ab12] daily.";
    const inline = richToInline(text);
    expect(inline.map((n) => n.type)).toEqual(["text", "text", "text", "text", "text", "text", "text", "cite", "text"]);
    expect(inline[1]).toMatchObject({ text: "RuBisCO", marks: [{ type: "bold" }] });
    expect(inline[7]).toEqual({ type: "cite", attrs: { refId: "ref-ab12" } });
    expect(inlineToRich(inline)).toBe(text);
  });
  it("leaves plain text and stray asterisks alone", () => {
    expect(inlineToRich(richToInline("2 * 3 = 6 and a * b"))).toBe("2 * 3 = 6 and a * b");
    expect(richToInline("")).toEqual([]);
  });
  it("handles bold+italic combined marks", () => {
    expect(inlineToRich([{ type: "text", text: "x", marks: [{ type: "bold" }, { type: "italic" }] }])).toBe("***x***");
    expect(richToInline("a ***x y*** b")).toEqual([{ type: "text", text: "a " }, { type: "text", text: "x y", marks: [{ type: "bold" }, { type: "italic" }] }, { type: "text", text: " b" }]);
  });
  it("keeps spaces outside the signs, so the words between them are still read as bold", () => {
    expect(inlineToRich([{ type: "text", text: "two ", marks: [{ type: "bold" }] }, { type: "text", text: "words" }])).toBe("**two** words");
    expect(inlineToRich([{ type: "text", text: " ", marks: [{ type: "italic" }] }])).toBe(" ");
  });
});

const ALL: Block[] = [
  { id: "p", type: "paragraph", text: "Hello **world** [@cite:r1]" },
  { id: "h", type: "heading", level: 3, text: "Sub heading" },
  { id: "b", type: "bullets", ordered: false, items: ["one", "two *x*"] },
  { id: "o", type: "bullets", ordered: true, items: ["first", "second"] },
  { id: "q", type: "quote", text: "To be.", source: "Hamlet" },
  { id: "c", type: "callout", variant: "tip", text: "Remember this" },
  { id: "t", type: "table", caption: "Data", header: ["A", "B"], rows: [["1", "2"]] },
  { id: "ch", type: "chart", caption: null, chart: { type: "line", categories: ["x"], series: [{ name: "s", values: [1] }] } },
  { id: "d", type: "diagram", caption: "Flow", mermaid: "graph TD; A-->B;" },
  { id: "i", type: "image", assetId: "a1", caption: null, alt: "A cell" },
  { id: "e", type: "equation", latex: "E=mc^2" },
  { id: "pb", type: "page_break" },
];

describe("blocks <-> editor nodes", () => {
  it("round-trips every block type without loss, keeping ids", () => {
    const back = nodesToBlocks(ALL.map(blockToNode));
    expect(back).toEqual(ALL);
  });
  it("gives repeated block ids fresh identities (splitting a paragraph copies its attrs)", () => {
    const n = blockToNode(ALL[0]!);
    const out = nodesToBlocks([n, { ...n }, { type: "paragraph", content: [{ type: "text", text: "new" }] }]);
    expect(out).toHaveLength(3);
    expect(new Set(out.map((b) => b.id)).size).toBe(3);
    expect(out[0]!.id).toBe("p");
  });
  it("drops empty list items and unknown nodes", () => {
    const out = nodesToBlocks([{ type: "bulletList", attrs: { blockId: "x" }, content: [{ type: "listItem", content: [{ type: "paragraph" }] }, { type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "kept" }] }] }] }, { type: "mystery" }]);
    expect(out).toEqual([{ id: "x", type: "bullets", ordered: false, items: ["kept"] }]);
  });
  it("emptyBlock creates a valid block of every type", () => {
    for (const b of ALL) expect(emptyBlock(b.type).type).toBe(b.type);
    expect(new Set(ALL.map((b) => emptyBlock(b.type).id)).size).toBe(ALL.length);
  });
});

describe("document <-> editor content", () => {
  const d = doc([sec("s1", [ALL[0]!], { title: "Intro", layout: null, intent: "why", notes: "n" }), sec("s2", [ALL[1]!, ALL[2]!], { title: "Body", level: 2 })]);
  it("round-trips sections with titles, levels and blocks, keeping fields the editor does not show", () => {
    const back = contentToSections(docToContent(d), d);
    expect(back.map((s) => [s.id, s.title, s.level, s.blocks.length])).toEqual([["s1", "Intro", 1, 1], ["s2", "Body", 2, 2]]);
    expect(back[0]).toMatchObject({ intent: "why", notes: "n" });
  });
  it("a split section title gets a new section id instead of duplicating", () => {
    const c = docToContent(d);
    c.content!.splice(1, 0, { ...c.content![0]!, content: [{ type: "text", text: "Second half" }] });
    const ids = contentToSections(c, d).map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
  it("blocks before any title land in a section of their own", () => {
    const s = contentToSections({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "orphan" }] }] }, d);
    expect(s).toHaveLength(1);
    expect(s[0]!.blocks[0]).toMatchObject({ text: "orphan" });
  });
  it("an empty section keeps its outline status", () => {
    const o = doc([sec("s1", [], { status: "outline" })]);
    expect(contentToSections(docToContent(o), o)[0]!.status).toBe("outline");
  });
});

describe("diffBlocks", () => {
  const A: Block = { id: "a", type: "paragraph", text: "A" };
  const B: Block = { id: "b", type: "paragraph", text: "B" };
  const C: Block = { id: "c", type: "paragraph", text: "C" };
  it("emits nothing when nothing changed", () => expect(diffBlocks("s", [A, B], [A, B])).toEqual([]));
  it("replaces changed blocks only", () => {
    expect(diffBlocks("s", [A, B], [A, { ...B, text: "B2" }])).toEqual([{ op: "replace_block", sectionId: "s", blockId: "b", block: { ...B, text: "B2" } }]);
  });
  it("inserts after the right neighbour and deletes removed blocks", () => {
    const ops = diffBlocks("s", [A, B], [A, C, B]);
    expect(ops).toEqual([{ op: "insert_block", sectionId: "s", afterBlockId: "a", block: C }]);
    expect(diffBlocks("s", [A, B, C], [A, C])).toEqual([{ op: "delete_block", sectionId: "s", blockId: "b" }]);
    expect(diffBlocks("s", [], [A])).toEqual([{ op: "insert_block", sectionId: "s", afterBlockId: null, block: A }]);
  });
  it("combines delete, replace and insert in a valid order", () => {
    const ops = diffBlocks("s", [A, B, C], [A, { ...C, text: "C2" }, { id: "n", type: "paragraph", text: "N" }]);
    if (ops === "reorder") throw new Error("unexpected reorder");
    expect(ops.map((o) => o.op)).toEqual(["delete_block", "replace_block", "insert_block"]);
    expect(ops[2]).toMatchObject({ afterBlockId: "c" });
  });
  it("asks for a whole-section replacement when blocks were reordered", () => {
    expect(diffBlocks("s", [A, B], [B, A])).toBe("reorder");
  });
});

describe("diffDocument", () => {
  const s1 = sec("s1", [{ id: "a", type: "paragraph", text: "A" }]);
  const s2 = sec("s2", [{ id: "b", type: "paragraph", text: "B" }]);
  it("emits block ops for a body edit and replace_section for a title change", () => {
    const edited = doc([sec("s1", [{ id: "a", type: "paragraph", text: "A!" }]), s2]);
    expect(diffDocument(doc([s1, s2]), edited).map((o) => o.op)).toEqual(["replace_block"]);
    const retitled = doc([{ ...s1, title: "New title" }, s2]);
    expect(diffDocument(doc([s1, s2]), retitled).map((o) => o.op)).toEqual(["replace_section"]);
  });
  it("handles added and deleted sections and the document title", () => {
    const s3 = sec("s3", []);
    const next = { ...doc([s1, s3]), title: "New" };
    expect(diffDocument(doc([s1, s2]), next).map((o) => o.op)).toEqual(["delete_section", "insert_section", "set_meta"]);
    expect(diffDocument(doc([s1]), doc([s1, s3]))[0]).toMatchObject({ op: "insert_section", afterSectionId: "s1" });
  });
  it("emits move_section ops that really produce the new order", () => {
    const a = sec("a", []), b = sec("b", []), c = sec("c", []), d = sec("d", []);
    for (const [from, to] of [[[a, b, c, d], [c, a, b, d]], [[a, b, c, d], [d, c, b, a]], [[a, b, c], [b, c, a]], [[a, b], [a, b]]] as const) {
      const ops = diffDocument(doc([...from]), doc([...to]));
      const order = from.map((s) => s.id);
      for (const o of ops) if (o.op === "move_section") { order.splice(order.indexOf(o.sectionId), 1); order.splice(o.toIndex, 0, o.sectionId); }
      expect(order).toEqual(to.map((s) => s.id));
    }
    expect(diffDocument(doc([a, b]), doc([a, b]))).toEqual([]);
  });
  it("orders correctly when sections are inserted, deleted and moved together", () => {
    const a = sec("a", []), b = sec("b", []), c = sec("c", []), n = sec("n", []);
    const ops = diffDocument(doc([a, b, c]), doc([c, n, a]));
    const order = ["a", "b", "c"];
    for (const o of ops) {
      if (o.op === "delete_section") order.splice(order.indexOf(o.sectionId), 1);
      else if (o.op === "insert_section") order.splice(o.afterSectionId === null ? 0 : order.indexOf(o.afterSectionId) + 1, 0, String(o.section.id));
      else if (o.op === "move_section") { order.splice(order.indexOf(o.sectionId), 1); order.splice(o.toIndex, 0, o.sectionId); }
    }
    expect(order).toEqual(["c", "n", "a"]);
  });
  it("counts words ignoring citation markers", () => {
    expect(wordCount(doc([sec("s", [{ id: "a", type: "paragraph", text: "one two [@cite:r1] three" }, { id: "b", type: "bullets", ordered: false, items: ["four five"] }])]))).toBe(5);
  });
  it("applies a streamed section update", () => {
    const out = applySectionUpdate(doc([s1, s2]), { ...s2, title: "Streamed" }, 7);
    expect(out.sections[1]!.title).toBe("Streamed");
    expect(out.version).toBe(7);
  });
});
