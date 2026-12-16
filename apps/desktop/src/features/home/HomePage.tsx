import { FileText, GraduationCap, MessageSquare, Presentation, Sparkles, type LucideIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { Button, SectionHead } from "@/components/ui";
import { useDocuments } from "../create/hooks";
import { useDashboard, useDecks } from "../study/hooks";

const STARTS: { to: string; icon: LucideIcon; title: string; body: string }[] = [
  { to: "/create", icon: Sparkles, title: "home.createTitle", body: "home.createBody" },
  { to: "/study", icon: GraduationCap, title: "home.studyTitle", body: "home.studyBody" },
  { to: "/chat", icon: MessageSquare, title: "home.chatTitle", body: "home.chatBody" },
];

/** Resume work and see what is due today. Everything here comes from data the app already holds. */
export function HomePage() {
  const { t } = useTranslation(["common", "create"]);
  const docs = useDocuments();
  const dash = useDashboard();
  const decks = useDecks();
  const recent = [...(docs.data ?? [])].sort((a, b) => b.updated_at.localeCompare(a.updated_at)).slice(0, 4);
  const due = dash.data?.cards_due ?? 0;
  const firstDue = decks.data?.find((x) => x.due > 0);
  return (
    <div className="mx-auto max-w-[1120px] px-10 pb-20 pt-9">
      <h1 className="title-serif mb-1.5 max-w-[24ch] text-[2.4rem] font-normal leading-[1.12] tracking-[-0.012em]">{t("home.welcome")}</h1>
      <p className="mb-10 max-w-[60ch] text-[15px] text-muted">{t("app.tagline")}</p>

      <div className="grid gap-9 lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
        <div className="space-y-9">
          {recent.length > 0 && (
            <section aria-label={t("home.recentTitle")}>
              <SectionHead title={t("home.recentTitle")} />
              <ul className="overflow-hidden rounded-xl border border-border bg-surface">
                {recent.map((d) => (
                  <li key={d.id} className="border-t border-border first:border-t-0">
                    <Link to={`/create/${d.id}`} className="flex items-center gap-3.5 px-[18px] py-3.5 hover:bg-surface-2">
                      <span className="grid size-[34px] shrink-0 place-items-center rounded-lg bg-surface-2 text-text-2">
                        {d.kind === "slides" ? <Presentation className="size-4" aria-hidden /> : <FileText className="size-4" aria-hidden />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium" dir="auto">{d.title}</span>
                        <span className="block text-[13px] text-muted">{t(`create:docKind.${d.kind}`)}</span>
                      </span>
                      <span className="shrink-0 text-[13px] text-muted">{d.updated_at.slice(0, 10)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section aria-label={t("home.startTitle")}>
            <SectionHead title={t("home.startTitle")} />
            <ul className="grid gap-3 sm:grid-cols-3">
              {STARTS.map(({ to, icon: Icon, title, body }) => (
                <li key={to}>
                  <Link to={to} className="grid h-full content-start gap-1 rounded-xl border border-border p-4 transition-colors hover:border-border-strong hover:bg-surface">
                    <Icon className="mb-2 size-[18px] text-brass-ink" aria-hidden />
                    <span className="font-medium">{t(title)}</span>
                    <span className="text-[13px] text-muted">{t(body)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        </div>

        <aside aria-label={t("home.todayTitle")}>
          <SectionHead title={t("home.todayTitle")} action={<Link to="/study" className="hover:text-text">{t("home.studyDashboard")}</Link>} />
          <div className="rounded-xl border border-border bg-surface p-[22px]">
            <div className="flex items-baseline gap-2.5">
              <b className="title-serif text-[2.6rem] font-normal leading-none tabular-nums">{due}</b>
              <span className="text-text-2">{t("home.cardsDue")}</span>
            </div>
            <p className="mt-1.5 text-[13px] text-muted">{due > 0 ? t("home.dueHint") : t("home.noneDue")}</p>
            {firstDue && (
              <Link to={`/study/review/${firstDue.id}`} className="mt-4 block">
                <Button size="lg" className="w-full">{t("home.startReview")}</Button>
              </Link>
            )}
            {dash.data && dash.data.streak_days > 0 && (
              <p className="mt-4 border-t border-border pt-3.5 text-sm text-text-2">{t("home.streak", { count: dash.data.streak_days })}</p>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
