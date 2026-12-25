import * as Tooltip from "@radix-ui/react-tooltip";
import type { TFunction } from "i18next";
import { useId } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { citationLink } from "@/lib/citations";
import { cn } from "@/lib/cn";
import type { Cite } from "./hooks";
import { isolate } from "@/lib/bidi";

/** The side a text starts from. What belongs to an answer or a passage stands on the side of its text, not of the menus. */
export const sideOf = (text: string) => (/^\P{L}*[\p{Script=Arabic}\p{Script=Hebrew}]/u.test(text) ? "rtl" : "ltr");


/** Where a passage is: a slide, a page or pages, or the heading it stands under. */
export const placeOf = (c: Cite, t: TFunction): string =>
  c.slide != null ? t("place.slide", { n: c.slide })
    : c.page == null ? c.label
    : c.pageEnd != null && c.pageEnd !== c.page ? t("place.pages", { from: c.page, to: c.pageEnd }) : t("place.page", { n: c.page });

const CUT = 240; // the engine sends the beginning of a passage, up to this many characters

/** A passage as it reads in the document: without the heading it starts with (its place says that), lines joined, and
 *  not ending in half a word. */
export function passageOf(c: Pick<Cite, "quote" | "heading">): string {
  const all = c.quote.trim(), head = c.heading.split(" > ").at(-1) ?? "";
  const text = (head && all.startsWith(head) ? all.slice(head.length) : all).replace(/\s+/g, " ").trim() || all;
  return c.quote.length < CUT ? text : `${text.replace(/\s\S{0,24}$/, "")}…`;
}

/** Each source of an answer once, with its passages in order. A passage that was named under two numbers carries both. */
export function sourcesOf(cites: readonly Cite[]) {
  const out = new Map<string, { title: string; places: { numbers: number[]; cite: Cite }[] }>();
  for (const c of cites) {
    const key = `${c.docId}\n${c.title}`, source = out.get(key) ?? { title: c.title, places: [] };
    out.set(key, source);
    const same = source.places.find((p) => p.cite.chunkId === c.chunkId);
    if (same) same.numbers.push(c.n); else source.places.push({ numbers: [c.n], cite: c });
  }
  return [...out.values()];
}

const digits = "font-sans font-semibold tabular-nums text-brass-ink";

/** The number of a source in the text. Pointing at it or reaching it with the keyboard shows the passage; a click opens
 *  the document there. */
