import { BookOpen, Check, Minus, X } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { Empty, Failed, Loading, Page } from "@/components/page";
import { Button, SectionHead } from "@/components/ui";
import { cn } from "@/lib/cn";
import { when } from "@/lib/when";
import { pct } from "./format";
import { sourceLink, useQuizzes, type QuestionResult } from "./hooks";
import { byTopic, markOf, useAttempt, type Mark, type StoredAttempt, type TopicResult } from "./quiz";
import { QuizBar } from "./QuizRunner";

/** How the page was reached: right after finishing it says what the stored result does not know. */
interface Arrival { fresh?: boolean; timeUp?: boolean; overtime?: boolean }

/** The result of one attempt: right after it, and any time later. It has an address, so the way back from a source leads here. */
export function AttemptView() {
  const { t } = useTranslation("study");
  const { attemptId = "" } = useParams();
  const navigate = useNavigate(), attempt = useAttempt(attemptId), quizzes = useQuizzes();
  const quiz = quizzes.data?.find((q) => q.id === attempt.data?.quiz_id);
  return (
    <Page width="form" className="min-[1001px]:max-w-[744px]" bar={
      <QuizBar title={quiz?.title ?? t("quiz.resultsTitle")}>
        {attempt.data && <Button onClick={() => navigate(`/study/quiz/${attempt.data!.quiz_id}`)}>{t("quiz.retry")}</Button>}
      </QuizBar>
    }>
      {attempt.data ? <Result key={attemptId} result={attempt.data} />
        : attempt.isError ? <Failed onRetry={() => void attempt.refetch()} />
        : attempt.data === null ? <Empty title={t("quiz.resultGone")} body={t("quiz.goneBody")} action={<Button variant="secondary" onClick={() => navigate("/study/quizzes")}>{t("quiz.backToList")}</Button>} />
        : <Loading label={t("quiz.loading")} />}
    </Page>
  );
}

function Result({ result }: { result: StoredAttempt }) {
  const { t, i18n } = useTranslation("study");
  const { fresh, timeUp, overtime } = (useLocation().state ?? {}) as Arrival;
  const score = useRef<HTMLHeadingElement>(null), topics = byTopic(result);
  useEffect(() => { if (fresh) score.current?.focus({ preventScroll: true }); }, [fresh]); // the button that finished is gone
  const rows = result.results.map((r, i) => ({ r, n: i + 1 })), partly = rows.filter(({ r }) => markOf(r) === "partly").length;
  const again = rows.filter(({ r }) => !r.correct), right = rows.filter(({ r }) => r.correct);
  return (
    <div className="space-y-11 pt-3">
      <div className="flex items-center gap-6">
        <h2 ref={score} tabIndex={-1} aria-describedby="score-line" className="sd-bare title-serif text-[4rem] leading-none tabular-nums">
          <span className="sr-only">{t("quiz.resultsTitle")} </span>{t("overview.scoreOf", { pct: pct(result.score) })}
        </h2>
        <div className="min-w-0 text-[0.875rem] leading-[1.3125rem] text-muted">
          <div id="score-line" className="text-[0.9375rem] font-medium text-text">{t("quiz.scoreLine", { correct: result.correct, total: result.total })}</div>
          {partly > 0 && <div>{t("quiz.partly", { count: partly })}</div>}
          {result.finished_at && <div>{t("quiz.finished", { when: when(result.finished_at, i18n.language) })}</div>}
          {timeUp && <div className="text-text">{t("quiz.timeUp")}</div>}
          {(overtime || result.overtime) && <div className="text-text">{t("quiz.overtime")}</div>}
        </div>
      </div>
      {topics.length > 1 && (
        <section aria-label={t("quiz.byTopic")}>
          <SectionHead title={t("quiz.byTopic")} />
          <ul className="space-y-2.5">{topics.map((x) => <Topic key={x.topic} {...x} />)}</ul>
        </section>
      )}
      {again.length > 0 && <Answers title={t("quiz.again")} rows={again} />}
      {right.length > 0 && <Answers title={t("quiz.right")} rows={right} />}
    </div>
  );
}

