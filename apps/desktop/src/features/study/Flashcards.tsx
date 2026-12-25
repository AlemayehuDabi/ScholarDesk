import { useQueryClient } from "@tanstack/react-query";
import { MoreHorizontal, Plus, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate } from "react-router-dom";
import { ToolMenu } from "@/components/Menu";
import { Empty, Failed, List, Loading, Page, Row, useConfirm, Working } from "@/components/page";
import { Notice } from "@/components/tools";
import { Button, SectionHead } from "@/components/ui";
import { api, unwrap } from "@/lib/api";
import { isolate } from "@/lib/bidi";
import { useKept, useKeptJob } from "@/lib/kept";
import { useDecks, type Deck } from "./hooks";
import { FIRST, NewCards, type Order } from "./NewCards";
import { useMaterial } from "./quiz";
import { StudyBar } from "./StudyBar";

/** The decks, each with its review. New cards are asked for in a window and written while the app stays in use. */
export function Flashcards() {
  const { t } = useTranslation("study");
  const navigate = useNavigate(), location = useLocation(), qc = useQueryClient();
  const decks = useDecks(), material = useMaterial();
  const { job, run, stop } = useKeptJob<{ deckId: string }, Order>("cards");
  const [order, setOrder] = useKept("cards:order", FIRST);
  const working = job.status === "running";
  const [asking, setAsking] = useState(!!(location.state as { make?: boolean } | null)?.make && !working); // "Make flashcards" elsewhere opens the window at once
  const [stopped, setStopped] = useState(false);
  const [kept, setKept] = useState<Deck | null>(null); // could not be deleted
  const [ask, question] = useConfirm();
  const list = useRef<HTMLDivElement>(null), news = useRef<HTMLDivElement>(null), gone = useRef<number | null>(null);

  useEffect(() => { if (location.state) navigate(".", { replace: true, state: null }); }, [location.state, navigate]); // coming back here does not open it again
  // Whoever is here when the cards are written goes on to them; whoever went elsewhere finds the deck in the list.
  const before = useRef(job.status);
  useEffect(() => {
    if (before.current === "running") {
      if (job.status === "done" && job.result && !job.stopping) navigate(`/study/review/${job.result.deckId}`);
      if (job.status === "cancelled") setStopped(true);
    }
    before.current = job.status;
  }, [job, navigate]);
  // The keyboard goes on from the news: the button it was on is off while cards are written.
  useEffect(() => { if (working) news.current?.focus({ preventScroll: true }); }, [working]);
  // The row that had it was deleted: its neighbour takes over.
  useEffect(() => {
    if (gone.current === null) return;
    const rows = list.current?.querySelectorAll("li") ?? [];
    (rows[Math.min(gone.current, rows.length - 1)] ?? list.current)?.querySelector("button")?.focus();
    gone.current = null;
  }, [decks.data]);

  const start = async (wanted: Order) => {
    setAsking(false);
    setStopped(false);
    const body = { ...material.toBody(wanted.material), count: wanted.count, name: null, project_id: null, topics: null };
    const end = await run(async () => {
      const asked = (await api()).POST("/api/v1/study/flashcards", { body }).catch(() => { throw new Error(t("create:trouble.noAnswer")); });
      return unwrap(await asked).jobId;
    }, wanted, () => qc.invalidateQueries({ queryKey: ["study"] }));
    if (end.status === "done") setOrder(FIRST); // the next ones start from the beginning
  };
  const erase = async (d: Deck) => {
    setKept(null);
    try {
      unwrap(await (await api()).DELETE("/api/v1/decks/{deck_id}", { params: { path: { deck_id: d.id } } }));
      gone.current = decks.data?.findIndex((x) => x.id === d.id) ?? null;
      qc.setQueryData<Deck[]>(["study", "decks"], (all) => all?.filter((x) => x.id !== d.id));
      void qc.invalidateQueries({ queryKey: ["study"] });
    } catch { setKept(d); }
  };
  const remove = async (d: Deck) => {
    if (await ask({ title: t("flashcards.deleteTitle", { name: isolate(d.name) }), body: t("flashcards.deleteBody", { count: d.total }), action: t("flashcards.delete"), danger: true })) await erase(d);
  };

  const [n, total] = job.at;
  const step = job.stopping ? t("flashcards.stopping") : total ? t("flashcards.part", { n, total }) : t("flashcards.generating");
  const create = <Button disabled={working} onClick={() => setAsking(true)}><Plus aria-hidden />{t("flashcards.new")}</Button>;
  const none = decks.data?.length === 0 && !working;
  return (
    <Page bar={<StudyBar>{!none && create}</StudyBar>}>
      <div ref={news} tabIndex={-1} className="sd-bare mb-8 space-y-3 empty:hidden">
        {working ? <Working label={step} value={job.progress} onStop={job.stopping ? undefined : () => { void stop(); news.current?.focus(); }} />
          : job.status === "error" ? <Failed onRetry={job.about ? () => void start(job.about!) : undefined}>{t("flashcards.failed")} {job.error}</Failed>
          : stopped ? <div className="overflow-hidden rounded-[10px]"><Notice>{t("flashcards.stopped")}</Notice></div> : null}
        {kept && <Failed onRetry={() => void erase(kept)}>{t("flashcards.deleteFailed", { name: isolate(kept.name) })}</Failed>}
      </div>
      <div ref={list}>
        {decks.isError && !decks.data ? <Failed onRetry={() => void decks.refetch()} />
          : !decks.data ? <Loading label={t("flashcards.loading")} className="mt-11" />
          : none ? material.bare
            ? <Empty title={t("flashcards.none")} body={t(material.busy ? "scope.busy" : "overview.firstNoDocs")} action={<Button variant={material.busy ? "secondary" : "primary"} onClick={() => navigate("/library")}>{t("scope.openLibrary")}</Button>} />
            : <Empty title={t("flashcards.none")} body={t("flashcards.noneBody")} action={create} />
          : decks.data.length > 0 && (
            <section aria-label={t("flashcards.decks")}>
              <SectionHead title={t("flashcards.decks")} />
              <List label={t("flashcards.decks")}>{decks.data.map((d) => <Line key={d.id} deck={d} onDelete={() => void remove(d)} />)}</List>
            </section>
          )}
      </div>
      {asking && <NewCards order={order} onChange={setOrder} onMake={(wanted) => void start(wanted)} onClose={() => setAsking(false)} />}
      {question}
    </Page>
  );
}

/** One deck. The whole row is its Review button; a deck with nothing due can still be opened, it says when the next card comes. */
function Line({ deck: d, onDelete }: { deck: Deck; onDelete: () => void }) {
  const { t } = useTranslation("study");
  const navigate = useNavigate();
  return (
    <Row title={d.name} sub={t("flashcards.cards", { count: d.total })} className="hover:bg-fill" end={
      <span className="flex items-center gap-4">
        <span className={d.due ? "font-medium text-text" : ""}>{d.due ? t("flashcards.due", { count: d.due }) : t("flashcards.noneDue")}</span>
        <Button size="sm" variant={d.due ? "secondary" : "ghost"} aria-label={`${t("flashcards.review")}: ${d.name}`} title={d.name} className="after:absolute after:inset-0" onClick={() => navigate(`/study/review/${d.id}`)}>{t("flashcards.review")}</Button>
      </span>
    }>
      <ToolMenu icon={MoreHorizontal} label={t("flashcards.more", { name: d.name })} align="end" items={[{ key: "delete", label: t("flashcards.delete"), icon: Trash2, danger: true, onSelect: onDelete }]} />
    </Row>
  );
}