export function SourceNumber({ cite }: { cite: Cite }) {
  const { t } = useTranslation("chat");
  const place = placeOf(cite, t);
  return (
    <Tooltip.Root delayDuration={120}>
      <Tooltip.Trigger asChild>
        <Link to={citationLink(cite)} aria-label={t("openSource", { label: place, title: cite.title })}
          className={cn("relative -top-[0.42em] rounded-[4px] px-[2px] py-[2px] text-[0.6875rem] leading-none transition-colors duration-150 after:absolute after:-inset-x-1 after:-inset-y-1.5 hover:bg-brass-rule focus-visible:!outline-offset-0 data-[state$=open]:bg-brass-rule", digits)}>{cite.n}</Link>
      </Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Content side="top" sideOffset={6} collisionPadding={12} dir={sideOf(cite.quote || cite.title)} className="sd-menu z-50 w-[360px] max-w-[calc(100vw-24px)] rounded-[10px] bg-surface px-4 py-3.5 text-text shadow-float [overflow-wrap:anywhere]">
          <span className="line-clamp-2 text-[0.875rem] font-semibold leading-[1.4]"><bdi>{cite.title}</bdi></span>
          <span className="block text-[0.8125rem] leading-[1.45] text-muted"><bdi>{place}</bdi></span>
          {cite.quote && <span className="read mt-2 block text-[0.9375rem] text-text-2">{passageOf(cite)}</span>}
        </Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}

/** A number while the answer is still being written: its source is not known yet. */
export const PlainNumber = ({ n }: { n: number }) => <span className="relative -top-[0.42em] px-[2px] font-sans text-[0.6875rem] font-semibold leading-none tabular-nums text-muted">{n}</span>;

const noteLink = "rounded-sm decoration-border-strong underline-offset-[3px] hover:text-text hover:underline";

/** The notes at the foot of an answer: every source once, with its numbers and where in it the passages are. */
export function Notes({ cites }: { cites: readonly Cite[] }) {
  const { t } = useTranslation("chat");
  const inferred = cites.every((c) => c.inferred);
  const place = ({ numbers, cite }: { numbers: number[]; cite: Cite }) => (
    <span className={cn("text-muted", (cite.page ?? cite.slide) != null && "whitespace-nowrap")}>{!inferred && <><bdi className={cn("text-[0.6875rem]", digits)}>{numbers.join(", ")}</bdi> </>}<bdi>{placeOf(cite, t)}</bdi></span>
  );
  return (
    <div className="mt-4 text-[0.8125rem] leading-[1.7] text-text-2">
      <span aria-hidden className={cn("mb-1.5 block w-12 border-t border-border-strong", inferred && "w-full border-dashed")} />
      {/* our sentence, so it reads the interface's way also under an answer that reads the other way */}
      {inferred && <p className="text-muted [font:inherit]"><bdi>{t("inferred")}</bdi></p>}
      <ul aria-label={t("sources")}>
        {sourcesOf(cites).map(({ title, places }) => (
          <li key={title + places[0]!.cite.docId} className="[overflow-wrap:anywhere]">
            {places.length === 1 ? <Link to={citationLink(places[0]!.cite)} className={noteLink}><bdi>{title}</bdi> <span className="ms-1.5" />{place(places[0]!)}</Link>
              : <><bdi>{title}</bdi>{places.map((p) => <span key={p.cite.n}> <Link to={citationLink(p.cite)} aria-label={t("openSource", { label: placeOf(p.cite, t), title })} className={cn("ms-1.5", noteLink)}>{place(p)}</Link></span>)}</>}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The passages behind one answer, by document, for the panel beside the conversation. */
export function Passages({ question, cites }: { question: string; cites: readonly Cite[] }) {
  const { t } = useTranslation("chat");
  const id = useId();
  return (
    <div className="pb-4 [overflow-wrap:anywhere]">
      <p className="mx-4 mb-3 line-clamp-2 text-[0.8125rem] leading-[1.125rem] text-muted">{t("sourcesFor", { question: isolate(question) })}</p>
      {cites.every((c) => c.inferred) && <p className="px-4 pb-3 text-[0.8125rem] leading-[1.125rem] text-text-2">{t("inferred")}</p>}
      {sourcesOf(cites).map(({ title, places }, i) => (
        <section key={title + i} dir={sideOf(places[0]!.cite.quote || title)} aria-labelledby={`${id}-${i}`} className="border-t border-border px-2 pb-1 pt-3">
          <h3 id={`${id}-${i}`} className="px-2 font-sans text-[0.875rem] font-semibold leading-[1.4]">{title}</h3>
          <ul>
            {places.map(({ numbers, cite }) => (
              <li key={cite.n}>
                <Link to={citationLink(cite)} aria-label={t("openSource", { label: placeOf(cite, t), title })} aria-describedby={cite.quote ? `${id}-q${cite.n}` : undefined} className="block rounded-lg px-2 pb-2.5 pt-1.5 hover:bg-fill">
                  <span className="flex items-baseline gap-2 text-[0.8125rem] leading-[1.45] text-muted">{!cite.inferred && <span className={digits}>{numbers.join(", ")}</span>}<bdi className="min-w-0">{placeOf(cite, t)}</bdi></span>
                  {cite.quote && <span id={`${id}-q${cite.n}`} className="read mt-1 block text-[0.9375rem] text-text-2">{passageOf(cite)}</span>}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
