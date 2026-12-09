import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useParams } from "react-router-dom";
import { Badge, Button, Card } from "@/components/ui";
import { api, unwrap } from "@/lib/api";
import { cn } from "@/lib/cn";
import { mmss, pct } from "./format";
import { sourceLink, type AttemptResult, type QuizForTaking, type QuestionResult } from "./hooks";

type Answers = Record<string, string | number | boolean>;

/** Take a quiz or timed exam. The timer is wall-clock based, so a sleeping laptop cannot pause an exam. */
export function QuizRunner() {
  const { t } = useTranslation("study");
  const { quizId = "" } = useParams();
  const qc = useQueryClient();
  const quiz = useQuery({
    queryKey: ["study", "quiz", quizId],
    queryFn: async () => unwrap(await (await api()).GET("/api/v1/quizzes/{quiz_id}", { params: { path: { quiz_id: quizId } } })) as unknown as QuizForTaking,
  });
  const [answers, setAnswers] = useState<Answers>({});
  const [result, setResult] = useState<AttemptResult | null>(null);
  const [left, setLeft] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const started = useRef<Date>(new Date());
  const submittedRef = useRef(false);

  const submit = useCallback(async (auto = false) => {
    if (submittedRef.current || !quiz.data) return;
    const unanswered = quiz.data.questions.filter((q) => answers[q.id] === undefined || answers[q.id] === "").length;
    if (!auto && unanswered > 0 && !window.confirm(t("quiz.confirmSubmit"))) return;
    submittedRef.current = true;
    setSubmitting(true);
    const r = unwrap(await (await api()).POST("/api/v1/attempts", { body: { quiz_id: quizId, answers, started_at: started.current.toISOString(), finished_at: new Date().toISOString() } })) as unknown as AttemptResult;
    setResult(r);
    setSubmitting(false);
    void qc.invalidateQueries({ queryKey: ["study"] });
  }, [answers, quiz.data, quizId, qc, t]);

  useEffect(() => {
    const limit = quiz.data?.time_limit_s;
    if (!limit || result) return;
    started.current = new Date();
    const tick = () => {
      const remaining = limit - (Date.now() - started.current.getTime()) / 1000;
      setLeft(Math.max(0, remaining));
      if (remaining <= 0) void submit(true);
    };
    tick();
    const id = setInterval(tick, 500);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quiz.data?.time_limit_s, result]);

  const retry = () => { setResult(null); setAnswers({}); submittedRef.current = false; started.current = new Date(); };

  if (!quiz.data) return <p role="status">…</p>;
  if (result) return <Results result={result} onRetry={retry} timeUp={left === 0} />;
  const answered = quiz.data.questions.filter((q) => answers[q.id] !== undefined && answers[q.id] !== "").length;
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="sticky top-0 z-10 flex items-center justify-between rounded-lg border border-border bg-surface px-4 py-2">
        <div><div className="font-medium">{quiz.data.title}</div><div className="text-xs text-muted">{t("quiz.answered", { n: answered, total: quiz.data.questions.length })}</div></div>
        {left !== null && (
          <div role="timer" aria-label={t("quiz.timeLeft")} className={cn("text-xl font-semibold tabular-nums", left < 60 && "text-danger")}>{mmss(left)}</div>
        )}
      </div>
      <ol className="space-y-4">
        {quiz.data.questions.map((q, i) => (
          <li key={q.id}>
            <Card className="space-y-3">
              <div className="flex items-start gap-2"><span className="text-sm font-medium text-muted">{i + 1}.</span><p className="flex-1">{q.question}</p>{q.topic && <Badge>{q.topic}</Badge>}</div>
              {q.type === "mcq" && (
                <div role="radiogroup" aria-label={q.question} className="space-y-1.5">
                  {q.options?.map((o, k) => (
                    <label key={k} className={cn("flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm", answers[q.id] === k ? "border-accent bg-accent/10" : "border-border hover:bg-surface-2")}>
                      <input type="radio" name={q.id} checked={answers[q.id] === k} onChange={() => setAnswers({ ...answers, [q.id]: k })} />{o}
                    </label>
                  ))}
                </div>
              )}
              {q.type === "true_false" && (
                <div role="radiogroup" aria-label={q.question} className="flex gap-2">
                  {[true, false].map((v) => (
                    <label key={String(v)} className={cn("flex flex-1 cursor-pointer items-center justify-center gap-2 rounded-md border px-3 py-2 text-sm", answers[q.id] === v ? "border-accent bg-accent/10" : "border-border hover:bg-surface-2")}>
                      <input type="radio" name={q.id} checked={answers[q.id] === v} onChange={() => setAnswers({ ...answers, [q.id]: v })} />{v ? t("quiz.trueOpt") : t("quiz.falseOpt")}
                    </label>
                  ))}
                </div>
              )}
              {q.type !== "mcq" && q.type !== "true_false" && (
                <textarea aria-label={q.question} placeholder={t("quiz.typeAnswer")} rows={2} value={String(answers[q.id] ?? "")} onChange={(e) => setAnswers({ ...answers, [q.id]: e.target.value })} className="w-full rounded-md border border-border bg-bg p-2 text-sm" />
              )}
            </Card>
          </li>
        ))}
      </ol>
      <Button className="w-full py-3" onClick={() => void submit(false)} disabled={submitting}>{t("quiz.submit")}</Button>
    </div>
  );
}

