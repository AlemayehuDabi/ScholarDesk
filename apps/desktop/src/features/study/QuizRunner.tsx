import { useQueryClient } from "@tanstack/react-query";
import { Check, Timer } from "lucide-react";
import { memo, useCallback, useEffect, useRef, useState, type FocusEvent, type KeyboardEvent, type ReactNode, type UIEvent } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { Empty, Failed, Loading, Page, PageBar, useConfirm, type Question } from "@/components/page";
import { Notice } from "@/components/tools";
import { Button } from "@/components/ui";
import { useModel } from "@/features/models/ChooseModel";
import { api, unwrap } from "@/lib/api";
import { cn } from "@/lib/cn";
import { useSeconds } from "@/lib/seconds";
import type { AttemptResult, QuizForTaking, QuizQuestion } from "./hooks";
import { clock, isAnswered, useQuiz, warning, type Answer, type Answers, type StoredAttempt } from "./quiz";

const COLUMN = "mx-auto w-full max-w-[728px] px-6";
const ROW = 21; // numbers that fit beside each other in it

/** Its answer is typed, so a model (or without one, its key words) has to mark it. */
const written = (q: QuizQuestion) => q.type !== "mcq" && q.type !== "true_false";

/** Taking a quiz or an exam. */
export function QuizRunner() {
  const { t } = useTranslation("study");
  const { quizId = "" } = useParams();
  const navigate = useNavigate(), quiz = useQuiz(quizId);
  if (quiz.data) return <Paper key={quizId} quiz={quiz.data} />; // another quiz starts afresh
  return (
    <Page width="form" bar={<QuizBar title={t("quiz.quiz")} />}>
      {quiz.isError ? <Failed onRetry={() => void quiz.refetch()} />
        : quiz.data === null ? <Empty title={t("quiz.gone")} body={t("quiz.goneBody")} action={<Button variant="secondary" onClick={() => navigate("/study/quizzes")}>{t("quiz.backToList")}</Button>} />
        : <Loading label={t("quiz.loading")} />}
    </Page>
  );
}

/** The bar of one quiz, while it is taken and when it was marked. */
export function QuizBar({ title, children }: { title: string; children?: ReactNode }) {
  const { t } = useTranslation("study");
  return <PageBar title={title} back={{ to: "/study/quizzes", label: t("quiz.backToList") }}>{children}</PageBar>;
}

/** One column of questions, and above it their numbers to move by. The answers live here until they are handed in; the
 *  time of an exam runs from the moment the page opens, by the clock on the wall, so a sleeping laptop cannot stop it. */
