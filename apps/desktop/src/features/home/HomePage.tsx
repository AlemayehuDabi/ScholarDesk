import { useQuery } from "@tanstack/react-query";
import { ArrowUp, FileText, Layers, MessageSquareText, Presentation, Table2, type LucideIcon } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate } from "react-router-dom";
import { Button, SectionHead } from "@/components/ui";
import { api, unwrap } from "@/lib/api";
import { cn } from "@/lib/cn";
import { useDocuments } from "../create/hooks";
import { useDashboard, useDecks } from "../study/hooks";

interface ChatRow { id: string; title: string; created_at?: string }

const STARTS: { to: string; icon: LucideIcon; title: string; body: string }[] = [
  { to: "/create", icon: FileText, title: "home.tileDocTitle", body: "home.tileDocBody" },
  { to: "/create", icon: Presentation, title: "home.tileSlidesTitle", body: "home.tileSlidesBody" },
  { to: "/study/flashcards", icon: Layers, title: "home.tileCardsTitle", body: "home.tileCardsBody" },
  { to: "/research", icon: Table2, title: "home.tileMatrixTitle", body: "home.tileMatrixBody" },
];

type Greeting = "morning" | "afternoon" | "evening";
const greetingFor = (hour: number): Greeting => (hour < 12 ? "morning" : hour < 18 ? "afternoon" : "evening");

