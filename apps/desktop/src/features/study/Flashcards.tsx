import { useQueryClient } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate } from "react-router-dom";
import { NumberField } from "@/components/NumberField";
import { Badge, Button, Card, ProgressBar, SectionHead } from "@/components/ui";
import { cn } from "@/lib/cn";
import { api, unwrap } from "@/lib/api";
import { useJob } from "@/lib/jobs";
import { useDecks, useScopeOptions } from "./hooks";
import { ScopePicker } from "./ScopePicker";

export function Flashcards() {
  const { t } = useTranslation("study");
  const navigate = useNavigate();
  const qc = useQueryClient();
  const decks = useDecks();
  const scope = useScopeOptions();
  const [scopeKey, setScopeKey] = useState("all");
  const [count, setCount] = useState(20);
  const job = useJob();
  const working = job.state.status === "running";

  const generate = async () => {
    const final = await job.run(async () => unwrap(await (await api()).POST("/api/v1/study/flashcards", { body: { ...scope.toBody(scopeKey), count, name: null, project_id: null, topics: null } })).jobId);
    await qc.invalidateQueries({ queryKey: ["study"] });
    const id = (final.result as { deckId?: string } | null)?.deckId;
    if (final.status === "done" && id) navigate(`/study/review/${id}`);
  };
  const remove = async (id: string) => {
    if (!window.confirm(t("flashcards.confirmDelete"))) return;
    await (await api()).DELETE("/api/v1/decks/{deck_id}", { params: { path: { deck_id: id } } });
    void qc.invalidateQueries({ queryKey: ["study"] });
  };

  return (
    <div className="space-y-9">
      <Card className="space-y-4 p-6">
        <h2 className="title-serif text-[1.3rem]">{t("flashcards.generate")}</h2>
        {scope.loaded && !scope.hasDocs ? <p className="text-sm text-muted">{t("scope.none")} <Link to="/library" className="text-accent underline">{t("nav.library", { ns: "common" })}</Link></p> : (
          <div className="grid gap-3 sm:grid-cols-[1fr_8rem_auto] sm:items-end">
            <ScopePicker value={scopeKey} onChange={setScopeKey} options={scope} />
            <label className="block text-sm"><span className="mb-1.5 block font-medium text-text-2">{t("flashcards.count")}</span><NumberField label={t("flashcards.count")} value={count} onChange={setCount} min={1} max={80} className="h-9 rounded-lg border-border-strong px-3 py-0" /></label>
            <Button onClick={() => void generate()} disabled={working || !scope.hasDocs}>{working ? t("flashcards.generating") : t("flashcards.make")}</Button>
          </div>
        )}
        {working && <div role="status" aria-live="polite"><div className="mb-1.5 text-[13px] text-muted">{job.state.message || t("flashcards.generating")}</div><ProgressBar value={job.state.progress} label={t("flashcards.generating")} /></div>}
        {job.state.status === "error" && <p role="alert" className="text-sm text-danger">{job.state.error}</p>}
      </Card>

      <section aria-label={t("flashcards.decks")}>
        <SectionHead title={t("flashcards.decks")} />
        {decks.data?.length === 0 && <p className="text-sm text-muted">{t("flashcards.noDecks")}</p>}
        <ul className={cn("overflow-hidden rounded-xl border border-border bg-surface", !decks.data?.length && "hidden")}>
          {decks.data?.map((d) => (
            <li key={d.id} className="border-t border-border first:border-t-0">
              <div className="flex items-center gap-3.5 px-[18px] py-3">
                <div className="min-w-0 flex-1"><div className="truncate font-medium">{d.name}</div><div className="text-[13px] text-muted">{t("flashcards.cards", { count: d.total })}</div></div>
                {d.due > 0 && <Badge tone="brass">{t("flashcards.due", { count: d.due })}</Badge>}
                <Link to={`/study/review/${d.id}`}><Button size="sm" variant={d.due ? "primary" : "secondary"}>{t("flashcards.review")}</Button></Link>
                <Button size="icon" variant="ghost" aria-label={`${t("flashcards.delete")}: ${d.name}`} onClick={() => void remove(d.id)}><Trash2 className="size-4" /></Button>
              </div>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