function Paper({ quiz }: { quiz: QuizForTaking }) {
  const { t } = useTranslation("study");
  const navigate = useNavigate(), asked = (useLocation().state as { asked?: number } | null)?.asked ?? 0, qc = useQueryClient();
  const { questions, time_limit_s: limit } = quiz, total = questions.length;
  const [answers, setAnswers] = useState<Answers>({});
  const [begun] = useState(() => Date.now());
  const [step, setStep] = useState<"open" | "marking" | "failed">("open");
  const [ended, setEnded] = useState<Date | null>(null); // the time was up
  const [ask, finishing] = useConfirm(), [askLeave, leaving] = useConfirm();
  const model = useModel();
  const locked = step === "marking" || !!ended, count = questions.filter((q) => isAnswered(answers[q.id])).length, open = total - count;

  const latest = useRef(answers), busy = useRef(false), mounted = useRef(true);
  latest.current = answers;
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  /** `end`: when the time was up. It stays the same however often the answers have to be sent. */
  const handIn = async (end?: Date) => {
    if (busy.current) return;
    busy.current = true;
    setStep("marking");
    const finished_at = (end ?? new Date()).toISOString();
    try {
      const given = Object.fromEntries(Object.entries(latest.current).filter(([, a]) => isAnswered(a)));
      const r = unwrap(await (await api()).POST("/api/v1/attempts", { body: { quiz_id: quiz.id, answers: given, started_at: new Date(begun).toISOString(), finished_at } })) as unknown as AttemptResult;
      void qc.invalidateQueries({ queryKey: ["study"] });
      qc.setQueryData<StoredAttempt>(["study", "attempt", r.attempt_id], { ...r, finished_at }); // here already: not asked for again
      if (mounted.current) navigate(`/study/attempt/${r.attempt_id}`, { replace: true, state: { fresh: true, timeUp: !!end, overtime: r.overtime } });
    } catch { busy.current = false; setStep("failed"); }
  };
  const finish = async () => {
    if (open === 0 || await ask({ title: t("quiz.openCount", { count: open }), body: t("quiz.openBody"), action: t("quiz.finishAnyway") })) await handIn();
  };
  useLeaving(count > 0 && step !== "marking", askLeave);

  const answer = useCallback((id: string, a: Answer) => setAnswers((all) => ({ ...all, [id]: a })), []);
  const { sheet, here, go, onScroll, onFocus } = usePlace();
  const topics = new Set(questions.map((q) => q.topic)).size > 1; // one topic for all of them says nothing
  // what is good to know before the first answer
  const notes = [asked > total && t("quiz.fewer", { n: total, total: asked }), limit && t("quiz.examRule"),
    model.none && !model.loading && questions.some(written) && t("quiz.noModelMarking")];
  return (
    <Page flush bar={
      <QuizBar title={quiz.title}>
        <span className="text-[0.8125rem] tabular-nums text-muted">{t("quiz.answered", { n: count, total })}</span>
        {limit && step !== "marking" && <Clock begun={begun} limit={limit} onEnd={() => { if (ended) return; const end = new Date(); setEnded(end); void handIn(end); }} />}
        <Button className="ms-1.5" disabled={locked} onClick={() => void finish()}>{t("quiz.finish")}</Button>
      </QuizBar>
    }>
      {step === "failed" && <Notice tone="danger" action={<Button size="sm" variant="secondary" onClick={() => void handIn(ended ?? undefined)}>{t("common:actions.retry")}</Button>}>{t("quiz.handInFailed")}</Notice>}
      <div className="relative shrink-0 border-b border-border">
        <Numbers questions={questions} answers={answers} here={here} onGo={go} />
        {step === "marking" && <Marking timeUp={!!ended} slow={!model.none && questions.some((q) => written(q) && isAnswered(answers[q.id]))} />}
      </div>
      <div ref={sheet} tabIndex={-1} onScroll={onScroll} onFocus={onFocus} className="sd-bare min-h-0 flex-1 overflow-y-auto">
        <fieldset disabled={locked} aria-label={quiz.title} className={cn(COLUMN, "pb-16 transition-opacity delay-200 disabled:pointer-events-none disabled:opacity-60")}>
          {notes.map((x) => x && <p key={x} className="text-[0.84375rem] leading-5 text-muted first:pt-6">{x}</p>)}
          <ol>{questions.map((q, i) => <Ask key={q.id} q={q} n={i + 1} topic={topics} value={answers[q.id]} onAnswer={answer} />)}</ol>
          <div className="flex items-center gap-4 border-t border-border pt-6">
            <p className="min-w-0 flex-1 text-[0.875rem] leading-[1.3125rem] text-text-2">{open ? t("quiz.openCount", { count: open }) : t("quiz.allAnswered")}</p>
            <Button size="lg" variant="secondary" onClick={() => void finish()}>{t("quiz.finish")}</Button>
          </div>
        </fieldset>
      </div>
      {!locked && finishing}{step !== "marking" && leaving}
    </Page>
  );
}

/** Answers that were not handed in go with the page, so a link away from it asks first. (The app's router cannot hold a
 *  move back, so the click is held.) */
function useLeaving(active: boolean, ask: (q: Question) => Promise<boolean>) {
  const { t } = useTranslation("study");
  const say = useRef(ask);
  say.current = ask;
  useEffect(() => {
    if (!active) return;
    const hold = (e: MouseEvent) => {
      const link = e.target instanceof Element ? e.target.closest<HTMLAnchorElement>("a[href]") : null;
      if (!link || link.href === window.location.href) return;
      e.preventDefault();
      e.stopPropagation();
      void say.current({ title: t("quiz.leaveTitle"), body: t("quiz.leaveBody"), action: t("quiz.leave"), danger: true }).then((yes) => {
        if (!yes) return;
        document.removeEventListener("click", hold, true);
        link.click();
      });
    };
    document.addEventListener("click", hold, true);
    return () => document.removeEventListener("click", hold, true);
  }, [active, t]);
}

