import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate } from "react-router-dom";
import { Failed, Loading } from "@/components/page";
import { Button, SectionHead } from "@/components/ui";
import { cn } from "@/lib/cn";
import { useDashboard, useDecks, type Dashboard, type Deck } from "../study/hooks";

const part = "mt-5 border-t border-border pt-4 max-[1099px]:mt-4 max-[1099px]:pt-3";

/** What studying asks for today: the cards that are due, the weakest topic and the last seven days.
 *  `quiet` steps the button back while a question is being typed. */
export function Today({ quiet }: { quiet: boolean }) {
  const { t } = useTranslation();
  const dash = useDashboard(), decks = useDecks();
  const failed = (dash.isError && !dash.data) || (decks.isError && !decks.data);
  const aside = useRef<HTMLElement>(null);
  const retry = () => {
    aside.current?.focus(); // the button goes away: the keyboard stays here
    for (const q of [dash, decks]) if (q.isError) void q.refetch();
  };
  return (
    <aside ref={aside} tabIndex={-1} aria-label={t("home.todayTitle")} className="min-w-0 border-s border-border ps-8 outline-none max-[1099px]:ps-5">
      <SectionHead title={t("home.todayTitle")} action={<Link to="/study" className="rounded-tool hover:text-text">{t("home.studyDashboard")}</Link>} />
      {failed ? <Failed onRetry={retry}>{t("home.todayFailed")}</Failed>
        : !dash.data || !decks.data ? <Loading label={t("home.todayLoading")} rows={3} />
        : (
          <>
            <Due dash={dash.data} decks={decks.data} quiet={quiet} />
            <Weakest dash={dash.data} />
            {dash.data.cards_total > 0 && <Week days={dash.data.week} streak={dash.data.streak_days} />}
          </>
        )}
    </aside>
  );
}

function Due({ dash, decks, quiet }: { dash: Dashboard; decks: Deck[]; quiet: boolean }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const first = dash.cards_due > 0 ? decks.find((d) => d.due > 0) : undefined;
  if (dash.cards_total === 0) return (
    <div>
      <p className="text-[0.875rem] leading-[1.3125rem] text-muted">{t("home.noCards")}</p>
      <Button variant="secondary" className="mt-2.5 h-auto min-h-8 whitespace-normal py-1 text-start" onClick={() => navigate("/study/flashcards", { state: { make: true } })}>{t("home.makeCards")}</Button>
    </div>
  );
  return (
    <div>
      <p className="title-serif text-balance text-[1.5rem] leading-[1.875rem] max-[1099px]:text-[1.375rem] max-[1099px]:leading-7">{first ? t("home.due", { count: dash.cards_due }) : t("home.noneDue")}</p>
      {first
        ? <p className="mt-1 line-clamp-2 text-[0.8125rem] leading-[1.125rem] text-muted [overflow-wrap:anywhere]">{t("home.startsWith", { deck: `\u2068${first.name}\u2069`, count: first.due })}</p>
        : dash.reviews_today > 0 && <p className="mt-1 text-[0.8125rem] leading-[1.125rem] text-muted">{t("home.reviewed", { count: dash.reviews_today })}</p>}
      {first && <Button size="lg" variant={quiet ? "secondary" : "primary"} className="mt-3.5 w-full" onClick={() => navigate(`/study/review/${first.id}`)}>{t("home.startReview")}</Button>}
    </div>
  );
}

function Weakest({ dash }: { dash: Dashboard }) {
  const { t, i18n } = useTranslation();
  const weak = dash.weak_topics[0];
  if (!weak) return null;
  return (
    <div className={part}>
      <div className="flex items-baseline justify-between gap-3 text-[0.78125rem] leading-[1.125rem] text-muted"><h3 className="font-sans">{t("home.weakTopic")}</h3><span>{t("home.average")}</span></div>
      <p className="mt-1 flex items-baseline justify-between gap-3 text-[0.875rem] leading-5">
        <span dir="auto" title={weak.topic} className="min-w-0 truncate font-medium">{weak.topic}</span>
        <span className="shrink-0 tabular-nums">{new Intl.NumberFormat(i18n.language, { style: "percent" }).format(weak.score)}</span>
      </p>
    </div>
  );
}

/** Reviews on each of the last seven days, drawn as on the study page: the number on its bar, the day under it, today in brass. */
function Week({ days, streak }: { days: Dashboard["week"]; streak: number }) {
  const { t, i18n } = useTranslation();
  const most = Math.max(0, ...days.map((d) => d.reviews)), last = days.length - 1;
  // Arabic has no short weekday names, only whole ones, and they do not fit seven across
  const short = i18n.language.startsWith("ar") ? "narrow" : "short";
  const name = (day: string, weekday: "narrow" | "short" | "long") => new Intl.DateTimeFormat(i18n.language, { weekday }).format(new Date(`${day}T00:00:00`));
  return (
    <div className={part}>
      <h3 className="font-sans text-[0.78125rem] leading-[1.125rem] text-muted">{t("home.lastWeek")}</h3>
      {most === 0 ? <p className="mt-1 text-[0.8125rem] leading-[1.125rem]">{t("home.noReviews")}</p> : (
        <ol className="mt-1.5 flex">
          {days.map((d, i) => (
            <li key={d.day} aria-current={i === last ? "date" : undefined} className={cn("min-w-0 flex-1 text-center text-[0.75rem] leading-4", i === last ? "font-medium text-text" : "text-muted")}>
              <span className="flex h-[52px] flex-col items-center justify-end border-b border-border-strong">
                <span className="tabular-nums">{d.reviews}</span>
                {(d.reviews > 0 || i === last) && <i aria-hidden className={cn("mt-0.5 w-4 rounded-t-[3px]", i === last ? "bg-brass" : "bg-muted/45")} style={{ height: Math.max(2, Math.round((d.reviews / most) * 30)) }} />}
              </span>
              <span aria-hidden className={cn("mt-1 block whitespace-nowrap", i === last && "text-brass-ink")}>{name(d.day, short)}</span><span className="sr-only">{name(d.day, "long")}</span>
            </li>
          ))}
        </ol>
      )}
      {streak > 0 && <p className="mt-2 text-[0.8125rem] leading-[1.125rem]">{t("home.streak", { count: streak })}</p>}
    </div>
  );
}
