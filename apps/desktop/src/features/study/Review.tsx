import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useParams } from "react-router-dom";
import { Button, Card } from "@/components/ui";
import { api, unwrap } from "@/lib/api";
import { formatInterval } from "./format";
import { sourceLink, type DueCard } from "./hooks";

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

  if (queue === null) return <p role="status">…</p>;
  if (!card) {
    return (
      <Card className="py-12 text-center" role="status">
        <h2 className="text-xl font-semibold">{t("review.done")}</h2>
        <p className="mb-4 text-muted">{t("review.doneBody")}</p>
        <Link to="/study/flashcards"><Button variant="secondary">{t("review.back")}</Button></Link>
      </Card>
    );
  }
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="flex items-center justify-between text-sm text-muted">
        <Link to="/study/flashcards" className="underline">{t("review.back")}</Link>
        <span aria-live="polite">{t("review.left", { count: queue.length })}</span>
      </div>
      <Card className="min-h-56 space-y-4 p-8">
        {editing ? (
          <div className="space-y-3">
            <label className="block text-sm"><span className="mb-1 block font-medium">{t("review.front")}</span><textarea value={draft.front} onChange={(e) => setDraft({ ...draft, front: e.target.value })} className="w-full rounded border border-border bg-bg p-2" /></label>
            <label className="block text-sm"><span className="mb-1 block font-medium">{t("review.back2")}</span><textarea value={draft.back} onChange={(e) => setDraft({ ...draft, back: e.target.value })} className="w-full rounded border border-border bg-bg p-2" /></label>
            <div className="flex gap-2"><Button onClick={() => void save()}>{t("review.save")}</Button><Button variant="secondary" onClick={() => setEditing(false)}>{t("review.cancel")}</Button></div>
          </div>
        ) : (
          <>
            <div><div className="mb-1 text-xs uppercase text-muted">{t("review.question")}</div><p className="text-lg">{card.front}</p></div>
            {revealed && <div className="border-t border-border pt-4"><div className="mb-1 text-xs uppercase text-muted">{t("review.answer")}</div><p className="text-lg" data-testid="answer">{card.back}</p></div>}
            <div className="flex gap-3 text-xs text-muted">
              {card.source && <Link to={sourceLink(card.source)} className="underline">{t("review.source")} · {card.source.title}{card.source.label ? ` · ${card.source.label}` : ""}</Link>}
              <button type="button" className="underline" onClick={() => { setDraft({ front: card.front, back: card.back }); setEditing(true); }}>{t("review.edit")}</button>
            </div>
          </>
        )}
      </Card>
      {!editing && (revealed ? (
        <div className="grid grid-cols-4 gap-2">
          {RATINGS.map((r) => (
            <Button key={r.n} variant={r.n === 3 ? "primary" : "secondary"} className="flex-col py-3" onClick={() => void rate(r.n)} aria-keyshortcuts={String(r.n)}>
              <span>{t(`review.${r.key}`)}</span>
              <span className="text-xs opacity-70">{formatInterval(card.next_days[String(r.n)] ?? 0, i18n.language)}</span>
            </Button>
          ))}
        </div>
      ) : (
        <Button className="w-full py-3" onClick={() => setRevealed(true)} aria-keyshortcuts="Space">{t("review.show")}</Button>
      ))}
      <p className="text-center text-xs text-muted">{t("review.keys")} · {reviewed}</p>
    </div>
  );
}
