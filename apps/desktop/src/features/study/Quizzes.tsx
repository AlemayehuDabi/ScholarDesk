import { useQueryClient } from "@tanstack/react-query";
import { ListChecks, MoreHorizontal, Plus, Trash2 } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate } from "react-router-dom";
import { ToolMenu } from "@/components/Menu";
import { Empty, Failed, List, Loading, Page, Row, useConfirm, Working } from "@/components/page";
import { Notice } from "@/components/tools";
import { Button, SectionHead } from "@/components/ui";
import { api, unwrap } from "@/lib/api";
import { when } from "@/lib/when";
import { useKept, useKeptJob } from "@/lib/kept";
import { pct } from "./format";
import { useQuestionTypes, useQuizzes, type AttemptLine, type QuizSummary } from "./hooks";
import { FIRST, NewQuiz, type Choice } from "./NewQuiz";
import { useLastAttempts, useMaterial } from "./quiz";
import { StudyBar } from "./StudyBar";

/** Your quizzes and exams, newest first. A new one is asked for in a window and written while the app stays in use. */
export function Quizzes() {
  const { t } = useTranslation("study");
  const navigate = useNavigate(), location = useLocation(), qc = useQueryClient();
  const quizzes = useQuizzes(), last = useLastAttempts(quizzes.data), material = useMaterial(), types = useQuestionTypes();
  const { job, run, stop } = useKeptJob<{ quizId: string }, Choice>("quiz");
  const [choice, setChoice] = useKept("quiz:choice", FIRST);
  const working = job.status === "running";
  const [asking, setAsking] = useState(!!(location.state as { make?: boolean } | null)?.make && !working); // "Make a quiz" elsewhere opens the window at once
  const [stopped, setStopped] = useState(false);
  const [kept, setKept] = useState<QuizSummary | null>(null); // could not be deleted
  const [ask, question] = useConfirm();
  const list = useRef<HTMLDivElement>(null), news = useRef<HTMLDivElement>(null), gone = useRef<number | null>(null);

  useEffect(() => { if (location.state) navigate(".", { replace: true, state: null }); }, [location.state, navigate]); // coming back here does not open it again
  // Whoever is here when the questions are written goes on to them; whoever went elsewhere finds them in the list.
  const before = useRef(job.status);
  useEffect(() => {
    if (before.current === "running") {
      if (job.status === "done" && job.result && !job.stopping) navigate(`/study/quiz/${job.result.quizId}`, { state: { asked: job.about?.count } });
      if (job.status === "cancelled") setStopped(true);
    }
    before.current = job.status;
  }, [job, navigate]);
  // The keyboard goes on from the news: the button it was on is off while a quiz is written.
  useEffect(() => { if (working) news.current?.focus({ preventScroll: true }); }, [working]);
  // The row that had it was deleted: its neighbour takes over.
  useEffect(() => {
    if (gone.current === null) return;
    const rows = list.current?.querySelectorAll<HTMLElement>("li a") ?? [];
    (rows[Math.min(gone.current, rows.length - 1)] ?? list.current?.querySelector<HTMLElement>("button"))?.focus();
    gone.current = null;
  }, [quizzes.data]);

  const start = async (wanted: Choice) => {
    setAsking(false);
    setStopped(false);
    const { kind, count, minutes, types, topics } = wanted;
    const body = { ...material.toBody(wanted.material), project_id: null, topics: topics.length ? topics : null, types, title: null, count };
    const end = await run(async () => unwrap(kind === "exam"
      ? await (await api()).POST("/api/v1/study/exam", { body: { ...body, minutes } })
      : await (await api()).POST("/api/v1/study/quiz", { body })).jobId, wanted, () => qc.invalidateQueries({ queryKey: ["study"] }));
    if (end.status === "done") setChoice(FIRST); // the next one starts from the beginning
  };
  const erase = async (q: QuizSummary) => {
    setKept(null);
    try {
      unwrap(await (await api()).DELETE("/api/v1/quizzes/{quiz_id}", { params: { path: { quiz_id: q.id } } }));
      gone.current = quizzes.data?.findIndex((x) => x.id === q.id) ?? null;
      qc.setQueryData<QuizSummary[]>(["study", "quizzes"], (all) => all?.filter((x) => x.id !== q.id));
      void qc.invalidateQueries({ queryKey: ["study"] });
    } catch { setKept(q); }
  };
  const remove = async (q: QuizSummary) => {
    if (await ask({ title: t("quiz.deleteTitle", { title: q.title }), body: q.attempts ? t("quiz.deleteBody") : undefined, action: t("quiz.delete"), danger: true })) await erase(q);
  };

  // the step comes as an English sentence: it names one of the kinds of question
  const kind = types.data?.find((x) => job.message.toLowerCase().includes(x.label.toLowerCase()))?.key;
  const step = job.stopping ? t("quiz.stopping") : t(kind ? `quiz.writing.${kind}` : "quiz.generating", { defaultValue: t("quiz.generating") });
  const create = <Button disabled={working} onClick={() => setAsking(true)}><Plus aria-hidden />{t("quiz.new")}</Button>;
  const none = quizzes.data?.length === 0 && !working;
  return (
    <Page bar={<StudyBar>{!none && create}</StudyBar>}>
      <div ref={news} tabIndex={-1} className="sd-bare mb-8 space-y-3 empty:hidden">
        {working ? <Working label={step} value={job.progress} onStop={job.stopping ? undefined : () => { void stop(); news.current?.focus(); }} />
          : job.status === "error" ? <Failed onRetry={job.about ? () => void start(job.about!) : undefined}>{t("quiz.makeFailed")} {job.error}</Failed>
          : stopped ? <div className="overflow-hidden rounded-[10px]"><Notice>{t("quiz.stopped")}</Notice></div> : null}
        {kept && <Failed onRetry={() => void erase(kept)}>{t("quiz.deleteFailed", { title: kept.title })}</Failed>}
      </div>
      <div ref={list}>
        {quizzes.isError && !quizzes.data ? <Failed onRetry={() => void quizzes.refetch()} />
          : !quizzes.data ? <Loading label={t("quiz.loading")} className="mt-11" />
          : none ? material.bare
            ? <Empty title={t("quiz.emptyTitle")} body={t(material.busy ? "quiz.docsBusy" : "quiz.emptyNoDocs")} action={<Button variant={material.busy ? "secondary" : "primary"} onClick={() => navigate("/library")}>{t("quiz.openLibrary")}</Button>} />
            : <Empty title={t("quiz.emptyTitle")} body={t("quiz.emptyBody")} action={create} />
          : quizzes.data.length > 0 && (
            <section aria-label={t("quiz.yourQuizzes")}>
              <SectionHead title={t("quiz.yourQuizzes")} action={<Columns hidden className="me-13" best={t("quiz.col.best")} attempts={t("quiz.col.attempts")} last={t("quiz.col.last")} />} />
              <List label={t("quiz.yourQuizzes")}>
                {quizzes.data.map((q) => <Line key={q.id} quiz={q} last={last.get(q.id)} onDelete={() => void remove(q)} />)}
              </List>
            </section>
          )}
      </div>
      {asking && <NewQuiz choice={choice} onChange={setChoice} onMake={(c) => void start(c)} onClose={() => setAsking(false)} />}
      {question}
    </Page>
  );
}

