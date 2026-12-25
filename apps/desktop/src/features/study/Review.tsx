import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpen, Pencil } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Empty, Failed, Page, PageBar } from "@/components/page";
import { Notice, ToolButton } from "@/components/tools";
import { Button } from "@/components/ui";
import { api, unwrap } from "@/lib/api";
import { cn } from "@/lib/cn";
import { when } from "@/lib/when";
import { isolate } from "@/lib/bidi";
import { EditCard } from "./EditCard";
import { formatInterval, sizeOf } from "./format";
import { sourceLink, useDecks, useNextDue, type DueCard } from "./hooks";

const RATINGS = [{ n: 1, key: "again" }, { n: 2, key: "hard" }, { n: 3, key: "good" }, { n: 4, key: "easy" }] as const;
type Rating = (typeof RATINGS)[number]["n"];
/** A card in the pile. `again`: it was answered a moment ago and comes round again, so the times it came with are no longer true. */
type Pending = DueCard & { again?: boolean };

// In a low window with large text the two largest give way (cqh is the card's height), so the answer fits under the question.
const QUESTION = ["text-[length:min(2.125rem,max(1.5rem,11cqh))] leading-[1.24]", "text-[length:min(1.75rem,max(1.375rem,9cqh))] leading-[1.3]", "text-[1.375rem] leading-[1.45]", "text-[1.125rem] leading-[1.6]"];
const ANSWER = ["text-[1.375rem] leading-[1.5]", "text-[1.1875rem] leading-[1.6]", "text-[1.0625rem] leading-[1.65]"];
const column = "mx-auto w-full max-w-[720px] px-8";
/** What a tall window has more than the page needs. Half goes above the card and half below, and a long card still scrolls up to the bar. */
const AIR = { "--air": "max(0px, (100vh - 808px) / 2)" } as CSSProperties;

/** Cards one at a time: the question, the answer when asked for, and how well it was known, which decides when it returns. */
export function Review() {
  const { deckId = "" } = useParams();
  return <Deck key={deckId} id={deckId} />; // another deck starts afresh
}

/** The page of one deck while there is nothing to answer: the bar with the way back, and the line that shows how far it is. */
function Frame({ name, left, done = 0, children }: { name?: string; left?: ReactNode; /** From 0 to 1. */ done?: number; children: ReactNode }) {
  const { t } = useTranslation("study");
  return (
    <Page flush bar={<PageBar title={name ?? t("tabs.flashcards")} back={{ to: "/study/flashcards", label: t("review.back") }}>{left}</PageBar>}>
      <div role="progressbar" aria-label={t("review.progress")} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(done * 100)} className="-mt-px h-[3px] shrink-0 bg-fill">
        <div className="h-full rounded-e-full bg-brass transition-[width] duration-200" style={{ width: `${done * 100}%` }} />
      </div>
      {children}
    </Page>
  );
}

function Deck({ id }: { id: string }) {
  const { t } = useTranslation("study");
  const navigate = useNavigate(), decks = useDecks();
  const deck = decks.data?.find((d) => d.id === id);
  const [round, setRound] = useState(0);
  // Read once when the page opens: a session works through its own pile, and the next visit asks again.
  const due = useQuery({
    queryKey: ["study", "due", id], staleTime: Infinity, gcTime: 0,
    queryFn: async () => unwrap(await (await api()).GET("/api/v1/decks/{deck_id}/due", { params: { path: { deck_id: id }, query: { limit: 100 } } })) as unknown as DueCard[],
  });
  if (due.data && (deck || decks.isError)) return <Session key={round} id={id} name={deck?.name} cards={due.data} onMore={async () => { await due.refetch(); setRound(round + 1); }} />;
  return (
    <Frame name={deck?.name}>
      <div className={cn(column, "pt-10")}>
        {due.isError ? <Failed onRetry={() => void due.refetch()} />
          : due.data && decks.data ? <Empty title={t("review.gone")} body={t("review.goneBody")} action={<Button variant="secondary" onClick={() => navigate("/study/flashcards")}>{t("review.back")}</Button>} />
          : <div role="status" aria-label={t("review.loading")} className="sd-late space-y-4 pt-24"><i aria-hidden className="block h-8 w-4/5 rounded-tool bg-fill" /><i aria-hidden className="block h-8 w-2/5 rounded-tool bg-fill" /></div>}
      </div>
    </Frame>
  );
}

