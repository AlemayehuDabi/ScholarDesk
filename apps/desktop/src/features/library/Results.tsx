import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { FileGlyph } from "@/components/FileGlyph";
import { Empty, Failed, Loading } from "@/components/page";
import { Button } from "@/components/ui";
import { cn } from "@/lib/cn";
import { isolate } from "@/lib/bidi";
import { useDocs, useSearch, type Collection, type SearchHit } from "./hooks";
import { excerpt, headingOf, holds, marks, wordsOf } from "./text";

const Marked = ({ text, words }: { text: string; words: string[] }) => <>{marks(text, words).map((p, i) => (p.hit ? <mark key={i} className="rounded-[3px] bg-brass-wash px-px text-text shadow-[inset_0_-2px_0_var(--brass-rule)] dark:bg-brass-rule dark:shadow-none">{p.text}</mark> : p.text))}</>;

/** One passage: where it stands, then its text with the words marked. All of it opens the reader at that very place. */
function Passage({ h, words }: { h: SearchHit; words: string[] }) {
  const { t } = useTranslation("library");
  const n = h.slide ?? h.page, heading = headingOf(h.heading, h.title);
  return (
    <Link to={`/reader/${h.docId}?${new URLSearchParams({ ...(n ? { page: String(n) } : {}), hl: h.chunkId })}`} className="-mx-2 block rounded-tool px-2 py-1.5 transition-colors hover:bg-fill">
      {(!!n || heading) && <span className="flex min-w-0 gap-2.5 text-[0.8125rem] leading-[1.125rem]">
        {!!n && <span className="shrink-0 tabular-nums text-brass-ink">{t(h.slide != null ? "slide" : "page", { n })}</span>}
        {heading && <span dir="auto" className="min-w-0 truncate text-muted"><Marked text={heading} words={words} /></span>}
      </span>}
      {/* its own reading direction, the page's side: an English passage in an Arabic page stays under its page number.
          Only the extra lines are clipped: there, the clamp's "…" hangs past the end of the line and would be lost. */}
      <span dir="auto" className="read mt-0.5 line-clamp-3 w-full max-w-[92ch] overflow-x-visible! overflow-y-clip! whitespace-pre-line text-[0.9375rem] leading-6 text-text [text-align:-webkit-match-parent]"><Marked text={excerpt(h, words)} words={words} /></span>
    </Link>
  );
}

/** Passages by document: the one with the best passage first, each document named once. */
function Hits({ label, hits, words }: { label: string; hits: SearchHit[]; words: string[] }) {
  const files = new Map(useDocs(null).data?.map((d) => [d.id, d.original_name ?? ""]));
  const docs = new Map<string, SearchHit[]>();
  for (const h of hits) docs.set(h.docId, [...(docs.get(h.docId) ?? []), h]);
  return (
    <ul aria-label={label} className="divide-y divide-border border-y border-border">
      {[...docs].map(([id, of]) => (
        <li key={id} className="flex gap-3.5 px-2 pb-2.5 pt-3">
          <FileGlyph name={files.get(id) ?? ""} />
          <div className="min-w-0 flex-1">
            <h3 className="font-sans text-[0.90625rem] font-medium leading-5"><Link to={`/reader/${id}`} dir="auto" title={of[0]!.title} className="block w-fit max-w-full truncate hover:underline hover:decoration-brass hover:underline-offset-[3px]"><Marked text={of[0]!.title} words={words} /></Link></h3>
            <ul className="mt-1">{of.map((h) => <li key={h.chunkId}><Passage h={h} words={words} /></li>)}</ul>
          </div>
        </li>
      ))}
    </ul>
  );
}

/** What was found for a question. The search always answers with its nearest passages, so what holds the words comes
 *  first, the rest is named for what it is, and "nothing" is said when nothing fits. */
export function Results({ q, collection, onClear, onAll }: { q: string; collection: Collection | null; onClear: () => void; onAll: () => void }) {
  const { t } = useTranslation("library");
  const { data, isError, isPlaceholderData, refetch } = useSearch(q, collection?.id ?? null);
  if (isError) return <Failed onRetry={() => void refetch()}>{t("searchFailed")}</Failed>;
  if (!data) return <Loading label={t("searching")} />;
  const words = wordsOf(data.q), sure = data.hits.filter((h) => holds(`${h.title} ${h.heading} ${h.text}`, words));
  const main = sure.length === 0 && data.grounded ? data.hits : sure, rest = data.hits.filter((h) => !main.includes(h));
  return (
    <div className={cn("transition-opacity", isPlaceholderData && "opacity-60")}>
      {main.length > 0 ? <>
        <h2 role="status" className="mb-2 font-sans text-[0.8125rem] font-normal leading-[1.125rem] text-muted">{t("found", { count: main.length })}</h2>
        <Hits label={t("results")} hits={main} words={words} />
      </> : (
        <Empty title={t("nothing.title", { query: isolate(data.q) })} body={t("nothing.body")} className="py-12 [&>h2]:max-w-full [&>h2]:[overflow-wrap:anywhere]"
          action={<>{collection && <Button variant="secondary" onClick={onAll}>{t("searchAll")}</Button>}<Button variant={collection ? "ghost" : "secondary"} onClick={onClear}>{t("nothing.clear")}</Button></>} />
      )}
      {rest.length > 0 && <section className={main.length ? "mt-8" : ""}>
        <h2 className="mb-2 font-sans text-[0.8125rem] font-normal leading-[1.125rem] text-muted">{t(main.length ? "rest" : "nearest")}</h2>
        <Hits label={t(main.length ? "rest" : "nearest")} hits={rest} words={words} />
      </section>}
    </div>
  );
}
