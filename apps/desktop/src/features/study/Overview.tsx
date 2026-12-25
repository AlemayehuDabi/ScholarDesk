import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { Empty, Failed, List, Loading, Page, Row } from "@/components/page";
import { Button, SectionHead } from "@/components/ui";
import { cn } from "@/lib/cn";
import { when } from "@/lib/when";
import { pct } from "./format";
import { useAttempts, useDashboard, useDecks, useNextDue, useQuizContents, useQuizzes, type Dashboard, type Deck } from "./hooks";
import { useMaterial } from "./quiz";
import { StudyBar } from "./StudyBar";

const FEW = 5; // rows a list has before "Show all" takes the place of the last one
const some = <T,>(rows: T[], all: boolean) => (all || rows.length <= FEW ? rows : rows.slice(0, FEW - 1));
const MAKE = { state: { make: true } }; // the page that is opened asks at once what to make
const HALVES = "grid grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] gap-x-14 max-[1000px]:gap-x-9";

/** What to do now, then how it has been going: the cards that are due, the last seven days, weak topics, results. */
export function Overview() {
  const { t } = useTranslation("study");
  const dash = useDashboard(), decks = useDecks();
  const d = dash.data;
  return (
    <Page bar={<StudyBar />}>
      {(dash.isError && !d) || (decks.isError && !decks.data) ? <Failed onRetry={() => { void dash.refetch(); void decks.refetch(); }} />
        : !d || !decks.data ? <Loading label={t("overview.loading")} className="mt-14" />
        : d.cards_total === 0 && d.recent_attempts.length === 0 ? <FirstTime />
        : (
          <div className="space-y-11 pt-2">
            <Now dash={d} decks={decks.data} />
            <div className={HALVES}>
              <Week days={d.week} streak={d.streak_days} />
              <Topics dash={d} />
            </div>
            {d.recent_attempts.length > 0 && <Results recent={d.recent_attempts} />}
          </div>
        )}
    </Page>
  );
}

/** Nothing made yet: where studying starts. */
function FirstTime() {
  const { t } = useTranslation("study");
  const navigate = useNavigate(), { bare, busy } = useMaterial();
  return (
    <Empty title={t("overview.first")} body={t(!bare ? "overview.firstBody" : busy ? "scope.busy" : "overview.firstNoDocs")} action={bare
      ? <Button variant={busy ? "secondary" : "primary"} onClick={() => navigate("/library")}>{t("scope.openLibrary")}</Button>
      : <><Button onClick={() => navigate("/study/flashcards", MAKE)}>{t("flashcards.generate")}</Button><Button variant="secondary" onClick={() => navigate("/study/quizzes", MAKE)}>{t("overview.makeQuiz")}</Button></>} />
  );
}

/** The one thing to do now, in a sentence with its button, and the decks it is about. */
function Now({ dash, decks }: { dash: Dashboard; decks: Deck[] }) {
  const { t, i18n } = useTranslation("study");
  const navigate = useNavigate();
  const due = decks.filter((x) => x.due > 0), none = dash.cards_total === 0, done = !none && !due[0];
  const next = useNextDue(done ? decks.map((x) => x.id) : []);
  const [all, setAll] = useState(false);
  return (
    <section aria-labelledby="now" className={HALVES}>
      <div>
        <h2 id="now" className="title-serif text-balance text-[1.9375rem] leading-[2.375rem] max-[1099px]:text-[1.6875rem] max-[1099px]:leading-[2.0625rem]">{due[0] ? t("overview.due", { count: dash.cards_due }) : t(none ? "flashcards.none" : "overview.nothingDue")}</h2>
        <p className="mt-1.5 text-[0.875rem] leading-[1.3125rem] text-muted">{none ? t("flashcards.noneBody") : <>
          {dash.reviews_today > 0 && <>{t("overview.today", { count: dash.reviews_today })} </>}
          {next ? t("overview.next", { when: when(next, i18n.language) }) : t("overview.total", { count: dash.cards_total })}
        </>}</p>
        <div className="mt-5">
          {due[0] ? <Button size="lg" onClick={() => navigate(`/study/review/${due[0]!.id}`)}>{t("overview.start")}</Button>
            : none ? <Button size="lg" onClick={() => navigate("/study/flashcards", MAKE)}>{t("flashcards.generate")}</Button>
            : <Button size="lg" variant="secondary" onClick={() => navigate("/study/quizzes")}>{t("overview.takeQuiz")}</Button>}
        </div>
      </div>
      {due[0] && (
        <div>
          <List label={t("overview.dueDecks")}>
            {some(due, all).map((x) => <Row key={x.id} title={x.name} to={`/study/review/${x.id}`} sub={t("flashcards.cards", { count: x.total })} end={<Fact>{t("flashcards.due", { count: x.due })}</Fact>} />)}
          </List>
          {due.length > FEW && !all && <All count={due.length} onClick={() => setAll(true)} />}
        </div>
      )}
    </section>
  );
}

/** The number a row is about. */
const Fact = ({ children }: { children: ReactNode }) => <span className="text-[0.875rem] text-text">{children}</span>;
const All = ({ count, onClick }: { count: number; onClick: () => void }) => {
  const { t } = useTranslation("study");
  return <Button variant="ghost" className="mt-1.5 px-2" onClick={onClick}>{t("overview.showAll", { count })}</Button>;
};