/** Resume work, ask the library and see what is due today. Everything here comes from data the app already holds. */
export function HomePage() {
  const { t, i18n } = useTranslation(["common", "create", "chat"]);
  const navigate = useNavigate();
  const [question, setQuestion] = useState("");
  const docs = useDocuments();
  const chats = useQuery({
    queryKey: ["chats"],
    queryFn: async () => unwrap(await (await api()).GET("/api/v1/chats", { params: { query: {} } })) as unknown as ChatRow[],
  });
  const dash = useDashboard();
  const decks = useDecks();

  const now = new Date();
  const date = new Intl.DateTimeFormat(i18n.language, { weekday: "long", day: "numeric", month: "long" }).format(now);
  const recent = [
    ...(docs.data ?? []).map((d) => ({ key: `d${d.id}`, to: `/create/${d.id}`, title: d.title, when: d.updated_at, icon: d.kind === "slides" ? Presentation : FileText, sub: t(`create:docKind.${d.kind}`) })),
    ...(chats.data ?? []).map((c) => ({ key: `c${c.id}`, to: `/chat/${c.id}`, title: c.title, when: c.created_at ?? "", icon: MessageSquareText, sub: t("home.chatRow") })),
  ].sort((a, b) => b.when.localeCompare(a.when)).slice(0, 5);

  const due = dash.data?.cards_due ?? 0;
  const firstDue = decks.data?.find((x) => x.due > 0);
  const weak = dash.data?.weak_topics[0];
  const week = dash.data?.week ?? [];
  const peak = Math.max(1, ...week.map((w) => w.reviews));

  const ask = (text: string) => {
    const q = text.trim();
    if (q) navigate(`/chat?mode=qa&q=${encodeURIComponent(q)}`);
  };

  return (
    <div className="mx-auto max-w-[1120px] px-10 pb-20 pt-9">
      <p className="mb-1.5 text-[15px] text-muted">{date}</p>
      <h1 className="title-serif mb-7 text-[2.4rem] font-normal leading-[1.12] tracking-[-0.012em]">
        {t(`home.greeting.${greetingFor(now.getHours())}`)} {t("home.welcome")}
      </h1>

      <form
        className="rounded-2xl border border-border-strong bg-surface p-1.5 shadow-raised focus-within:border-brass focus-within:shadow-[0_0_0_4px_var(--brass-wash)]"
        onSubmit={(e) => { e.preventDefault(); ask(question); }}
      >
        <textarea
          aria-label={t("home.askLabel")} placeholder={t("home.askPlaceholder")} rows={2} value={question}
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); ask(question); } }}
          className="title-serif block min-h-[84px] w-full resize-none border-0 bg-transparent px-4 pb-1.5 pt-3.5 text-[1.36rem] font-normal leading-[1.45] shadow-none outline-none placeholder:text-muted focus:shadow-none focus:outline-none"
        />
        <div className="flex items-center gap-2 px-2.5 pb-1 pt-1.5">
          <span className="text-[13px] text-muted">{t("home.askHint")}</span>
          <Button type="submit" className="ms-auto" disabled={!question.trim()}>{t("home.ask")}<ArrowUp aria-hidden /></Button>
        </div>
      </form>
      <ul className="mt-3 flex flex-wrap gap-2" aria-label={t("home.suggestions")}>
        {[t("chat:example1"), t("chat:example2"), t("chat:example3")].map((s) => (
          <li key={s}>
            <button type="button" onClick={() => ask(s)} className="rounded-full border border-border px-3 py-1 text-[13px] text-text-2 transition-colors hover:border-border-strong hover:bg-surface hover:text-text">{s}</button>
          </li>
        ))}
      </ul>

      <div className="mt-11 grid gap-9 lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
        <div className="space-y-9">
          {recent.length > 0 && (
            <section aria-label={t("home.recentTitle")}>
              <SectionHead title={t("home.recentTitle")} />
              <ul className="overflow-hidden rounded-xl border border-border bg-surface">
                {recent.map((r) => (
                  <li key={r.key} className="border-t border-border first:border-t-0">
                    <Link to={r.to} className="flex items-center gap-3.5 px-[18px] py-3.5 hover:bg-surface-2">
                      <span className="grid size-[34px] shrink-0 place-items-center rounded-lg bg-surface-2 text-text-2"><r.icon className="size-4" aria-hidden /></span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium" dir="auto">{r.title}</span>
                        <span className="block text-[13px] text-muted">{r.sub}</span>
                      </span>
                      <span className="shrink-0 text-[13px] text-muted">{r.when.slice(0, 10)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section aria-label={t("home.startTitle")}>
            <SectionHead title={t("home.startTitle")} />
            <ul className="grid gap-3 sm:grid-cols-2">
              {STARTS.map(({ to, icon: Icon, title, body }) => (
                <li key={title}>
                  <Link to={to} className="grid h-full grid-cols-[auto_1fr] gap-x-3.5 gap-y-0.5 rounded-xl border border-border p-4 transition-colors hover:border-border-strong hover:bg-surface">
                    <Icon className="row-span-2 mt-0.5 size-[18px] text-brass-ink" aria-hidden />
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
                <Button size="lg" className="w-full"><Layers aria-hidden />{t("home.startReview")}</Button>
              </Link>
            )}
            {weak && (
              <p className="mt-[18px] flex items-center gap-3 border-t border-border pt-3.5 text-sm">
                <span className="min-w-0 flex-1 truncate">{t("home.weakest", { topic: weak.topic })}</span>
                <span className="text-[13px] text-muted tabular-nums">{Math.round(weak.score * 100)}%</span>
              </p>
            )}
            {dash.data && (
              <div className="mt-[18px] border-t border-border pt-3.5">
                <div className="mb-2 flex justify-between text-[13px] text-muted">
                  <span>{t("home.lastWeek")}</span>
                  {dash.data.streak_days > 0 && <b className="font-medium text-text">{t("home.streak", { count: dash.data.streak_days })}</b>}
                </div>
                <div className="grid grid-cols-7 gap-1" role="img" aria-label={week.map((w) => `${w.day}: ${w.reviews}`).join(", ")}>
                  {week.map((w, i) => {
                    const level = w.reviews === 0 ? 0 : w.reviews / peak > 0.66 ? 3 : w.reviews / peak > 0.33 ? 2 : 1;
                    return (
                      <i
                        key={w.day} title={`${w.day}: ${w.reviews}`}
                        className={cn("block h-[18px] rounded-[3px]", level === 0 && "bg-surface-2", level === 1 && "bg-brass-rule", level === 2 && "bg-brass/70", level === 3 && "bg-brass", i === week.length - 1 && "outline-[1.5px] outline-offset-1 outline-text-2")}
                      />
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
