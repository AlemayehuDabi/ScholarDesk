import { useQueries, useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { api, unwrap } from "@/lib/api";
import type { Citation } from "@/lib/citations";
import { useCollections, useDocs } from "../library/hooks";
import type { RecentItem } from "../registry";

export interface Source { chunkId: string; docId: string; title: string; page: number | null; label: string }
export interface Deck { id: string; name: string; total: number; due: number }
export interface DueCard { id: string; deck_id: string; front: string; back: string; source: Source | null; next_days: Record<string, number> }
export interface Dashboard {
  cards_total: number; cards_due: number; reviews_today: number; streak_days: number;
  topics: { topic: string; score: number; questions: number }[];
  weak_topics: { topic: string; score: number; questions: number }[];
  recent_attempts: { id: string; score: number; finished_at: string; kind: string }[];
  week: { day: string; reviews: number }[];
}
export interface QuizSummary { id: string; kind: "quiz" | "exam"; title: string; questions: number; time_limit_s: number | null; attempts: number; best_score: number | null }
export interface QuizQuestion { id: string; type: string; question: string; options?: string[]; topic: string }
export interface QuizForTaking { id: string; kind: string; title: string; time_limit_s: number | null; questions: QuizQuestion[] }
export interface QuestionResult {
  id: string; type: string; question: string; options: string[] | null; your_answer: unknown; correct_answer: string; correct: boolean;
  score: number; feedback: string; explanation: string; source: Source | null; topic: string;
}
export interface AttemptResult {
  attempt_id: string; quiz_id: string; score: number; correct: number; total: number; overtime: boolean;
  topic_scores: Record<string, { score: number; n: number }>; results: QuestionResult[];
}

export const useDashboard = () =>
  useQuery({ queryKey: ["study", "dashboard"], queryFn: async () => unwrap(await (await api()).GET("/api/v1/study/dashboard")) as unknown as Dashboard });
export const useDecks = () =>
  useQuery({ queryKey: ["study", "decks"], queryFn: async () => unwrap(await (await api()).GET("/api/v1/decks", { params: { query: {} } })) as unknown as Deck[] });
export const useQuizzes = () =>
  useQuery({ queryKey: ["study", "quizzes"], queryFn: async () => unwrap(await (await api()).GET("/api/v1/quizzes", { params: { query: {} } })) as unknown as QuizSummary[] });
export interface AttemptLine { id: string; quiz_id: string; score: number; finished_at: string }
export const fetchAttempts = async (quiz_id?: string) => unwrap(await (await api()).GET("/api/v1/attempts", { params: { query: { quiz_id } } })) as unknown as AttemptLine[];
/** The latest attempts, newest first: which quiz each belongs to, and when (the dashboard has only the scores). */
export const useAttempts = () => useQuery({ queryKey: ["study", "attempts"], queryFn: () => fetchAttempts() });
export const useQuestionTypes = () =>
  useQuery({ queryKey: ["study", "qtypes"], queryFn: async () => unwrap(await (await api()).GET("/api/v1/study/question-types")) as unknown as { key: string; label: string }[] });

/** What these quizzes ask. The same cache entries as the page that takes a quiz. */
export const useQuizContents = (ids: string[]) =>
  useQueries({ queries: ids.map((id) => ({ queryKey: ["study", "quiz", id], queryFn: async () => unwrap(await (await api()).GET("/api/v1/quizzes/{quiz_id}", { params: { path: { quiz_id: id } } })) as unknown as QuizForTaking })) }).flatMap((q) => q.data ?? []);
/** When the next card of these decks will be due, once all of them have answered. */
export function useNextDue(deckIds: string[]): string | null {
  const decks = useQueries({ queries: deckIds.map((id) => ({ queryKey: ["study", "deck", id], queryFn: async () => unwrap(await (await api()).GET("/api/v1/decks/{deck_id}", { params: { path: { deck_id: id } } })) as unknown as { cards: { due_at: string }[] } })) });
  return decks.some((d) => !d.data) ? null : decks.flatMap((d) => d.data!.cards.map((c) => c.due_at)).filter((x) => Date.parse(x) > Date.now()).sort()[0] ?? null;
}

export function sourceLink(s: Source | Citation): string {
  const q = new URLSearchParams();
  if (s.page != null) q.set("page", String(s.page));
  q.set("hl", s.chunkId);
  return `/reader/${s.docId}?${q.toString()}`;
}

export type ScopeBody = { doc_ids?: string[] | null; collection_id?: string | null };

/** The study-material picker's options and how to turn a choice into a request body. */
export function useScopeOptions() {
  const docs = useDocs(null);
  const collections = useCollections();
  const ready = (docs.data ?? []).filter((d) => d.status === "ready");
  const toBody = (key: string): ScopeBody =>
    key.startsWith("doc:") ? { doc_ids: [key.slice(4)] } : key.startsWith("col:") ? { collection_id: key.slice(4) } : {};
  /** What the choice is called; nothing for the whole library. */
  const nameOf = (key: string) => (key.startsWith("doc:") ? ready.find((d) => d.id === key.slice(4))?.title : collections.data?.find((c) => c.id === key.slice(4))?.name) ?? null;
  return { docs: ready, collections: collections.data ?? [], toBody, nameOf, hasDocs: ready.length > 0, loaded: docs.isSuccess, failed: docs.isError && !docs.data, retry: () => void docs.refetch() };
}

/** Quizzes and flashcard decks, for the sidebar: the latest quizzes first, then the decks. */
export function useRecentStudy(): RecentItem[] {
  const { t } = useTranslation("study");
  const quizzes = useQuizzes();
  const decks = useDecks();
  // a quiz and a deck often carry the same name: each says what it is
  return [
    ...(quizzes.data ?? []).slice(0, 3).map((q) => ({ id: `q-${q.id}`, title: q.title, to: `/study/quiz/${q.id}`, thumb: "quiz" as const, hint: t(q.kind === "exam" ? "quiz.exam" : "quiz.quiz") })),
    ...(decks.data ?? []).slice(0, 3).map((d) => ({ id: `d-${d.id}`, title: d.name, to: `/study/review/${d.id}`, thumb: "deck" as const, hint: t("tabs.flashcards") })),
  ].slice(0, 5);
}
