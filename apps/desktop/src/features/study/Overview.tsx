import { Flame } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { Button, SectionHead } from "@/components/ui";
import { cn } from "@/lib/cn";
import { useDashboard, useDecks } from "./hooks";
import { pct } from "./format";

/** Score colour: red below 60%, brass below 75%, green from 75%. */
const tone = (score: number) => (score < 0.6 ? "bg-danger" : score < 0.75 ? "bg-brass" : "bg-ok");

export function Overview() {
  const { t } = useTranslation("study");
  const dash = useDashboard();
  const decks = useDecks();
  const d = dash.data;
  const firstDue = decks.data?.find((x) => x.due > 0);
  const maxWeek = Math.max(1, ...(d?.week.map((w) => w.reviews) ?? [1]));
  if (!d) return <p role="status" className="text-muted">…</p>;
  return (
    <div className="space-y-9">
      <div className="grid grid-cols-2 overflow-hidden rounded-xl border border-border bg-surface sm:grid-cols-4 sm:divide-x sm:divide-border rtl:sm:divide-x-reverse">
        <Stat label={t("overview.due")} value={d.cards_due} accent />
        <Stat label={t("overview.streak")} value={d.streak_days} icon={<Flame className="size-3.5 text-brass" aria-hidden />} />
        <Stat label={t("overview.today")} value={d.reviews_today} />
        <Stat label={t("overview.total")} value={d.cards_total} />
      </div>
      {firstDue ? (
        <Link to={`/study/review/${firstDue.id}`} className="inline-block"><Button size="lg">{t("overview.reviewNow")}</Button></Link>
      ) : d.cards_total === 0 && d.recent_attempts.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border-strong px-5 py-6 text-muted">{t("overview.empty")}</p>
      ) : null}

      <div className="grid gap-9 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <section aria-label={t("overview.week")}>
          <SectionHead title={t("overview.week")} />
          <div className="rounded-xl border border-border bg-surface p-5">
            <div className="flex h-28 items-end gap-2.5 border-b border-border" role="img" aria-label={d.week.map((w) => `${w.day}: ${w.reviews}`).join(", ")}>
              {d.week.map((w, i) => {
                const peak = w.reviews === maxWeek && w.reviews > 0;
                return (
                  <div key={w.day} className="flex h-full flex-1 flex-col items-center justify-end">
                    <div
                      data-value={w.reviews}
                      className={cn("relative w-full rounded-t-[3px]", i === d.week.length - 1 ? "bg-brass" : "bg-border-strong", peak && "after:absolute after:-top-5 after:inset-x-0 after:text-center after:text-xs after:font-medium after:tabular-nums after:text-text after:content-[attr(data-value)]")}
                      style={{ height: `${(w.reviews / maxWeek) * 100}%`, minHeight: w.reviews ? 4 : 2 }} title={`${w.reviews}`}
                    />
                  </div>
                );
              })}
            </div>
            <div className="mt-1.5 flex gap-2.5">
              {d.week.map((w) => <span key={w.day} className="flex-1 text-center text-[11px] tabular-nums text-muted">{w.day.slice(8)}</span>)}
            </div>
          </div>
        </section>

        <section aria-label={t("overview.weak")}>
          <SectionHead title={t("overview.weak")} />
          <div className="rounded-xl border border-border bg-surface p-5">
            {d.weak_topics.length === 0 ? <p className="text-sm text-muted">{t("overview.noWeak")}</p> : (
              <ul className="space-y-3.5">
                {d.weak_topics.map((w) => (
                  <li key={w.topic} className="text-sm">
                    <div className="mb-1.5 flex items-baseline justify-between gap-3"><span className="truncate">{w.topic}</span><span className={cn("tabular-nums", w.score < 0.6 ? "text-danger" : "text-muted")}>{t("overview.scoreOf", { pct: pct(w.score) })}</span></div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-surface-2" role="progressbar" aria-valuenow={pct(w.score)} aria-valuemin={0} aria-valuemax={100} aria-label={w.topic}><div className={cn("h-full rounded-full", tone(w.score))} style={{ width: `${pct(w.score)}%` }} /></div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      </div>

      <section aria-label={t("overview.recent")}>
        <SectionHead title={t("overview.recent")} />
        {d.recent_attempts.length === 0 ? <p className="text-sm text-muted">{t("overview.noRecent")}</p> : (
          <ul className="overflow-hidden rounded-xl border border-border bg-surface text-sm">
            {d.recent_attempts.map((a) => (
              <li key={a.id} className="border-t border-border first:border-t-0"><Link to={`/study/attempt/${a.id}`} className="block px-[18px] py-3 hover:bg-surface-2">{a.kind === "exam" ? t("quiz.exam") : t("quiz.quiz")} · {t("overview.scoreOf", { pct: pct(a.score) })} · {a.finished_at.slice(0, 10)}</Link></li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function Stat({ label, value, accent, icon }: { label: string; value: number; accent?: boolean; icon?: React.ReactNode }) {
  return (
    <div className="px-5 py-4">
      <div className="flex items-center gap-1.5 text-[13px] text-muted">{icon}{label}</div>
      <div className={cn("title-serif mt-1 text-[2.1rem] font-normal leading-none tabular-nums", accent && "text-accent")}>{value}</div>
    </div>
  );
}