export function AttemptView() {
  const { attemptId = "" } = useParams();
  const attempt = useQuery({
    queryKey: ["study", "attempt", attemptId],
    queryFn: async () => unwrap(await (await api()).GET("/api/v1/attempts/{attempt_id}", { params: { path: { attempt_id: attemptId } } })) as unknown as AttemptResult,
  });
  if (!attempt.data) return <p role="status">…</p>;
  return <Results result={attempt.data} />;
}

function Results({ result, onRetry, timeUp }: { result: AttemptResult; onRetry?: () => void; timeUp?: boolean }) {
  const { t } = useTranslation("study");
  const topics = Object.entries(result.topic_scores);
  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <Card className="text-center">
        <h2 className="text-sm text-muted">{t("quiz.resultsTitle")}</h2>
        <div className="my-1 text-5xl font-semibold text-accent" aria-label={`${pct(result.score)}%`}>{t("overview.scoreOf", { pct: pct(result.score) })}</div>
        <p>{t("quiz.scoreLine", { correct: result.correct, total: result.total })}</p>
        {timeUp && <p role="status" className="mt-2 text-sm text-danger">{t("quiz.timeUp")}</p>}
        {result.overtime && <p role="status" className="mt-2 text-sm text-danger">{t("quiz.overtime")}</p>}
      </Card>
      {topics.length > 0 && (
        <section aria-label={t("quiz.byTopic")}>
          <h3 className="mb-2 font-medium">{t("quiz.byTopic")}</h3>
          <ul className="space-y-2">
            {topics.map(([topic, v]) => (
              <li key={topic} className="flex items-center gap-3 text-sm">
                <span className="w-40 truncate">{topic}</span>
                <div className="h-2 flex-1 overflow-hidden rounded-full bg-surface-2" role="progressbar" aria-label={topic} aria-valuenow={pct(v.score)} aria-valuemin={0} aria-valuemax={100}><div className={cn("h-full", v.score < 0.7 ? "bg-danger" : "bg-ok")} style={{ width: `${pct(v.score)}%` }} /></div>
                <span className="w-10 text-end text-muted">{t("overview.scoreOf", { pct: pct(v.score) })}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section aria-label={t("quiz.review")}>
        <h3 className="mb-2 font-medium">{t("quiz.review")}</h3>
        <ol className="space-y-3">{result.results.map((r, i) => <ResultRow key={r.id} r={r} n={i + 1} />)}</ol>
      </section>
      <div className="flex gap-2">
        {onRetry && <Button onClick={onRetry}>{t("quiz.retry")}</Button>}
        <Link to="/study/quizzes"><Button variant="secondary">{t("quiz.backToList")}</Button></Link>
      </div>
    </div>
  );
}

function ResultRow({ r, n }: { r: QuestionResult; n: number }) {
  const { t } = useTranslation("study");
  const yours = r.your_answer === undefined || r.your_answer === null || r.your_answer === ""
    ? t("quiz.noAnswer")
    : r.type === "mcq" ? (r.options?.[Number(r.your_answer)] ?? "") : r.type === "true_false" ? (r.your_answer ? t("quiz.trueOpt") : t("quiz.falseOpt")) : String(r.your_answer);
  const partial = r.score > 0 && r.score < 1;
  return (
    <li>
      <Card className={cn("space-y-2 p-4", r.correct ? "border-ok/50" : partial ? "border-accent/50" : "border-danger/50")}>
        <div className="flex items-start gap-2">
          {r.correct ? <Check className="mt-0.5 size-4 text-ok" aria-label="✓" /> : <X className="mt-0.5 size-4 text-danger" aria-label="✗" />}
          <p className="flex-1 text-sm font-medium">{n}. {r.question}</p>
          {partial && <Badge>{t("quiz.partial")}</Badge>}
        </div>
        <p className="text-sm"><span className="text-muted">{t("quiz.yourAnswer")}: </span>{yours}</p>
        {!r.correct && <p className="text-sm"><span className="text-muted">{t("quiz.correctAnswer")}: </span>{r.correct_answer}</p>}
        {r.feedback && <p className="text-sm italic">{r.feedback}</p>}
        {r.explanation && <p className="text-sm text-muted"><span className="font-medium">{t("quiz.explanation")}: </span>{r.explanation}</p>}
        {r.source && <Link to={sourceLink(r.source)} className="text-xs text-accent underline">{r.source.title}{r.source.label ? ` · ${r.source.label}` : ""}</Link>}
      </Card>
    </li>
  );
}
