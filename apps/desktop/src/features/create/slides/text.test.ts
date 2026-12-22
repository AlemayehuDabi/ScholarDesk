import { Editor } from "@tiptap/core";
import { describe, expect, it } from "vitest";
import type { Block } from "@/lib/document";
import { blockExtensions, fromLine, lineExtensions, toBlocks, toContent, toLine } from "./text";

const all: Block[] = [
  { id: "p", type: "paragraph", text: "Plants make **sugar** from ***pure light*** [@cite:r1]." },
  { id: "h", type: "heading", level: 2, text: "Stages" },
  { id: "b", type: "bullets", ordered: false, items: ["one", "", "*three*"] },
  { id: "n", type: "bullets", ordered: true, items: ["first"] },
  { id: "q", type: "quote", text: "Let there be light", source: "Genesis" },
  { id: "c", type: "callout", variant: "tip", text: "Look closely" },
  { id: "e", type: "equation", latex: "E = mc^2" },
  { id: "d", type: "diagram", caption: "Flow", mermaid: "graph TD;\n  A-->B;" },
];
const open = (blocks: Block[]) => new Editor({ extensions: blockExtensions("Text"), content: toContent(blocks, ["(Smith, 2020)"]) });

describe("a slide's text in the editor", () => {
  it("comes back exactly as it went in, with every kind of text a slide can hold", () => {
    expect(toBlocks(open(all).getJSON(), all)).toEqual(all);
  });
  it("prints the same tags as the drawing, and the citation as the drawing printed it", () => {
    const html = open(all).getHTML();
    expect(html).toContain('<h2 class="hd">Stages</h2>');
    expect(html).toContain("(Smith, 2020)");
    expect(html).toContain('data-after=" — Genesis"');
    expect(html).toContain('data-before="Tip: "');
    expect(html).toMatch(/<code dir="ltr">E = mc\^2<\/code>/);
  });
  it("gives a new line its own id once, and keeps the other ids", () => {
    const e = open([all[0]!]);
    e.chain().setTextSelection(7).splitBlock().run();
    const first = toBlocks(e.getJSON()).map((b) => b.id);
    e.commands.insertContent("x");
    const again = toBlocks(e.getJSON());
    expect(new Set(first).size).toBe(2);
    expect(first).toContain("p");
    expect(again.map((b) => b.id)).toEqual(first);
  });
  it("a paragraph turned into a list is still the same block", () => {
    const e = open([{ id: "p", type: "paragraph", text: "one" }]);
    e.chain().setTextSelection(2).toggleBulletList().run();
    expect(toBlocks(e.getJSON())).toEqual([{ id: "p", type: "bullets", ordered: false, items: ["one"] }]);
    e.commands.toggleBulletList();
    expect(toBlocks(e.getJSON())).toMatchObject([{ type: "paragraph", text: "one" }]);
  });
  it("Enter in a list makes an item, and Enter on an empty item leaves the list", () => {
    const e = open([{ id: "b", type: "bullets", ordered: false, items: ["one"] }]);
    e.commands.focus("end");
    e.commands.keyboardShortcut("Enter");
    expect(toBlocks(e.getJSON())).toMatchObject([{ items: ["one", ""] }]);
    e.commands.keyboardShortcut("Enter");
    expect(toBlocks(e.getJSON()).map((b) => b.type)).toEqual(["bullets", "paragraph"]);
  });
});

describe("one line", () => {
  it("keeps typed signs as they are where bold is not possible", () => {
    const e = new Editor({ extensions: lineExtensions("Title", false), content: toLine("2 ** 3 is *not* bold", false) });
    expect(fromLine(e.getJSON(), false)).toBe("2 ** 3 is *not* bold");
    expect(e.getHTML()).toBe("<p>2 ** 3 is *not* bold</p>");
  });
  it("keeps bold and citations where they are possible", () => {
    const e = new Editor({ extensions: lineExtensions("Text", true), content: toLine("A **big** one [@cite:r1]", true, ["[1]"]) });
    expect(fromLine(e.getJSON(), true)).toBe("A **big** one [@cite:r1]");
    expect(e.getHTML()).toContain("<strong>big</strong>");
  });
});