/** Which question the person is at, and the way to another one. */
function usePlace() {
  const sheet = useRef<HTMLDivElement>(null), ours = useRef(false); // the next scrolling is not the person's
  const [here, setHere] = useState(1);
  useEffect(() => { sheet.current?.focus({ preventScroll: true }); }, []); // so the arrows and Page Down scroll at once
  const settle = (n: number) => { ours.current = true; setHere(n); };
  return {
    sheet, here,
    go: (n: number) => {
      const item = sheet.current?.querySelector<HTMLElement>(`[data-n="${n}"]`);
      item?.scrollIntoView({ block: "start" });
      (item?.querySelector<HTMLElement>("input:checked") ?? item?.querySelector<HTMLElement>("input, textarea"))?.focus({ preventScroll: true });
      settle(n);
    },
    onFocus: (e: FocusEvent) => { const n = Number(e.target.closest<HTMLElement>("[data-n]")?.dataset.n); if (n) settle(n); },
    onScroll: (e: UIEvent<HTMLDivElement>) => {
      if (ours.current) { ours.current = false; return; }
      const box = e.currentTarget, room = box.scrollHeight - box.clientHeight;
      // The line that is read moves down with the page, from its top to its end: so the last questions are reached too.
      const line = box.getBoundingClientRect().top + 1 + (room > 0 ? (box.scrollTop / room) * box.clientHeight : 0);
      setHere(Math.max(1, [...box.querySelectorAll("[data-n]")].filter((x) => x.getBoundingClientRect().top <= line).length));
    },
  };
}

/** The numbers of the questions: filled when answered, underlined where you are. One stop for Tab, arrows between them. */
function Numbers({ questions, answers, here, onGo }: { questions: QuizQuestion[]; answers: Answers; here: number; onGo: (n: number) => void }) {
  const { t } = useTranslation("study");
  const strip = useRef<HTMLDivElement>(null);
  // many questions: the strip shows two rows and a bit, so the questions keep the window, and follows where you are
  useEffect(() => {
    const box = strip.current, at = box?.querySelector<HTMLElement>("[aria-current]");
    if (box && at) box.scrollTop = Math.min(at.offsetTop - 6, Math.max(box.scrollTop, at.offsetTop + at.offsetHeight + 6 - box.clientHeight));
  }, [here]);
  const move = (e: KeyboardEvent<HTMLDivElement>) => {
    const all = [...e.currentTarget.querySelectorAll("button")], at = all.indexOf(document.activeElement as HTMLButtonElement), rtl = document.documentElement.dir === "rtl";
    const to = { ArrowRight: at + (rtl ? -1 : 1), ArrowLeft: at + (rtl ? 1 : -1), Home: 0, End: all.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    all[to]?.focus();
  };
  return (
    <div ref={strip} role="toolbar" aria-label={t("quiz.jump")} onKeyDown={move} className={cn(COLUMN, "relative flex max-h-[5.5rem] flex-wrap gap-1 overflow-y-auto py-1.5")}>
      {questions.map((q, i) => {
        const n = i + 1, done = isAnswered(answers[q.id]);
        return (
          <button key={q.id} type="button" aria-label={t(done ? "quiz.isDone" : "quiz.isOpen", { n })} aria-current={n === here ? "step" : undefined} tabIndex={n === here ? 0 : -1} onClick={() => onGo(n)}
            className={cn("relative grid size-7 place-items-center rounded-tool text-[0.8125rem] tabular-nums transition-colors after:absolute after:inset-x-1.5 after:h-0.5 after:rounded-t-full", questions.length > ROW ? "after:bottom-0" : "after:-bottom-1.5",
              done ? "bg-brass-wash font-medium text-brass-ink" : "text-muted hover:bg-fill hover:text-text", n === here && "text-text after:bg-brass")}>{n}</button>
        );
      })}
    </div>
  );
}

/** `slow`: written answers are read by the model one after the other. The line stands where the numbers were, which are of
 *  no use now. */
function Marking({ timeUp, slow }: { timeUp: boolean; slow: boolean }) {
  const { t } = useTranslation("study");
  const [since] = useState(() => Date.now()), seconds = useSeconds(since);
  return (
    <div className="sd-late absolute inset-0 bg-brass-wash">
      <div className={cn(COLUMN, "flex h-full items-center gap-2 text-[0.84375rem] leading-5")}>
        <span role="status">{t(timeUp ? "quiz.timeUp" : "quiz.marking")}{slow && ` ${t("quiz.markingHint")}`}</span>
        <span aria-hidden className="ms-auto shrink-0 text-[0.78125rem] tabular-nums text-text-2">{t("common:status.seconds", { count: seconds })}</span>
      </div>
    </div>
  );
}

/** What is left of the time. It ticks on its own, so the questions are not drawn again; it stands out as the end comes
 *  near, and says so once, politely. */
function Clock({ begun, limit, onEnd }: { begun: number; limit: number; onEnd: () => void }) {
  const { t } = useTranslation("study");
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const id = window.setInterval(() => setNow(Date.now()), 500); return () => window.clearInterval(id); }, []);
  const left = Math.max(0, limit - (now - begun) / 1000), over = left === 0, say = warning(left, limit);
  const end = useRef(onEnd);
  end.current = onEnd;
  useEffect(() => { if (over) end.current(); }, [over]);
  return (
    <>
      <span role="timer" aria-label={t("quiz.timeLeft")} title={t("quiz.timeLeft")} className={cn("flex h-7 items-center gap-1.5 rounded-tool px-2 text-[0.875rem] tabular-nums transition-colors [&_svg]:size-4",
        left > Math.min(300, limit / 4) ? "text-text-2 [&_svg]:text-muted" : left > Math.min(60, limit / 8) ? "bg-brass-wash font-medium text-brass-ink" : "bg-brass font-semibold text-[#17130a]")}><Timer aria-hidden />{clock(Math.ceil(left))}</span>
      <span role="status" className="sr-only">{say && !over && t("quiz.minutesLeft", { count: say })}</span>
    </>
  );
}

