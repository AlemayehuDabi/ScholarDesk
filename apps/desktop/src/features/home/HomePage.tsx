import { Check, FileText, Layers, MessageSquare, Presentation, Table2 } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate } from "react-router-dom";
import { Failed, List, Loading, Page, Row } from "@/components/page";
import { Button, SectionHead } from "@/components/ui";
import { ChooseModel, useModel, type Model } from "@/features/models/ChooseModel";
import { useEngine } from "@/features/models/hooks";
import { cn } from "@/lib/cn";
import { when } from "@/lib/when";
import { useChats } from "../chat/hooks";
import { useDocuments, type DocSummary } from "../create/hooks";
import { WorkPicture } from "../create/WorkPicture";
import { useDocs } from "../library/hooks";
import { useDashboard } from "../study/hooks";
import { Ask } from "./Ask";
import { Today } from "./Today";

const STARTS = [
  { to: "/create/new/presentation", icon: Presentation, label: "home.tileSlidesTitle" },
  { to: "/create/new/document", icon: FileText, label: "home.tileDocTitle" },
  { to: "/study/flashcards", icon: Layers, label: "home.tileCardsTitle", state: { make: true } }, // asks at once what to make
  { to: "/research", icon: Table2, label: "home.tileMatrixTitle" },
];

const greeting = (hour: number) => (hour < 12 ? "morning" : hour < 18 ? "afternoon" : "evening");

/** The desk one comes back to: a question to ask, the work to pick up, and what is due today. With nothing made yet,
 *  the steps to begin with. */
export function HomePage() {
  const { t, i18n } = useTranslation();
  const docs = useDocuments(), chats = useChats(), dash = useDashboard(), library = useDocs(null), model = useModel();
  const [typing, setTyping] = useState(false);
  const now = new Date();
  // first use: nothing written, asked or studied yet (a quiz taken counts: its weakest topic belongs on the page)
  const first = docs.data?.length === 0 && chats.data?.length === 0 && dash.data?.cards_total === 0 && dash.data.recent_attempts.length === 0 && !!library.data;
  const hasDocs = !!library.data?.length;

  return (
    <Page bar={null} className="max-[1099px]:pt-5">
      <header className="flex flex-wrap items-baseline gap-x-4 gap-y-0.5">
        <h1 className="title-serif text-[1.8125rem] leading-[2.125rem] max-[1099px]:text-[1.625rem] max-[1099px]:leading-[1.9375rem]">{t(`home.greeting.${greeting(now.getHours())}`)}</h1>
        <p className="text-[0.84375rem] text-muted">{new Intl.DateTimeFormat(i18n.language, { weekday: "long", day: "numeric", month: "long" }).format(now)}</p>
      </header>
      {(!first || hasDocs) && <Ask model={model} onTyping={setTyping} />}
      {first ? <FirstSteps model={model} hasDocs={hasDocs} /> : (
        <div className="mt-7 grid grid-cols-[minmax(0,1fr)_288px] gap-x-10 max-[1099px]:mt-4 max-[1099px]:grid-cols-[minmax(0,1fr)_240px] max-[1099px]:gap-x-6">
          <div className="min-w-0">
            <Recent />
            <section aria-label={t("home.startTitle")} className="mt-6 max-[1099px]:mt-4">
              <SectionHead className="mb-1" title={t("home.startTitle")} />
              <Starts />
            </section>
          </div>
          <Today quiet={typing} />
        </div>
      )}
    </Page>
  );
}

/** The same small desk at the start of every row, for the picture of the thing or, where there is none, its icon.
 *  Smaller in a short window, so that what follows the list stays in sight. */
const Lead = ({ children }: { children: ReactNode }) => <span aria-hidden className="grid aspect-[16/11] w-[68px] place-items-center overflow-hidden rounded-[6px] bg-desk [@media(max-height:700px)]:w-[52px]">{children}</span>;