/** Best score, attempts and the last time: under each other in every row, with their names once above them. */
const Columns = ({ best, attempts, last, hidden, className = "" }: { best: ReactNode; attempts: ReactNode; last: ReactNode; hidden?: boolean; className?: string }) => (
  <span aria-hidden={hidden} className={`grid grid-cols-[72px_84px_112px] items-baseline justify-items-end gap-x-2 ${className}`}><span>{best}</span><span>{attempts}</span><span>{last}</span></span>
);

function Line({ quiz: q, last, onDelete }: { quiz: QuizSummary; last?: AttemptLine; onDelete: () => void }) {
  const { t, i18n } = useTranslation("study");
  const navigate = useNavigate();
  const say = (name: string, value: ReactNode) => <><span className="sr-only">{name} </span>{value}</>;
  return (
    <Row title={q.title} to={`/study/quiz/${q.id}`} className="[&_a]:w-fit [&_a]:max-w-full"
      sub={<span className="flex gap-x-3"><span>{t(q.kind === "exam" ? "quiz.exam" : "quiz.quiz")}</span>{q.time_limit_s && <span>{t("quiz.timeLimit", { minutes: Math.round(q.time_limit_s / 60) })}</span>}<span>{t("quiz.questionsCount", { count: q.questions })}</span></span>}
      end={q.attempts === 0 ? t("quiz.untaken") : <Columns best={say(t("quiz.col.best"), <span className="text-[0.90625rem] font-medium text-text">{t("overview.scoreOf", { pct: pct(q.best_score) })}</span>)}
        attempts={say(t("quiz.col.attempts"), q.attempts)} last={last && say(t("quiz.col.last"), when(last.finished_at, i18n.language))} />}>
      <ToolMenu icon={MoreHorizontal} label={`${t("common:actions.more")}: ${q.title}`} align="end" items={[
        ...(last ? [{ key: "result", label: t("quiz.lastResult"), icon: ListChecks, onSelect: () => navigate(`/study/attempt/${last.id}`) }, null] : []),
        { key: "delete", label: t("quiz.delete"), icon: Trash2, danger: true, onSelect: onDelete },
      ]} />
    </Row>
  );
}