function Session({ id, name, cards, onMore }: { id: string; name?: string; cards: DueCard[]; onMore: () => Promise<void> }) {
  const { t, i18n } = useTranslation("study");
  const qc = useQueryClient();
  const [pile, setPile] = useState<Pending[]>(cards);
  const [shown, setShown] = useState(false);
  const [editing, setEditing] = useState(false);
  const [turn, setTurn] = useState(0); // cards answered so far, counting the ones that came round again
  const [more, setMore] = useState(0); // cards of this deck that are due and were not in the pile
  const [unsaved, setUnsaved] = useState<Rating | null>(null);
  const [saving, setSaving] = useState(false);
  const busy = useRef(false), sheet = useRef<HTMLDivElement>(null);
  const card = pile[0];

  const rate = useCallback(async (rating: Rating) => {
    if (!card || busy.current) return; // one answer for one card, however fast the keys are
    busy.current = true;
    setSaving(true);
    try {
      const r = unwrap(await (await api()).POST("/api/v1/cards/{card_id}/review", { params: { path: { card_id: card.id } }, body: { rating } })) as { interval_days: number; remaining_due: number };
      // "Again" (and short learning steps) come back within this session
      setPile((p) => [...p.slice(1), ...(r.interval_days < 1 / 24 ? [{ ...card, again: true }] : [])]);
      setMore(r.remaining_due);
      setShown(false);
      setTurn((n) => n + 1);
      setUnsaved(null);
      for (const key of ["dashboard", "decks", "deck"]) void qc.invalidateQueries({ queryKey: ["study", key] });
    } catch { setUnsaved(rating); } finally { busy.current = false; setSaving(false); }
  }, [card, qc]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const at = e.target instanceof HTMLElement ? e.target : null;
      if (!card || e.ctrlKey || e.metaKey || e.altKey || at?.closest("input, textarea, select, [contenteditable=true]") || document.querySelector("[role=dialog], [role=menu]")) return;
      if (e.key === " ") {
        if (shown || at?.closest("button")) return; // it scrolls a long answer, or presses the button in focus
        e.preventDefault();
        setShown(true);
      }
      // the key's place counts too: on some keyboards the row of digits writes other characters
      const n = Number(/^[1-4]$/.test(e.key) ? e.key : /^(?:Digit|Numpad)([1-4])$/.exec(e.code)?.[1]);
      if (shown && n) void rate(n as Rating);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [card, shown, rate]);

  // The keyboard rests on the card, so its keys work and the arrows scroll a long one.
  useEffect(() => { if (!editing) sheet.current?.focus({ preventScroll: true }); }, [turn, shown, editing]);
  const answer = useCallback((el: HTMLElement | null) => el?.scrollIntoView({ block: "nearest" }), []);

  if (!card) return <Finished id={id} name={name} count={cards.length} more={more} onMore={onMore} />;
  const { source } = card;
  return (
    <Frame name={name} done={1 - pile.length / cards.length} left={<>
      <span className="pe-1 text-[0.8125rem] tabular-nums text-muted">{t("review.left", { count: pile.length })}</span>
      <ToolButton icon={Pencil} label={t("review.edit")} showLabel onClick={() => setEditing(true)} />
    </>}>
      {unsaved && <Notice tone="danger" action={<Button size="sm" variant="secondary" onClick={() => void rate(unsaved)}>{t("common:actions.retry")}</Button>}>{t("review.unsaved")}</Notice>}
      <div style={AIR} className="flex min-h-0 flex-1 flex-col">
        <div ref={sheet} tabIndex={-1} aria-live="polite" className="sd-bare min-h-0 flex-1 overflow-y-auto [container-type:size] [scrollbar-gutter:stable_both-edges]">
          <div key={turn} className={cn(column, "pb-6 [overflow-wrap:anywhere]")}>
            <div className="flex min-h-[calc(46cqh+0.54*var(--air))] flex-col justify-end pt-8"><p dir="auto" className={cn("whitespace-pre-line text-balance font-serif", QUESTION[sizeOf(card.front, [90, 200, 420])])}>{card.front}</p></div>
            {shown && <p ref={answer} dir="auto" data-testid="answer" className={cn("sd-rise scroll-mb-4 whitespace-pre-line pt-6 font-serif text-text-2", ANSWER[sizeOf(card.back, [180, 600])])}>{card.back}</p>}
          </div>
        </div>
        <div className={cn(column, "shrink-0 pb-[calc(1.5rem+var(--air))]")}>
          {source && (
            <Link to={sourceLink(source)} title={t("review.source")} className="flex w-fit max-w-full items-center gap-2 rounded-sm text-[0.8125rem] leading-5 text-muted hover:text-text">
              <BookOpen aria-hidden className="size-4 shrink-0 text-brass-ink" /><span dir="auto" className="truncate">{source.title}</span>{source.label && <span dir="auto" className="shrink-0">{source.label}</span>}
            </Link>
          )}
          <div className="mt-4 h-[6.5rem] border-t border-border pt-3.5">{/* in rem: the ratings grow with the text size */}
            {shown ? (
              <>
                <p id="how" className="text-[0.8125rem] leading-[1.125rem] text-muted">{t("review.how")}</p>
                <div role="group" aria-labelledby="how" aria-busy={saving} className="mt-2.5 grid grid-cols-4 gap-2">
                  {RATINGS.map(({ n, key }) => (
                    // the second click of a double click on "Show answer" is not an answer
                    <button key={n} type="button" aria-keyshortcuts={String(n)} onClick={(e) => { if (e.detail < 2) void rate(n); }} className="flex h-14 min-w-0 flex-col justify-center rounded-control bg-fill px-3.5 text-start transition-colors hover:bg-fill-strong">
                      <span className="flex w-full items-baseline justify-between gap-2 text-[0.90625rem] font-medium leading-5"><span className={cn("truncate", n === 1 && "text-danger")}>{t(`review.${key}`)}</span><kbd aria-hidden className="text-[0.78125rem] font-normal text-muted">{n}</kbd></span>
                      {(n === 1 || !card.again) && <span className="w-full truncate text-[0.8125rem] leading-[1.125rem] text-muted">{formatInterval(card.next_days[String(n)] ?? 0, i18n.language)}</span>}
                    </button>
                  ))}
                </div>
              </>
            ) : <Button size="lg" className="mt-0.5 w-full" aria-keyshortcuts="Space" onClick={() => setShown(true)}>{t("review.show")}<kbd aria-hidden className="ms-1 text-[0.78125rem] font-normal opacity-70">{t("review.space")}</kbd></Button>}
          </div>
        </div>
      </div>
      {editing && <EditCard card={card} onClose={() => setEditing(false)} onSaved={(text) => { setPile((p) => p.map((c) => (c.id === card.id ? { ...c, ...text } : c))); setEditing(false); }} />}
    </Frame>
  );
}