/** One question. Its answers are lines to click, or a field that grows with what is written. */
const Ask = memo(function Ask({ q, n, topic, value, onAnswer }: { q: QuizQuestion; n: number; topic: boolean; value: Answer | undefined; onAnswer: (id: string, a: Answer) => void }) {
  const { t } = useTranslation("study");
  const id = `question-${n}`, letters = t("quiz.letters");
  const choices: { value: Answer; text: string }[] | null = q.type === "mcq" ? (q.options ?? []).map((text, i) => ({ value: i, text }))
    : q.type === "true_false" ? [{ value: true, text: t("quiz.trueOpt") }, { value: false, text: t("quiz.falseOpt") }] : null;
  return (
    <li data-n={n} className="-scroll-mt-px grid grid-cols-[2.25rem_minmax(0,1fr)] py-7 [&+&]:border-t [&+&]:border-border">
      <span aria-hidden className="font-serif text-[1.25rem] leading-[1.45] tabular-nums text-muted">{n}</span>
      <div className="min-w-0 [overflow-wrap:anywhere]">
        <p id={id} dir="auto" className="w-fit font-serif text-[1.25rem] leading-[1.45]">{q.question}</p>
        {topic && q.topic && <p dir="auto" className="mt-1 w-fit text-[0.78125rem] leading-[1.125rem] text-muted">{q.topic}</p>}
        {choices ? (
          <div role="radiogroup" aria-labelledby={id} className={cn("mt-3", q.type === "true_false" && "grid grid-cols-2 gap-2")}>
            {choices.map((c, i) => (
              <label key={i} className={cn("relative flex min-h-11 cursor-pointer items-start gap-3 rounded-control px-2 py-2 transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-brass", value === c.value ? "bg-brass-wash" : "hover:bg-fill")}>
                <input type="radio" name={q.id} className="sr-only" checked={value === c.value} onChange={() => onAnswer(q.id, c.value)} />
                <span aria-hidden className={cn("grid shrink-0 place-items-center text-[0.8125rem] font-medium", q.type === "mcq" ? "size-7 rounded-tool" : "m-1 size-5 rounded-full [&_svg]:size-3.5", value === c.value ? "bg-brass text-[#17130a]" : "border border-border-strong text-text-2")}>{q.type === "mcq" ? letters[i] ?? i + 1 : value === c.value && <Check strokeWidth={3} />}</span>
                <span dir="auto" className="min-w-0 pt-[3px] font-serif text-[1.0625rem] leading-[1.625rem]">{c.text}</span>
              </label>
            ))}
          </div>
        ) : (
          // the field is as tall as a hidden copy of its text
          <div className="mt-3 grid font-serif text-[1.0625rem] leading-[1.625rem] *:[grid-area:1/1] *:border *:px-3.5 *:py-2.5">
            <span aria-hidden className="invisible min-h-24 whitespace-pre-wrap">{`${String(value ?? "")} `}</span>
            <textarea aria-labelledby={id} dir={value ? "auto" : undefined} placeholder={t("quiz.typeAnswer")} value={String(value ?? "")} onChange={(e) => onAnswer(q.id, e.target.value)} className="sd-bare resize-none overflow-hidden rounded-control!" />
          </div>
        )}
      </div>
    </li>
  );
});
