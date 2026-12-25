import { useQueries, useQuery } from "@tanstack/react-query";
import { api, unwrap } from "@/lib/api";
import { useDocs } from "../library/hooks";
import { mmss } from "./format";
import { fetchAttempts, useAttempts, useScopeOptions, type AttemptLine, type AttemptResult, type QuestionResult, type QuizForTaking, type QuizSummary } from "./hooks";

export type Answer = string | number | boolean;
export type Answers = Record<string, Answer>;

/** A few spaces are not an answer. */
export const isAnswered = (a: Answer | undefined): boolean => a !== undefined && String(a).trim() !== "";

/** The time that is left, with the hours of a long exam: 0:09, 12:34, 1:05:00. */
export const clock = (seconds: number): string => (seconds < 3600 ? mmss(seconds) : `${Math.floor(seconds / 3600)}:${mmss(seconds % 3600).padStart(5, "0")}`);

/** The minutes to say aloud as the end of an exam comes near, or nothing. A short exam starts below some of them: those are not said. */
export const warning = (left: number, limit: number): number | null => [1, 5, 10].find((m) => left <= m * 60 && m * 60 < limit) ?? null;

/** How one question went. A question left open is not the same as a wrong answer. */
export type Mark = "right" | "partly" | "wrong" | "open";
export const markOf = (r: QuestionResult): Mark => (r.correct ? "right" : r.score > 0 ? "partly" : isAnswered((r.your_answer ?? undefined) as Answer | undefined) ? "wrong" : "open");

export interface TopicResult { topic: string; score: number; marks: Mark[] }
/** The topics with the one that needs work first, each with the marks of its questions, best first. */
export function byTopic(result: AttemptResult): TopicResult[] {
  const order: Mark[] = ["right", "partly", "wrong", "open"];
  return Object.entries(result.topic_scores).filter(([topic]) => topic).map(([topic, v]) => ({
    topic, score: v.score, marks: result.results.filter((r) => r.topic === topic).map(markOf).sort((a, b) => order.indexOf(a) - order.indexOf(b)),
  })).sort((a, b) => a.score - b.score);
}

/** What can be asked about. `bare`: nothing yet, no document has been read; `busy`: one is being read now. */
export function useMaterial() {
  const scope = useScopeOptions(), docs = useDocs(null);
  return { ...scope, bare: scope.loaded && !scope.hasDocs, busy: !!docs.data?.some((d) => d.status !== "ready" && d.status !== "error") };
}

/** One quiz; null when it is not there any more. */
export const useQuiz = (id: string) =>
  useQuery({
    queryKey: ["study", "quiz", id],
    queryFn: async () => { const r = await (await api()).GET("/api/v1/quizzes/{quiz_id}", { params: { path: { quiz_id: id } } }); return r.response.status === 404 ? null : unwrap(r) as unknown as QuizForTaking; },
  });

export type StoredAttempt = AttemptResult & { finished_at?: string };
/** The result of one attempt; null when it is not there any more (it goes with its quiz). */
export const useAttempt = (id: string) =>
  useQuery({
    queryKey: ["study", "attempt", id],
    queryFn: async () => { const r = await (await api()).GET("/api/v1/attempts/{attempt_id}", { params: { path: { attempt_id: id } } }); return r.response.status === 404 ? null : unwrap(r) as unknown as StoredAttempt; },
  });

/** The last attempt at each quiz. One request brings the latest 50 of all quizzes; a quiz taken longer ago asks for its own. */
export function useLastAttempts(quizzes: QuizSummary[] | undefined): Map<string, AttemptLine> {
  const latest = useAttempts();
  const last = new Map<string, AttemptLine>();
  for (const a of latest.data ?? []) if (!last.has(a.quiz_id)) last.set(a.quiz_id, a);
  const older = latest.data ? (quizzes ?? []).filter((q) => q.attempts > 0 && !last.has(q.id)) : [];
  const more = useQueries({ queries: older.map((q) => ({ queryKey: ["study", "attempts", q.id], queryFn: () => fetchAttempts(q.id) })) });
  for (const m of more) if (m.data?.[0]) last.set(m.data[0].quiz_id, m.data[0]);
  return last;
}
