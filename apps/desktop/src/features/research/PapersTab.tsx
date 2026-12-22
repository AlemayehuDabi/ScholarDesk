import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { WifiOff } from "lucide-react";
import { Button } from "@/components/ui";
import { api, unwrap } from "@/lib/api";
import { useOnlineStatus } from "./hooks";
import { PaperCard } from "./PaperCard";
import type { Paper, SearchResult } from "./types";

/** Optional online search. Only the search words leave the computer; documents never do. */
export function PapersTab() {
  const { t } = useTranslation("research");
  const qc = useQueryClient();
  const status = useOnlineStatus();
  const [query, setQuery] = useState("");
  const [doi, setDoi] = useState("");
  const [off, setOff] = useState<Set<string>>(new Set());
  const [queued, setQueued] = useState(false);
  const search = useMutation({
    mutationFn: async () => unwrap(await (await api()).POST("/api/v1/online/search", { body: { query: query.trim(), providers: (status.data?.providers ?? []).map((p) => p.key).filter((k) => !off.has(k)), limit: 10 } })) as unknown as SearchResult,
  });
  const lookup = useMutation({
    mutationFn: async () => {
      const res = await (await api()).POST("/api/v1/online/lookup", { body: { doi: doi.trim(), title: null } });
      if (res.error !== undefined) throw new Error(res.response.status === 404 ? t("papers.notFound") : String((res.error as { detail?: unknown }).detail ?? ""));
      return (res.data as unknown as { paper: Paper; csl: Record<string, unknown> });
    },
  });
  const later = async () => {
    await (await api()).POST("/api/v1/online/queue", { body: { kind: "search", payload: { query: query.trim(), providers: null, limit: 10 } } });
    setQueued(true);
    void qc.invalidateQueries({ queryKey: ["online-queue"] });
  };

  if (!status.data) return <p role="status" className="text-sm text-muted">…</p>;
  if (!status.data.enabled) {
    return (
      <section aria-label={t("papers.offTitle")} className="flex items-start gap-3.5 rounded-card bg-quiet p-5">
        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-surface-2 text-text-2"><WifiOff className="size-4" aria-hidden /></span>
        <div className="space-y-1">
          <h2 className="font-semibold">{t("papers.offTitle")}</h2>
          <p className="text-sm text-muted">{t("papers.offBody")}</p>
          <Link to="/settings" className="inline-block pt-1 text-sm font-medium text-accent underline">{t("papers.goSettings")}</Link>
        </div>
      </section>
    );
  }
  const toggle = (k: string) => setOff((p) => { const n = new Set(p); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  return (
    <div className="space-y-5">
      <p className="rounded-lg border border-brass-rule bg-brass-wash px-3.5 py-2.5 text-sm text-brass-ink">{t("papers.privacy")}</p>
      <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); setQueued(false); if (query.trim().length >= 2) search.mutate(); }}>
        <div className="flex gap-2">
          <input aria-label={t("papers.search")} value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("papers.placeholder")} className="h-9 flex-1 rounded-control border border-border-strong bg-surface px-3" />
          <Button type="submit" disabled={query.trim().length < 2 || search.isPending}>{search.isPending ? t("papers.searching") : t("papers.run")}</Button>
        </div>
        <div role="group" aria-label={t("papers.providers")} className="flex flex-wrap gap-3 text-sm">
          {status.data.providers.map((p) => <label key={p.key} className="flex items-center gap-1"><input type="checkbox" checked={!off.has(p.key)} onChange={() => toggle(p.key)} />{p.label}</label>)}
        </div>
      </form>
      {search.isError && (
        <div role="alert" className="space-y-1 text-sm text-danger"><p>{t("papers.failed")}</p>
          <Button size="sm" variant="secondary" disabled={queued} onClick={() => void later()}>{queued ? t("papers.searchQueued") : t("papers.searchLater")}</Button></div>
      )}
      {search.data && (
        <section aria-label={t("papers.results")} className="space-y-3">
          {search.data.offline && (
            <div role="alert" className="space-y-1 text-sm text-danger"><p>{t("papers.failed")}</p>
              <Button size="sm" variant="secondary" disabled={queued} onClick={() => void later()}>{queued ? t("papers.searchQueued") : t("papers.searchLater")}</Button></div>
          )}
          {Object.values(search.data.errors).map((e) => <p key={e} role="note" className="text-sm text-muted">{e}</p>)}
          {search.data.papers.length === 0 && !search.data.offline ? <p className="text-sm text-muted">{t("papers.none")}</p>
            : search.data.papers.length > 0 && <ul className="space-y-3">{search.data.papers.map((p) => <PaperCard key={p.id} paper={p} />)}</ul>}
        </section>
      )}
      <section aria-label={t("papers.lookup")} className="space-y-2 border-t border-border pt-5">
        <h2 className="text-sm font-semibold">{t("papers.lookup")}</h2>
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (doi.trim()) lookup.mutate(); }}>
          <input aria-label={t("papers.doi")} value={doi} onChange={(e) => setDoi(e.target.value)} placeholder="10.1000/xyz123" className="h-9 flex-1 rounded-control border border-border-strong bg-surface px-3" dir="ltr" />
          <Button type="submit" variant="secondary" disabled={!doi.trim() || lookup.isPending}>{t("papers.lookupRun")}</Button>
        </form>
        {lookup.isError && <p role="alert" className="text-sm text-danger">{(lookup.error as Error).message}</p>}
        {lookup.data && <ul><PaperCard paper={{ ...lookup.data.paper, csl: lookup.data.csl }} /></ul>}
      </section>
    </div>
  );
}