/** The end of the pile: what was done, and what is next. */
function Finished({ id, name, count, more, onMore }: { id: string; name?: string; count: number; more: number; onMore: () => Promise<void> }) {
  const { t, i18n } = useTranslation("study");
  const navigate = useNavigate(), returns = useNextDue([id]);
  const next = useDecks().data?.find((d) => d.due > 0 && d.id !== id);
  const left = count > 0 && more > 0, end = useRef<HTMLDivElement>(null);
  useEffect(() => end.current?.focus({ preventScroll: true }), []); // the card that had the keyboard is gone
  return (
    <Frame name={name} done={1}>
      <div ref={end} tabIndex={-1} role="status" className="sd-bare overflow-y-auto pt-[9vh]">
        <Empty
          className="max-w-[58ch]" // room for both buttons side by side in the longer languages
          title={count ? t("review.done", { count }) : t("review.nothing")}
          body={left ? t("review.leftOver", { count: more }) : [returns && t("overview.next", { when: when(returns, i18n.language) }), next && t("review.nextDeck", { name: isolate(next.name), count: next.due })].filter(Boolean).join(" ")}
          action={<>
            {left ? <Button onClick={() => void onMore()}>{t("review.goOn")}</Button> : next && <Button onClick={() => navigate(`/study/review/${next.id}`)}><span dir="auto" className="max-w-[280px] truncate">{t("review.deck", { name: next.name })}</span></Button>}
            <Button variant="secondary" onClick={() => navigate("/study/flashcards")}>{t("review.back")}</Button>
          </>}
        />
      </div>
    </Frame>
  );
}
