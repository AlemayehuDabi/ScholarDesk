import { describe, expect, it } from "vitest";
import type { VersionInfo } from "../hooks";
import { compareDecks } from "./compare";
import { entries, say } from "./history";
import { withChanges } from "./slide";
import type { Document, Section } from "@/lib/document";

const t = (k: string, v?: Record<string, unknown>) => `${k}${v ? ` ${JSON.stringify(v)}` : ""}`;
const v = (version: number, minute: number, over: object = {}) => ({ version, author: "user", created_at: new Date(Date.UTC(2026, 11, 9, 10, minute)).toISOString(), kind: "edit", branch: "main", parent: version - 1, summary: {}, label: "", change: { what: "edited", at: [1], name: "" }, back_to: null, ...over }) as VersionInfo;
const read = (list: VersionInfo[]) => entries(list).map((e) => [e.versions.length, say(e, t, "en", list).text.split(" ")[0]]);

describe("the history in words", () => {
  it("joins small edits of the same slide made one after another, and nothing else", () => {
    expect(read([v(6, 40), v(5, 12), v(4, 10), v(3, 9, { change: { what: "edited", at: [2], name: "" } }), v(2, 8)])).toEqual([
      [1, "history.did.edited"], [2, "history.did.edited"], [1, "history.did.edited"], [1, "history.did.edited"],
    ]);
  });
  it("counts the slides of one writing job, and keeps each AI change on its own line", () => {
    const written = [3, 2, 1].map((n) => v(n + 1, n, { author: "ai:write", change: { what: "edited", at: [n], name: "" } }));
    const [e] = entries(written);
    expect([e!.versions.length, e!.at]).toEqual([3, [1, 2, 3]]);
    expect(read([v(3, 3, { author: "ai:refine" }), v(2, 2, { author: "ai:refine" })])).toEqual([[1, "history.did.rewritten"], [1, "history.did.rewritten"]]);
  });
  it("says which moment a restore went back to, leaves out other branches, and copes with versions that say nothing", () => {
    expect(say(entries([v(3, 3, { kind: "revert", back_to: 1 })])[0]!, t, "en", [v(3, 3), v(1, 1, { kind: "create" })]).text).toContain("history.did.back");
    expect(entries([v(2, 2, { branch: "idea" })])).toEqual([]);
    expect(read([v(2, 2, { change: undefined })])).toEqual([[1, "history.did.other"]]);
  });
});

const s = (id: string, title = id, over: Partial<Section> = {}): Section => ({ id, title, level: 1, layout: "title_bullets", blocks: [], notes: null, status: "done", intent: "", ...over });
const d = (...sections: Section[]) => ({ sections }) as Document;

describe("comparing two decks", () => {
  it("names each slide's change once, with removed slides where they used to be", () => {
    expect(compareDecks(d(s("a"), s("b"), s("c")), d(s("a", "New title"), s("c"), s("x"))).map((x) => `${x.id} ${x.what}`)).toEqual(["a changed", "b removed", "c same", "x added"]);
  });
  it("calls only the slide that moved moved, and sees changed notes and layouts", () => {
    expect(compareDecks(d(s("a"), s("b"), s("c"), s("e")), d(s("b"), s("c"), s("a"), s("e"))).map((x) => `${x.id} ${x.what}`)).toEqual(["b same", "c same", "a moved", "e same"]);
    expect(compareDecks(d(s("a"), s("b")), d(s("a", "a", { notes: "Hi" }), s("b", "b", { layout: "quote" }))).map((x) => x.what)).toEqual(["changed", "changed"]);
  });
});

it("puts a suggestion on its slide only, also when one block becomes several", () => {
  const p = (id: string, text: string) => ({ id, type: "paragraph" as const, text });
  const out = withChanges([s("a", "a", { blocks: [p("1", "x"), p("2", "y")] }), s("b", "b", { blocks: [p("1", "x")] })], { baseVersion: 1, instruction: "", skipped: [], selection: { sectionId: "a", blockIds: ["1"], snippet: null }, changes: [{ blockId: "1", before: p("1", "x"), after: [p("1", "one"), p("3", "two")], droppedCitations: [], drift: false, inline: [] }] } as never);
  expect(out.map((x) => x.blocks.map((b) => ("text" in b ? b.text : "")))).toEqual([["one", "two", "y"], ["x"]]);
});