const FILL: Record<Mark, string> = { right: "bg-ok", partly: "bg-brass", wrong: "bg-fill-strong", open: "bg-fill-strong" };
/** One topic: a piece for each of its questions, filled when it was right. */
function Topic({ topic, score, marks }: TopicResult) {
  const { t } = useTranslation("study");
  return (
    <li className="grid grid-cols-[minmax(0,3fr)_minmax(0,2fr)_3rem] items-center gap-4 text-[0.875rem] leading-5">
      <span dir="auto" title={topic} className="w-fit max-w-full truncate">{topic}</span>
      <span role="meter" aria-label={topic} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct(score)} className="flex gap-0.5 overflow-hidden rounded-full">{marks.map((m, i) => <i key={i} className={cn("h-1.5 flex-1", FILL[m])} />)}</span>
      <span className="text-end tabular-nums text-muted">{t("overview.scoreOf", { pct: pct(score) })}</span>
    </li>
  );
}

function Answers({ title, rows }: { title: string; rows: { r: QuestionResult; n: number }[] }) {
  return (
    <section aria-label={title}>
      <SectionHead title={title} />
      <ol className="divide-y divide-border border-t border-border">{rows.map(({ r, n }) => <Answered key={r.id} r={r} n={n} />)}</ol>
    </section>
  );
}

/** One question with what was answered, what is right and why, and where that is written. */
function Answered({ r, n }: { r: QuestionResult; n: number }) {
  const { t } = useTranslation("study");
  const mark = markOf(r), tf = (v: boolean) => t(v ? "quiz.trueOpt" : "quiz.falseOpt");
  const yours = mark === "open" || r.your_answer == null ? null : r.type === "mcq" ? r.options?.[Number(r.your_answer)] ?? "" : r.type === "true_false" ? tf(!!r.your_answer) : String(r.your_answer);
  const correct = r.type === "true_false" ? tf(r.correct_answer === "True") : r.correct_answer; // the quiz keeps this one in English
  const place = r.source && [r.source.title, r.source.label].filter(Boolean).join(", ");
  return (
    <li className="grid grid-cols-[2.25rem_minmax(0,1fr)] py-5 [overflow-wrap:anywhere]">
      <span aria-hidden className="font-serif text-[1.0625rem] leading-[1.5] tabular-nums text-muted">{n}</span>
      <div className="min-w-0">
        <p dir="auto" className="w-fit font-serif text-[1.0625rem] leading-[1.5]">{r.question}</p>
        <dl className="mt-2.5 grid grid-cols-[8.5rem_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-[0.875rem] leading-[1.35rem]">
          <Fact name={t("quiz.yourAnswer")}>
            <span className="flex items-start gap-2">
              {mark === "wrong" ? <X role="img" aria-label={t("quiz.wrong")} className="mt-0.5 size-4 shrink-0 text-danger" />
                : mark === "partly" ? <Minus aria-hidden className="mt-0.5 size-4 shrink-0 text-brass-ink" /> // neither right nor wrong
                : yours !== null && <Check aria-hidden className="mt-0.5 size-4 shrink-0 text-ok" />}
              {yours === null ? <span className="text-muted">{t("quiz.noAnswer")}</span> : <span dir="auto" className="min-w-0">{yours}</span>}
            </span>
            {mark === "partly" && <span className="block font-medium text-brass-ink">{t("quiz.partial")}</span>}
            {r.feedback && <span dir="auto" className="block w-fit text-text-2">{r.feedback}</span>}
          </Fact>
          {correct !== yours && <Fact name={t("quiz.correctAnswer")}><span dir="auto" className="block w-fit font-medium">{correct}</span></Fact>}
          {r.explanation && <Fact name={t("quiz.explanation")}><span dir="auto" className="block w-fit text-text-2">{r.explanation}</span></Fact>}
        </dl>
        {r.source && (
          <Link to={sourceLink(r.source)} className="mt-3 flex w-fit max-w-full items-center gap-2 rounded-sm text-[0.8125rem] leading-5 text-muted hover:text-text">
            <BookOpen aria-hidden className="size-4 shrink-0 text-brass-ink" /><span dir="auto" className="truncate">{place}</span>
          </Link>
        )}
      </div>
    </li>
  );
}

const Fact = ({ name, children }: { name: string; children: ReactNode }) => <><dt className="text-muted">{name}</dt><dd className="min-w-0">{children}</dd></>;