/** Reviews on each of the last seven days: the number stands on its bar and the day under it. Today is brass, also before its first review. */
function Week({ days, streak }: { days: Dashboard["week"]; streak: number }) {
  const { t, i18n } = useTranslation("study");
  const most = Math.max(...days.map((x) => x.reviews)), last = days.length - 1;
  const name = (day: string, weekday: "short" | "long") => new Intl.DateTimeFormat(i18n.language, { weekday }).format(new Date(`${day}T00:00:00`));
  return (
    <section aria-label={t("overview.week")}>
      <SectionHead title={t("overview.week")} />
      {most === 0 ? <p className="text-[0.875rem] leading-[1.3125rem] text-muted">{t("overview.weekNone")}</p> : (
        <ol className="flex">
          {days.map((x, i) => (
            <li key={x.day} className={cn("min-w-0 flex-1 text-center text-[0.78125rem] leading-[1.125rem]", i === last ? "font-medium text-text" : "text-muted")}>
              <span className="flex h-[132px] flex-col items-center justify-end border-b border-border-strong">
                <span className="tabular-nums">{x.reviews}</span>
                {(x.reviews > 0 || i === last) && <i aria-hidden className={cn("mt-1 w-6 rounded-t-[4px]", i === last ? "bg-brass" : "bg-muted/45")} style={{ height: Math.max(3, Math.round((x.reviews / most) * 104)) }} />}
              </span>
              <span aria-hidden className={cn("mt-1.5 block", i === last && "text-brass-ink")}>{name(x.day, "short")}</span><span className="sr-only">{name(x.day, "long")}</span>
            </li>
          ))}
        </ol>
      )}
      <p className="mt-3 text-[0.875rem] leading-[1.3125rem]">{streak > 1 ? t("overview.streak", { count: streak }) : t(streak ? "overview.streakFirst" : "overview.streakNone")}</p>
    </section>
  );
}

/** "Take “Chapter 3” again": a long name gives way, the words around it stay. */
function Again({ name }: { name: string }) {
  const [before, after] = useTranslation("study").t("overview.again", { name: "\n" }).split("\n");
  return <span className="flex whitespace-pre"><span className="shrink-0">{before}</span><bdi className="truncate">{name}</bdi><span className="shrink-0">{after}</span></span>;
}

/** What went wrong most often in quizzes, weakest first. A topic opens the quiz that asks most about it. */
function Topics({ dash }: { dash: Dashboard }) {
  const { t } = useTranslation("study");
  const navigate = useNavigate(), weak = dash.weak_topics;
  const quizOf = useQuizOf(), [all, setAll] = useState(false);
  const taken = weak.length ? [...new Set(dash.recent_attempts.flatMap((a) => quizOf(a.id)?.id ?? []))] : [];
  const contents = useQuizContents(taken);
  const about = (topic: string) => contents.map((q) => ({ q, asked: q.questions.filter((x) => x.topic === topic).length })).filter((x) => x.asked > 0)
    .sort((a, b) => Number(a.q.kind === "exam") - Number(b.q.kind === "exam") || b.asked - a.asked)[0]?.q; // an exam starts its clock at once: only when nothing else asks
  return (
    <section aria-label={t("overview.weak")}>
      <SectionHead title={t("overview.weak")} action={weak.length > 0 && <span className="me-2 text-[0.8125rem] text-muted">{t("overview.average")}</span>} />
      {weak.length === 0 ? (
        <div className="text-[0.875rem] leading-[1.3125rem] text-muted">
          <p>{t(dash.recent_attempts.length ? "overview.noWeak" : "overview.noQuiz")}</p>
          {dash.recent_attempts.length === 0 && <Button variant="secondary" className="mt-3" onClick={() => navigate("/study/quizzes")}>{t("overview.takeQuiz")}</Button>}
        </div>
      ) : (
        <List label={t("overview.weak")}>
          {some(weak, all).map((x) => {
            const quiz = about(x.topic);
            return <Row key={x.topic} title={x.topic} to={quiz && `/study/quiz/${quiz.id}`} sub={quiz && <Again name={quiz.title} />} end={<Fact>{t("overview.scoreOf", { pct: pct(x.score) })}</Fact>} />;
          })}
        </List>
      )}
      {weak.length > FEW && !all && <All count={weak.length} onClick={() => setAll(true)} />}
    </section>
  );
}

function Results({ recent }: { recent: Dashboard["recent_attempts"] }) {
  const { t, i18n } = useTranslation("study");
  const quizOf = useQuizOf();
  return (
    <section aria-label={t("overview.recent")}>
      <SectionHead title={t("overview.recent")} />
      <List label={t("overview.recent")}>
        {recent.map((a) => {
          const kind = t(a.kind === "exam" ? "quiz.exam" : "quiz.quiz"), name = quizOf(a.id)?.title;
          return <Row key={a.id} title={name ?? kind} to={`/study/attempt/${a.id}`} sub={name && kind} end={<span className="flex items-baseline gap-10"><time dateTime={a.finished_at}>{when(a.finished_at, i18n.language)}</time><span className="min-w-11 text-end"><Fact>{t("overview.scoreOf", { pct: pct(a.score) })}</Fact></span></span>} />;
        })}
      </List>
    </section>
  );
}

/** The quiz a past attempt was made with. */
function useQuizOf() {
  const attempts = useAttempts().data, quizzes = useQuizzes().data;
  return (attemptId: string) => quizzes?.find((q) => q.id === attempts?.find((a) => a.id === attemptId)?.quiz_id);
}
