import { Flame } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { Button, Card } from "@/components/ui";
import { useDashboard, useDecks } from "./hooks";
import { pct } from "./format";

export function Overview() {
  const { t } = useTranslation("study");
  const dash = useDashboard();
  const decks = useDecks();
  const d = dash.data;
  const firstDue = decks.data?.find((x) => x.due > 0);
  const maxWeek = Math.max(1, ...(d?.week.map((w) => w.reviews) ?? [1]));
  if (!d) return <p role="status">…</p>;
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label={t("overview.due")} value={d.cards_due} accent />
        <Stat label={t("overview.streak")} value={d.streak_days} icon={<Flame className="size-4 text-accent" aria-hidden />} />
        <Stat label={t("overview.today")} value={d.reviews_today} />
        <Stat label={t("overview.total")} value={d.cards_total} />
      </div>
      {firstDue ? (
        <Link to={`/study/review/${firstDue.id}`}><Button>{t("overview.reviewNow")}</Button></Link>
      ) : d.cards_total === 0 && d.recent_attempts.length === 0 ? (
        <Card className="text-muted">{t("overview.empty")}</Card>
      ) : null}

      <section aria-label={t("overview.week")}>
        <h2 className="mb-2 font-medium">{t("overview.week")}</h2>
        <div className="flex h-24 items-end gap-2" role="img" aria-label={d.week.map((w) => `${w.day}: ${w.reviews}`).join(", ")}>
          {d.week.map((w) => (
            <div key={w.day} className="flex flex-1 flex-col items-center gap-1">
              <div className="w-full rounded-t bg-accent/70" style={{ height: `${(w.reviews / maxWeek) * 100}%`, minHeight: w.reviews ? 4 : 1 }} title={`${w.reviews}`} />
              <span className="text-[10px] text-muted">{w.day.slice(8)}</span>
            </div>
          ))}
        </div>
      </section>

      <section aria-label={t("overview.weak")}>
        <h2 className="mb-2 font-medium">{t("overview.weak")}</h2>
        {d.weak_topics.length === 0 ? <p className="text-sm text-muted">{t("overview.noWeak")}</p> : (
          <ul className="space-y-2">
            {d.weak_topics.map((w) => (
              <li key={w.topic} className="flex items-center gap-3 text-sm">
                <span className="w-40 truncate">{w.topic}</span>
                <div className="h-2 flex-1 overflow-hidden rounded-full bg-surface-2" role="progressbar" aria-valuenow={pct(w.score)} aria-valuemin={0} aria-valuemax={100} aria-label={w.topic}><div className="h-full bg-danger" style={{ width: `${pct(w.score)}%` }} /></div>
                <span className="w-10 text-end text-muted">{t("overview.scoreOf", { pct: pct(w.score) })}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-label={t("overview.recent")}>
        <h2 className="mb-2 font-medium">{t("overview.recent")}</h2>
        {d.recent_attempts.length === 0 ? <p className="text-sm text-muted">{t("overview.noRecent")}</p> : (
          <ul className="space-y-1 text-sm">
            {d.recent_attempts.map((a) => (
              <li key={a.id}><Link to={`/study/attempt/${a.id}`} className="hover:underline">{a.kind === "exam" ? t("quiz.exam") : t("quiz.quiz")} · {t("overview.scoreOf", { pct: pct(a.score) })} · {a.finished_at.slice(0, 10)}</Link></li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function Stat({ label, value, accent, icon }: { label: string; value: number; accent?: boolean; icon?: React.ReactNode }) {
  return (
    <Card className="p-4">
      <div className={accent ? "text-3xl font-semibold text-accent" : "text-3xl font-semibold"}>{value}</div>
      <div className="mt-1 flex items-center gap-1 text-xs text-muted">{icon}{label}</div>
    </Card>
  );
}
