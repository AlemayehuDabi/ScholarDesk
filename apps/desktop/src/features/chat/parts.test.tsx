import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ageOf } from "./AllChats";
import { exchangesOf, stepOf } from "./Conversation";
import type { Cite, Message } from "./hooks";
import { Prose, toBlocks } from "./Prose";
import { toReads, toScope } from "./scope";
import { passageOf, placeOf, sideOf, sourcesOf } from "./sources";
import type { Turn } from "./turns";

const cite = (over: Partial<Cite> = {}): Cite => ({ n: 1, chunkId: "k1", docId: "d1", title: "Biology", label: "Leaves", page: 2, pageEnd: 2, slide: null, heading: "", boxes: [], quote: "", ...over });
const said = (role: string, content: string, citations?: Cite[]): Message => ({ id: `${role}-${content}`, role, content, citations });
const turn = (over: Partial<Turn> = {}): Turn => ({ text: "Why?", after: 0, since: 1, state: "writing", step: "", reply: "", citations: [], error: "", job: "j", ...over });

describe("exchangesOf", () => {
  it("puts each answer under its question, and shows a question that was sent again once", () => {
    const list = exchangesOf([said("user", "A"), said("user", "A"), said("assistant", "a"), said("user", "B")]);
    expect(list.map((x) => [x.question, x.text, x.state])).toEqual([["A", "a", "done"], ["B", "", "none"]]);
  });
  it("shows the answer being written under the question it belongs to, stored already or not", () => {
    const before = [said("user", "A"), said("assistant", "a")];
    for (const messages of [before, [...before, said("user", "Why?")]]) {
      const list = exchangesOf(messages, turn({ after: 2, reply: "Beca" }));
      expect(list.map((x) => [x.question, x.text, x.state])).toEqual([["A", "a", "done"], ["Why?", "Beca", "writing"]]);
    }
  });
  it("keeps what was written before Stop, and leaves out a message that never arrived", () => {
    expect(exchangesOf([said("user", "Why?"), said("assistant", "Because")], turn({ state: "stopped" }))).toMatchObject([{ question: "Why?", text: "Because", state: "stopped" }]);
    expect(exchangesOf([], turn({ state: "unsent" }))).toEqual([]);
  });
});

describe("sources", () => {
  it("names a document once, and a passage cited under two numbers once with both", () => {
    const list = sourcesOf([cite(), cite({ n: 2, chunkId: "k2", page: 5 }), cite({ n: 3 }), cite({ n: 4, docId: "d2", chunkId: "k9", title: "Atlas" })]);
    expect(list.map((s) => [s.title, s.places.map((p) => p.numbers)])).toEqual([["Biology", [[1, 3], [2]]], ["Atlas", [[4]]]]);
  });
  it("says where a passage is: slide, page, pages or heading", () => {
    const t = ((key: string, o: object) => `${key} ${Object.values(o).join("-")}`) as never;
    expect([cite({ slide: 4 }), cite(), cite({ pageEnd: 3 }), cite({ page: null })].map((c) => placeOf(c, t))).toEqual(["place.slide 4", "place.page 2", "place.pages 2-3", "Leaves"]);
  });
  it("shows a passage without its heading, and never ends it in half a word", () => {
    expect(passageOf({ heading: "2 Leaves > Stomata", quote: "Stomata\nPores in\nthe leaf." })).toBe("Pores in the leaf.");
    const long = `${"word ".repeat(47)}photosynth`.slice(0, 240);
    expect(passageOf({ heading: "", quote: long })).toBe(`${"word ".repeat(47).trim()}…`);
  });
  it("stands on the side its text starts from", () => {
    expect(["C4 plants", "1. تثبيت الكربون", "[1]"].map(sideOf)).toEqual(["ltr", "rtl", "ltr"]);
  });
});

it("says the engine's steps in the person's language", () => {
  expect(["Searching your documents", "Reading pages 4–9", "Reading the passages", "Something new"].map((s) => stepOf(s))).toEqual([["step.searching"], ["step.pages", { from: "4", to: "9" }], ["step.passages"], ["thinking"]]);
});

it("groups chats by days of the calendar, not by hours", () => {
  const now = new Date(2026, 11, 24, 0, 30), ago = (days: number, hour: number) => new Date(2026, 11, 24 - days, hour).toISOString();
  expect([ago(0, 0), ago(1, 23), ago(6, 1), ago(7, 23), undefined].map((d) => ageOf(d, now))).toEqual(["today", "week", "week", "earlier", "earlier"]);
});

it("keeps what a chat reads the same on the way to the engine and back", () => {
  for (const reads of [{ from: "all", packs: false }, { from: "all", packs: true }, { from: "packs", packs: false }, { from: "col:c1", packs: true }, { from: "doc:d1", packs: false }]) expect(toReads(toScope(reads))).toEqual(reads);
});

describe("Prose", () => {
  const show = (text: string, numbers = [1]) => render(<Prose text={text} numbers={new Set(numbers)} cite={(n) => <a href={`#${n}`}>{n}</a>} />).container;
  it("sets lists, headings, tables and code instead of printing their marks", () => {
    const box = show("## Two pathways\n\n1. **First** step [1]\n   - a detail\n2. Second\n\n| Plant | Path |\n| --- | --- |\n| Maize | C4 |\n\n```\nx = 1\n```");
    expect(screen.getByRole("heading", { name: "Two pathways" })).toBeInTheDocument();
    expect(box.querySelectorAll("ol > li")).toHaveLength(2);
    expect(box.querySelector("ol ul li")).toHaveTextContent("a detail");
    expect(box.querySelector("ol > li strong")).toHaveTextContent("First");
    expect(screen.getByRole("cell", { name: "C4" })).toBeInTheDocument();
    expect(box.querySelector("pre")).toHaveTextContent("x = 1");
    expect(box.textContent).not.toMatch(/[#*`|]/);
  });
  it("leaves alone what is not a mark, and a number that has no source", () => {
    expect(show("2*3*4 and file_name_1 [9]")).toHaveTextContent("2*3*4 and file_name_1 [9]");
  });
  it("sets a number right after the word it belongs to", () => {
    expect(show("Rubisco [1], then sugar.").textContent).toBe("Rubisco1, then sugar.");
  });
  it("goes on with a list after an empty line, and starts it at its own number", () => {
    expect(toBlocks("3. c\n\n4. d")).toEqual([{ kind: "list", start: 3, items: [{ text: "c", lists: [] }, { text: "d", lists: [] }] }]);
  });
});
