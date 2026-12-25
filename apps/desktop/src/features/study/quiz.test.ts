import { describe, expect, it } from "vitest";
import type { AttemptResult, QuestionResult } from "./hooks";
import { byTopic, clock, isAnswered, markOf, warning } from "./quiz";

const result = (over: Partial<QuestionResult>): QuestionResult =>
  ({ id: "x", type: "short_answer", question: "?", options: null, your_answer: null, correct_answer: "a", correct: false, score: 0, feedback: "", explanation: "", source: null, topic: "A", ...over });

describe("answers", () => {
  it("takes the first option and “false” as answers, and spaces as none", () => {
    expect([0, false, "x"].map(isAnswered)).toEqual([true, true, true]);
    expect([undefined, "", "  \n"].map(isAnswered)).toEqual([false, false, false]);
  });
  it("tells a wrong answer from one that was left open", () => {
    expect(markOf(result({ correct: true, score: 1, your_answer: "a" }))).toBe("right");
    expect(markOf(result({ score: 0.5, your_answer: "nearly" }))).toBe("partly");
    expect(markOf(result({ your_answer: false }))).toBe("wrong");
    expect(markOf(result({ your_answer: null }))).toBe("open");
    expect(markOf(result({ your_answer: "" }))).toBe("open");
  });
});

describe("byTopic", () => {
  it("puts the topic that needs work first, and its best answers first", () => {
    const results = [result({ topic: "A", your_answer: "no" }), result({ topic: "A", correct: true, score: 1, your_answer: "a" }), result({ topic: "B", score: 0.4, your_answer: "nearly" }), result({ topic: "" })];
    const attempt = { topic_scores: { A: { score: 0.5, n: 2 }, B: { score: 0.4, n: 1 }, "": { score: 0, n: 1 } }, results } as unknown as AttemptResult;
    expect(byTopic(attempt)).toEqual([{ topic: "B", score: 0.4, marks: ["partly"] }, { topic: "A", score: 0.5, marks: ["right", "wrong"] }]);
  });
});

describe("the time of an exam", () => {
  it("shows hours only when there are some", () => {
    expect([0, 9, 754, 3599, 3600, 3905, 18000].map(clock)).toEqual(["0:00", "0:09", "12:34", "59:59", "1:00:00", "1:05:05", "5:00:00"]);
  });
  it("says 10, 5 and 1 minutes, but nothing a short exam starts with", () => {
    expect([1200, 600, 420, 300, 61, 60, 1].map((left) => warning(left, 3600))).toEqual([null, 10, 10, 5, 5, 1, 1]);
    expect(warning(300, 300)).toBeNull();
    expect(warning(59, 60)).toBeNull();
  });
});
