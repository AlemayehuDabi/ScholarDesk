import { useQuery } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { inputClass } from "@/components/fields";
import { Failed, List, Loading, Window } from "@/components/page";
import { Button } from "@/components/ui";
import { api, unwrap } from "@/lib/api";
import { cn } from "@/lib/cn";
import { packName, type InstalledPack } from "./hooks";

interface Article { title: string; sections: { heading: string; text: string }[] }

/** Look something up in an installed pack: search its titles and read the article (plain text). */
export function BrowseDialog({ pack, initialPath, onClose }: { pack: InstalledPack; initialPath?: string | null; onClose: () => void }) {
  const { t } = useTranslation(["packs", "common"]);
  const [q, setQ] = useState(""), [submitted, setSubmitted] = useState("");
  const [path, setPath] = useState<string | null>(initialPath ?? null);
  const body = useRef<HTMLDivElement>(null), heading = useRef<HTMLHeadingElement>(null), cameFrom = useRef<string | null>(null);
  const searching = submitted.length > 1;
  // the catalogue's packs and Wikipedia files brought on a stick; another pack is not said to be Wikipedia's
  const wikipedia = !pack.id.startsWith("local-") || /^wikipedia_/i.test(pack.filename);
  const results = useQuery({
    queryKey: ["pack-search", pack.id, submitted], enabled: searching, retry: false,
    queryFn: async () => unwrap(await (await api()).GET("/api/v1/packs/{pack_id}/search", { params: { path: { pack_id: pack.id }, query: { q: submitted, limit: 8 } } })) as unknown as { path: string; title: string }[],
  });
  const article = useQuery({
    queryKey: ["pack-article", pack.id, path], enabled: !!path, retry: false,
    queryFn: async () => unwrap(await (await api()).GET("/api/v1/packs/{pack_id}/article", { params: { path: { pack_id: pack.id }, query: { path: path! } } })) as unknown as Article,
  });

  // an article opens at its top, with the keyboard on its name; going back returns it to the result it came from
  const title = path ? article.data?.title : undefined;
  useEffect(() => { if (title) { body.current?.scrollTo?.(0, 0); heading.current?.focus({ preventScroll: true }); } }, [title]);
  useEffect(() => {
    if (path || !cameFrom.current) return;
    body.current?.querySelector<HTMLElement>(`[data-path="${CSS.escape(cameFrom.current)}"]`)?.focus();
    cameFrom.current = null;
  }, [path]);

  return (
    <Window title={packName(pack, t)} onClose={onClose} width="min(760px,100%)" className="flex h-[min(640px,calc(100vh-120px))] flex-col overflow-hidden p-0">
      <form role="search" className="flex shrink-0 gap-2 border-b border-border px-5 py-3" onSubmit={(e) => { e.preventDefault(); setPath(null); setSubmitted(q.trim()); }}>
        <input aria-label={t("search")} dir="auto" autoComplete="off" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("searchPlaceholder")} className={cn(inputClass, "flex-1")} />
        <Button type="submit" className="h-9" disabled={q.trim().length < 2}>{t("searchRun")}</Button>
      </form>
      <div ref={body} className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
        {path ? (
          <>
            {searching && (
              <Button size="sm" variant="ghost" className="-ms-3 mb-2" onClick={() => setPath(null)}><ArrowLeft aria-hidden className="rtl:scale-x-[-1]" />{t("back")}</Button>
            )}
            {article.isError ? <Failed onRetry={() => void article.refetch()}>{t("articleError")}</Failed>
              : !article.data ? <Loading label={t("loading")} rows={3} />
              : (
                <article className="mx-auto max-w-[68ch] space-y-4 pb-2">
                  <h3 ref={heading} tabIndex={-1} dir="auto" className="title-serif text-[1.625rem] leading-8 outline-none [overflow-wrap:anywhere]">{article.data.title}</h3>
                  {article.data.sections.map((s, i) => (
                    <section key={i}>
                      {s.heading && <h4 dir="auto" className="title-serif mb-1.5 text-[1.1875rem] leading-7">{s.heading}</h4>}
                      <p dir="auto" className="read whitespace-pre-wrap text-[1.03125rem] [overflow-wrap:anywhere]">{s.text}</p>
                    </section>
                  ))}
                  {wikipedia && <p className="border-t border-border pt-3 text-[0.78125rem] text-muted">{t("attribution")}</p>}
                </article>
              )}
          </>
        ) : !searching ? <p className="py-10 text-center text-[0.875rem] text-muted">{t("searchHint")}</p>
          : results.isError ? <Failed onRetry={() => void results.refetch()} />
          : !results.data ? <Loading label={t("loading")} rows={3} />
          : results.data.length === 0 ? <p role="status" className="py-10 text-center text-[0.875rem] text-muted [overflow-wrap:anywhere]">{t("noResults", { q: submitted })}</p>
          : (
            <List label={t("back")}>
              {results.data.map((r) => (
                <li key={r.path}>
                  <button type="button" data-path={r.path} className="block min-h-11 w-full px-2 py-2.5 text-start text-[0.90625rem] font-medium outline-offset-[-2px] [overflow-wrap:anywhere] hover:bg-fill" onClick={() => { cameFrom.current = r.path; setPath(r.path); }}><bdi>{r.title}</bdi></button>
                </li>
              ))}
            </List>
          )}
      </div>
    </Window>
  );
}
