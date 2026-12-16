import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpen, Check, Pencil, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useParams } from "react-router-dom";
import { Button } from "@/components/ui";
import { cn } from "@/lib/cn";
import { api, unwrap } from "@/lib/api";
import { formatInterval } from "./format";
import { sourceLink, type DueCard } from "./hooks";

const RATING_BAR: Record<number, string> = { 1: "before:bg-danger", 2: "before:bg-brass", 3: "before:bg-accent", 4: "before:bg-ok" };
const RATINGS = [
  { n: 1, key: "again" }, { n: 2, key: "hard" }, { n: 3, key: "good" }, { n: 4, key: "easy" },
] as const;

/** One card at a time. Space reveals the answer, 1-4 rate it (Again/Hard/Good/Easy); FSRS decides when it returns. */
export function Review() {
  const { t, i18n } = useTranslation("study");
  const { deckId = "" } = useParams();
  const qc = useQueryClient();
  const [queue, setQueue] = useState<DueCard[] | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState({ front: "", back: "" });
  const [reviewed, setReviewed] = useState(0);

  useQuery({
    queryKey: ["study", "due", deckId], staleTime: Infinity,
    queryFn: async () => {
      const due = unwrap(await (await api()).GET("/api/v1/decks/{deck_id}/due", { params: { path: { deck_id: deckId }, query: { limit: 100 } } })) as unknown as DueCard[];
      setQueue(due);
      return due;
    },
  });
  const card = queue?.[0] ?? null;

  const rate = useCallback(async (rating: 1 | 2 | 3 | 4) => {
    if (!card) return;
    const r = unwrap(await (await api()).POST("/api/v1/cards/{card_id}/review", { params: { path: { card_id: card.id } }, body: { rating } })) as { interval_days: number };
    setReviewed((n) => n + 1);
    setRevealed(false);
    // "Again" (and short learning steps) come back within this session
    setQueue((q) => {
      const rest = (q ?? []).slice(1);
      return r.interval_days < 1 / 24 ? [...rest, { ...card, next_days: card.next_days }] : rest;
    });
    void qc.invalidateQueries({ queryKey: ["study", "dashboard"] });
    void qc.invalidateQueries({ queryKey: ["study", "decks"] });
  }, [card, qc]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (editing || !card || (e.target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName))) return;
      if (e.key === " ") { e.preventDefault(); setRevealed(true); }
      else if (revealed && ["1", "2", "3", "4"].includes(e.key)) void rate(Number(e.key) as 1 | 2 | 3 | 4);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [card, revealed, editing, rate]);

  const save = async () => {
    if (!card) return;
    await (await api()).PUT("/api/v1/cards/{card_id}", { params: { path: { card_id: card.id } }, body: draft });
    setQueue((q) => (q ?? []).map((c) => (c.id === card.id ? { ...c, ...draft } : c)));
    setEditing(false);
  };

  if (queue === null) return <p role="status" className="text-muted">…</p>;
  if (!card) {
    return (
      <div className="mx-auto max-w-xl rounded-2xl border border-border bg-surface px-8 py-14 text-center" role="status">
        <span className="mx-auto mb-4 grid size-11 place-items-center rounded-full bg-ok-wash text-ok"><Check className="size-5" aria-hidden /></span>
        <h2 className="title-serif text-[1.6rem]">{t("review.done")}</h2>
        <p className="mb-6 mt-1.5 text-muted">{t("review.doneBody")}</p>
        <Link to="/study/flashcards"><Button variant="secondary">{t("review.back")}</Button></Link>
      </div>
    );
  }
  return (
    <div className="mx-auto max-w-[720px] space-y-5 pt-2">
      <div className="flex items-center justify-between text-sm text-muted">
        <Link to="/study/flashcards" className="inline-flex items-center gap-1.5 rounded-md hover:text-text"><X className="size-4" aria-hidden />{t("review.back")}</Link>
        <span aria-live="polite" className="tabular-nums">{t("review.left", { count: queue.length })}</span>
      </div>
      <div className="relative">
        <span aria-hidden className="absolute inset-x-3 -bottom-1.5 h-4 rounded-b-2xl border border-t-0 border-border bg-surface/70" />
        <div className="relative min-h-60 space-y-5 rounded-2xl border border-border bg-surface px-9 py-8 shadow-raised">
          {editing ? (
            <div className="space-y-3">
              <label className="block text-sm"><span className="mb-1.5 block font-medium text-text-2">{t("review.front")}</span><textarea value={draft.front} onChange={(e) => setDraft({ ...draft, front: e.target.value })} className="read w-full rounded-lg border border-border-strong bg-surface p-3 text-[1.1rem]" /></label>
              <label className="block text-sm"><span className="mb-1.5 block font-medium text-text-2">{t("review.back2")}</span><textarea value={draft.back} onChange={(e) => setDraft({ ...draft, back: e.target.value })} className="read w-full rounded-lg border border-border-strong bg-surface p-3 text-[1.1rem]" /></label>
              <div className="flex gap-2"><Button onClick={() => void save()}>{t("review.save")}</Button><Button variant="secondary" onClick={() => setEditing(false)}>{t("review.cancel")}</Button></div>
            </div>
          ) : (
            <>
              <div><div className="mb-2 text-[13px] font-medium text-muted">{t("review.question")}</div><p className="read text-[1.6rem] leading-[1.3]" dir="auto">{card.front}</p></div>
              {revealed && <div className="border-t border-border pt-5"><div className="mb-2 text-[13px] font-medium text-muted">{t("review.answer")}</div><p className="read text-[1.25rem]" dir="auto" data-testid="answer">{card.back}</p></div>}
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[13px] text-muted">
                {card.source && <Link to={sourceLink(card.source)} className="inline-flex items-center gap-1.5 rounded-md border border-brass-rule bg-brass-wash px-2 py-0.5 font-medium text-brass-ink hover:border-brass"><BookOpen className="size-3.5" aria-hidden />{t("review.source")} · {card.source.title}{card.source.label ? ` · ${card.source.label}` : ""}</Link>}
                <button type="button" className="ms-auto inline-flex items-center gap-1.5 rounded-md hover:text-text" onClick={() => { setDraft({ front: card.front, back: card.back }); setEditing(true); }}><Pencil className="size-3.5" aria-hidden />{t("review.edit")}</button>
              </div>
            </>
          )}
        </div>
      </div>
      {!editing && (revealed ? (
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          {RATINGS.map((r) => (
            <button key={r.n} type="button" onClick={() => void rate(r.n)} aria-keyshortcuts={String(r.n)}
              className={cn("relative flex flex-col items-start gap-0.5 overflow-hidden rounded-xl border border-border-strong bg-surface px-3.5 pb-2.5 pt-3 text-start transition-colors hover:bg-surface-2 before:absolute before:inset-x-0 before:top-0 before:h-[3px]", RATING_BAR[r.n])}>
              <span className="flex w-full items-center justify-between font-medium"><span>{t(`review.${r.key}`)}</span><kbd className="rounded border border-border px-1.5 py-px text-[11px] font-normal text-muted" aria-hidden>{r.n}</kbd></span>
              <span className="text-[13px] text-muted">{formatInterval(card.next_days[String(r.n)] ?? 0, i18n.language)}</span>
            </button>
          ))}
        </div>
      ) : (
        <Button size="lg" className="w-full" onClick={() => setRevealed(true)} aria-keyshortcuts="Space">{t("review.show")}</Button>
      ))}
      <p className="text-center text-[13px] text-muted">{t("review.keys")} · {reviewed}</p>
    </div>
  );
}
