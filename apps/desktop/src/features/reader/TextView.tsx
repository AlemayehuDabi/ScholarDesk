import { useEffect, useMemo, useRef, type ReactNode, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import { flow, slideText, type Part } from "./flow";
import type { Chunk } from "./types";

const HEAD = ["mb-[0.55em] mt-[1.2em] text-[1.65em] leading-[1.22]", "mb-[0.4em] mt-[1.55em] text-[1.25em] leading-[1.3]", "mb-[0.3em] mt-[1.4em] text-[1.08em] leading-[1.35] !font-semibold", "mb-[0.25em] mt-[1.2em] text-[1em] leading-[1.4] italic"];

function Piece({ part, small, first }: { part: Part; small?: boolean; /** Nothing stands above it that it needs to keep away from. */ first?: boolean }) {
  if (part.kind === "heading") {
    const Tag = `h${Math.min(part.level + 1, 6)}` as "h2"; // the page's own h1 is the title in the bar
    return <Tag dir="auto" className={cn("title-serif [&+&]:mt-0", HEAD[Math.min(part.level, HEAD.length) - 1], first && "mt-0")}>{part.text}</Tag>;
  }
  if (part.kind === "table") return (
    <div data-scroll-x className="my-4 overflow-x-auto">
      <table className="w-full border-collapse text-[0.90625rem] leading-6">
        <tbody>{part.rows.map((r, i) => <tr key={i} className="border-b border-border first:border-border-strong first:font-medium">{r.map((c, k) => <td key={k} dir="auto" className="py-1.5 pe-4 text-start align-top">{c}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
  return <p dir="auto" className={cn("whitespace-pre-wrap [overflow-wrap:anywhere]", small ? "mb-2" : "mb-3.5 last:mb-0")}>{part.text}</p>;
}

/** Parts in order, with the cited passage in one marked block. */
function Parts({ parts, cited, small, mark }: { parts: Part[]; cited: string | null; small?: boolean; mark: RefObject<HTMLDivElement | null> }) {
  const runs: { on: boolean; parts: Part[] }[] = [];
  for (const p of parts) {
    const on = !!cited && p.ids.includes(cited), last = runs[runs.length - 1];
    if (last?.on === on) last.parts.push(p); else runs.push({ on, parts: [p] });
  }
  return <>{runs.map((r, i) => {
    const inside = r.parts.map((p, k) => <Piece key={k} part={p} small={small} first={k === 0 && (r.on || i === 0)} />);
    return r.on ? <div key={i} ref={mark} dir="auto" data-highlighted className={cn(MARK, "-mx-4 my-3.5 scroll-my-6 py-3 first:mt-0 last:mb-0")}>{inside}</div> : <div key={i}>{inside}</div>;
  })}</>;
}

const MARK = "rounded-e-[4px] border-s-[3px] border-brass bg-brass-wash ps-[13px] pe-4";

/** Shows the marked passage: in the middle, or from its first line when it is longer than the window. */
function useShowMark(cited: string | null, asked: number) {
  const mark = useRef<HTMLDivElement>(null);
  useEffect(() => { const el = mark.current; if (cited) el?.scrollIntoView?.({ block: el.offsetHeight > window.innerHeight * 0.6 ? "start" : "center" }); }, [cited, asked]);
  return mark;
}

const paper = "mx-auto w-full rounded-[2px] bg-surface shadow-[0_0_0_1px_var(--border)]";

/** A document without pages (Word, e-book, text, the words found in a photo), as one sheet to read down. */
export function TextDocument({ chunks, cited, asked, photo }: { chunks: Chunk[]; cited: string | null; /** Counts up when the cited passage is asked for again. */ asked: number; photo: boolean }) {
  const { t } = useTranslation("reader");
  const parts = useMemo(() => flow(chunks), [chunks]), mark = useShowMark(cited, asked);
  return (
    <div className="flex min-h-full flex-col p-6 [container-type:inline-size] max-[1000px]:p-4">
      <article className={cn(paper, "read max-w-[760px] flex-1 px-[max(28px,min(9cqw,76px))] py-[max(28px,min(8cqw,64px))] text-[1.125rem] leading-[1.62] [&_p]:text-inherit [&_p]:[font:inherit]")}>
        {photo && <div className="mb-5 border-b border-border pb-3 font-sans text-[0.8125rem] leading-5 text-muted">{t("fromPicture")}</div>}
        {parts.length ? <Parts parts={parts} cited={cited} small={photo} mark={mark} /> : <div className="font-sans text-[0.875rem] leading-5 text-muted">{t("noText")}</div>}
      </article>
    </div>
  );
}

/** One slide of a deck: its words on a slide-shaped sheet, and the speaker notes under it. */
export function SlideSheet({ chunks, n, cited, asked }: { chunks: Chunk[]; n: number; cited: string | null; asked: number }) {
  const { t } = useTranslation("reader");
  const slide = useMemo(() => slideText(chunks, n), [chunks, n]), on = !!cited && !!slide?.ids.includes(cited), mark = useShowMark(on ? cited : null, asked);
  let body: ReactNode = <p className="m-auto text-[0.875rem] text-muted">{t("noSlideText")}</p>;
  if (slide) body = (
    <div ref={mark} dir="auto" data-highlighted={on || undefined} className={cn("my-auto", on && cn(MARK, "-mx-4 py-3"))}>
      {slide.title && <h2 dir="auto" className="title-serif text-[max(1.5rem,min(4.6cqw,2.625rem))] leading-[1.18] [text-wrap:balance]">{slide.title}</h2>}
      <div className={cn("read space-y-[0.55em] text-[max(1rem,min(2.4cqw,1.375rem))] leading-[1.5] [&_p]:text-inherit [&_p]:[font:inherit]", slide.title && "mt-[1.1em]")}>{slide.body.map((p, i) => (p.kind === "text" ? <p key={i} dir="auto" className="whitespace-pre-wrap [overflow-wrap:anywhere]">{p.text}</p> : <Piece key={i} part={p} />))}</div>
    </div>
  );
  return (
    <div className="p-6 max-[1000px]:p-4">
      <div className="mx-auto w-full max-w-[1200px] [container-type:inline-size]">
        <article key={n} aria-label={t("slideName", { n })} className={cn(paper, "flex min-h-[56.25cqw] flex-col px-[7cqw] py-[5cqw]")}>{body}</article>
        {slide?.notes && (
          <section aria-label={t("speakerNotes")} className="px-[7cqw] pt-5">
            <h3 className="font-sans text-[0.8125rem] font-medium text-muted">{t("speakerNotes")}</h3>
            <p dir="auto" className="mt-1 max-w-[68ch] whitespace-pre-wrap text-[0.90625rem] leading-[1.375rem] text-text-2">{slide.notes}</p>
          </section>
        )}
      </div>
    </div>
  );
}

/** The sheet while the document is on its way, only when that takes more than a moment: blank paper where the page of a
 *  PDF will lie, or quiet lines where the words will be. */
export function OpeningSheet({ pdf = false, later = false }: { pdf?: boolean; /** A page after the first is opened: it will lie close under the top. */ later?: boolean }) {
  const { t } = useTranslation("reader");
  return (
    <div role="status" aria-label={t("loading")} className={cn("flex min-h-full flex-col p-6 max-[1000px]:p-4", later && "!pt-2")}>
      {pdf ? <div className="sd-paper sd-late mx-auto w-full max-w-[960px] flex-1" /> : (
        <div className={cn(paper, "sd-late max-w-[760px] flex-1 space-y-4 px-[9%] py-16")}>
          {[44, 0, 96, 92, 97, 60, 0, 94, 98, 90, 72].map((w, i) => <i key={i} className={cn("block rounded-full bg-fill", i ? "h-2.5" : "h-5")} style={{ width: `${w}%` }} />)}
        </div>
      )}
    </div>
  );
}