/** The latest presentations, documents and chats, newest first. */
function Recent() {
  const { t, i18n } = useTranslation(["common", "create"]);
  const docs = useDocuments(), chats = useChats();
  const kind = (d: DocSummary) => (d.kind === "slides" ? t("create:kinds.presentation") : t(`create:docKind.${d.kind}`));
  const rows = [
    ...(docs.data ?? []).map((d) => ({ key: `d${d.id}`, to: `/create/${d.id}`, title: d.title, at: d.updated_at, sub: kind(d), lead: <Lead><span className="w-full"><WorkPicture work={d} /></span></Lead> })),
    ...(chats.data ?? []).map((c) => ({ key: `c${c.id}`, to: `/chat/${c.id}`, title: c.title, at: c.created_at ?? "", sub: t("home.chatRow"), lead: <Lead><MessageSquare className="size-[18px] text-muted" /></Lead> })),
  ].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 5);
  const failed = (docs.isError && !docs.data) || (chats.isError && !chats.data);
  // while one half is tried again, the rows that did load stay
  const retried = docs.errorUpdateCount + chats.errorUpdateCount > 0;
  const loading = (docs.isLoading || chats.isLoading) && !(retried && rows.length > 0);
  const section = useRef<HTMLElement>(null);
  const retry = () => {
    section.current?.focus(); // the button goes away: the keyboard stays here
    for (const q of [docs, chats]) if (q.isError) void q.refetch();
  };
  return (
    <section ref={section} tabIndex={-1} aria-label={t("home.recentTitle")} className="outline-none">
      <SectionHead title={t("home.recentTitle")} />
      {failed && <div className="mb-2"><Failed onRetry={retry}>{t("home.recentFailed")}</Failed></div>}
      {loading ? <Loading label={t("home.recentLoading")} rows={4} />
        : rows.length > 0 ? (
          <List label={t("home.recentTitle")} className="[@media(max-height:700px)]:[&>li>div]:min-h-12 [@media(max-height:700px)]:[&>li>div]:py-1.5">
            {rows.map((r) => <Row key={r.key} to={r.to} title={r.title} lead={r.lead} sub={r.sub} end={<time dateTime={r.at}>{when(r.at, i18n.language)}</time>} />)}
          </List>
        ) : !failed && <p className="border-y border-border px-2 py-4 text-[0.875rem] leading-[1.3125rem] text-muted">{t("home.recentEmpty")}</p>}
    </section>
  );
}

/** The four things that can be started, each a link to the place where it is made. */
function Starts() {
  const { t } = useTranslation();
  return (
    <ul className="-ms-2 flex flex-wrap">
      {STARTS.map(({ to, icon: Icon, label, state }) => (
        <li key={to}>
          <Link to={to} state={state} className="flex h-tool items-center gap-2 rounded-tool px-2 text-[0.84375rem] text-text-2 transition-colors hover:bg-fill hover:text-text max-[1099px]:gap-1.5 max-[1099px]:px-1.5">
            <Icon aria-hidden className="size-4 text-muted" />{t(label)}
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** Nothing has been made yet: the three things to do, in order. The one that is next carries the button. */
function FirstSteps({ model, hasDocs }: { model: Model; hasDocs: boolean }) {
  const { t } = useTranslation(["common", "create"]);
  const navigate = useNavigate();
  const engine = useEngine();
  const ready = !!engine.data && !model.none;
  const next = !hasDocs ? 1 : !ready ? 2 : 3;
  return (
    <section aria-label={t("home.firstTitle")} className="mt-7 max-w-[760px]">
      <SectionHead title={t("home.firstTitle")} />
      <ol className="divide-y divide-border border-y border-border">
        <Step n={1} next={next === 1} done={hasDocs} title={t("home.firstDocs")} body={t("home.firstDocsBody")}>
          <Button variant={next === 1 ? "primary" : "secondary"} onClick={() => navigate("/library")}>{t("home.firstDocsAction")}</Button>
        </Step>
        <Step n={2} next={next === 2} done={ready} title={t("home.firstModel")} body={ready ? t("home.firstModelDone") : model.loading ? t("create:assistant.modelLoading") : t("home.firstModelBody")}>
          {!ready && !model.loading && (model.installed.length ? <ChooseModel model={model} />
            : <Button variant={next === 2 ? "primary" : "secondary"} onClick={() => navigate("/models")}>{t("home.firstModelAction")}</Button>)}
          {model.error && <p role="alert" className="mt-2 text-[0.8125rem] text-danger [overflow-wrap:anywhere]">{t("create:assistant.modelFailed", { error: model.error })}</p>}
        </Step>
        <Step n={3} next={next === 3} title={t("home.startTitle")}>
          <Starts />
        </Step>
      </ol>
    </section>
  );
}

function Step({ n, next, done = false, title, body, children }: { n: number; next: boolean; done?: boolean; title: string; body?: string; children?: ReactNode }) {
  const { t } = useTranslation();
  return (
    <li aria-current={next ? "step" : undefined} className="flex gap-3 py-4">
      <span className={cn("title-serif w-6 shrink-0 text-[1.1875rem] leading-6", next ? "text-brass-ink" : "text-muted")}>
        {done ? <><Check aria-hidden className="mt-1 size-4 text-ok" /><span className="sr-only">{t("home.firstDone")}</span></> : n}
      </span>
      <div className="min-w-0 flex-1">
        <h3 className="font-sans text-[0.90625rem] font-medium leading-6">{title}</h3>
        {body && <p className="text-[0.84375rem] leading-5 text-muted">{body}</p>}
        {!done && <div className="mt-2.5 empty:hidden">{children}</div>}
      </div>
    </li>
  );
}
