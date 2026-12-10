import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui";
import { api, unwrap } from "@/lib/api";
import type { InstalledPack } from "./PacksPage";

interface Article { title: string; sections: { heading: string; text: string }[] }

/** Look something up in an installed pack: search its titles and read the article (plain text). */
export function BrowseDialog({ pack, initialPath, onClose }: { pack: InstalledPack; initialPath?: string | null; onClose: () => void }) {
  const { t } = useTranslation("packs");
  const [q, setQ] = useState("");
  const [submitted, setSubmitted] = useState("");
  const [path, setPath] = useState<string | null>(initialPath ?? null);
  const results = useQuery({
    queryKey: ["pack-search", pack.id, submitted], enabled: submitted.length > 1,
    queryFn: async () => unwrap(await (await api()).GET("/api/v1/packs/{pack_id}/search", { params: { path: { pack_id: pack.id }, query: { q: submitted, limit: 8 } } })) as unknown as { path: string; title: string }[],
  });
  const article = useQuery({
    queryKey: ["pack-article", pack.id, path], enabled: !!path,
    queryFn: async () => unwrap(await (await api()).GET("/api/v1/packs/{pack_id}/article", { params: { path: { pack_id: pack.id }, query: { path: path! } } })) as unknown as Article,
  });
  return (
    <div role="dialog" aria-modal="true" aria-label={t("browseTitle", { name: pack.title })} className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="flex max-h-full w-full max-w-3xl flex-col gap-3 overflow-hidden rounded-xl border border-border bg-surface p-5 shadow-xl">
        <div className="flex items-center gap-2"><h2 className="me-auto text-lg font-semibold">{pack.title}</h2><Button variant="ghost" onClick={onClose}>{t("close")}</Button></div>
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); setPath(null); setSubmitted(q.trim()); }}>
          <input aria-label={t("search")} value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("searchPlaceholder")} className="flex-1 rounded-md border border-border bg-bg px-3 py-2" />
          <Button type="submit" disabled={q.trim().length < 2}>{t("searchRun")}</Button>
        </form>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto">
          {!path && results.data && (results.data.length === 0 ? <p role="status" className="text-sm text-muted">{t("noResults")}</p> : (
            <ul className="space-y-1">{results.data.map((r) => <li key={r.path}><button type="button" className="w-full rounded px-2 py-1.5 text-start text-accent hover:bg-surface-2" onClick={() => setPath(r.path)}>{r.title}</button></li>)}</ul>
          ))}
          {path && article.isError && <p role="alert" className="text-sm text-danger">{t("articleError")}</p>}
          {path && article.data && (
            <article className="space-y-3">
              <Button size="sm" variant="ghost" onClick={() => setPath(null)}>← {t("back")}</Button>
              <h3 className="text-xl font-semibold">{article.data.title}</h3>
              {article.data.sections.map((s, i) => <section key={i}>{s.heading && <h4 className="mb-1 font-semibold">{s.heading}</h4>}<p className="whitespace-pre-wrap text-sm leading-relaxed">{s.text}</p></section>)}
              <p className="text-xs text-muted">{t("attribution")}</p>
            </article>
          )}
        </div>
      </div>
    </div>
  );
}
