import { describe, expect, it } from "vitest";
import { createSseParser, type SseEvent } from "./sse";

describe("createSseParser", () => {
  it("parses events split across chunks", () => {
    const got: SseEvent[] = [];
    const p = createSseParser((e) => got.push(e));
    p.feed('id: 1\nevent: progress\ndata: {"progress":0.5,');
    expect(got).toHaveLength(0);
    p.feed('"message":"half"}\n\nevent: token\ndata: {"text":"hi"}\n\n');
    expect(got.map((e) => e.event)).toEqual(["progress", "token"]);
    expect(got[0]).toMatchObject({ id: "1", data: { progress: 0.5, message: "half" } });
  });
  it("handles CRLF, non-JSON data and ignores empty blocks", () => {
    const got: SseEvent[] = [];
    const p = createSseParser((e) => got.push(e));
    p.feed("event: x\r\ndata: plain text\r\n\r\n\n\n");
    expect(got).toEqual([{ id: undefined, event: "x", data: "plain text" }]);
  });
});
