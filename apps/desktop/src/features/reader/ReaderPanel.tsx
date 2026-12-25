import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type FocusEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Empty, Failed, Loading, SidePanel, Working } from "@/components/page";
import { Segmented, ToolButton } from "@/components/tools";
import { Button } from "@/components/ui";
import { Prose } from "@/features/chat/Prose";
import { ChooseModel, ModelNotice, useModel, type Model } from "@/features/models/ChooseModel";
import { api, unwrap } from "@/lib/api";
import { cn } from "@/lib/cn";
import { doing, useAnswer, type Asked } from "./answer";

export type Tab = "notes" | "summary" | "glossary";
/** Selected words someone wants explained or summarized. */
export interface Passage { text: string; what: "explain" | "summarize"; /** Asked for with the keyboard, which then follows it into the panel. */ keys: boolean }
type Length = "short" | "detailed" | "bullets";
const LENGTHS: Record<Length, string> = { short: "summaryShort", detailed: "summaryDetailed", bullets: "summaryBullets" };
const KINDS = ["simpler", "example", "analogy"] as const;
type Kind = (typeof KINDS)[number];
/** The longest passage that can be explained or summarized at once (the API's own limits). */
const LONGEST = { explain: 4000, summarize: 60000 };

const summarize = (body: { text?: string; doc?: string; page?: number; length: Length }) => async () =>
  unwrap(await (await api()).POST("/api/v1/study/summarize", { body: { doc_id: body.doc ?? null, text: body.text ?? null, style: body.length, heading: null, page_from: body.page ?? null, page_to: body.page ?? null } })).jobId;

/** Starting and stopping put one button in the place of another. The keyboard goes to the one that stands there now. */
function useStays(now: string) {
  const box = useRef<HTMLDivElement>(null), here = useRef(false);
  useLayoutEffect(() => { if (here.current && document.activeElement === document.body) box.current?.querySelector("button")?.focus({ preventScroll: true }); }, [now]);
  return { ref: box, onFocus: () => { here.current = true; }, onBlur: (e: FocusEvent) => { if (e.relatedTarget && !box.current?.contains(e.relatedTarget as Node)) here.current = false; } };
}

/** A row of choices that goes on in a second line where the names do not fit (large text, long words), never cut off. */
/** With large text in a small window the panel still leaves the document the larger part. */
const ROOM = "max-w-[40%]";
const NONE: ReadonlySet<number> = new Set(); // nothing here is cited by number

/** What the AI does now, how far it is, and Stop. */
const Doing = ({ job }: { job: Asked }) => { const { t } = useTranslation("reader"); return <Working key={job.since} label={doing(job, t)} value={job.progress} onStop={job.stop} />; };

/** What the AI wrote so far, and what to do when it did not get to the end. */
function Written({ job, text, again }: { job: Asked; text: string; again: () => void }) {
  const { t } = useTranslation("reader");
  return (
    <>
      {text && <div className="[&>.read]:text-[1rem]"><Prose text={text} numbers={NONE} cite={() => null} /></div>}
      {job.status === "failed" && <div className={text ? "mt-4" : ""}><Failed onRetry={again}>{t("answerFailed")}{job.error && <> <span dir="auto">{job.error}</span></>}</Failed></div>}
      {job.status === "stopped" && <p role="status" className={cn("flex items-center justify-between gap-3 text-[0.84375rem] text-muted", text && "mt-4 border-t border-border pt-3")}>{t("stopped")}<Button size="sm" variant="secondary" onClick={again}>{t("again")}</Button></p>}
    </>
  );
}

const NoModel = ({ model, className }: { model: Model; className?: string }) => {
  const { t } = useTranslation("reader");
  return <ModelNotice model={model} text={t("noModel")} className={className}><ChooseModel model={model} /></ModelNotice>;
};

/** The words someone selected and what the AI says about them. */
function PassageView({ passage, onSummarize }: { passage: Passage; onSummarize: () => void }) {
  const { t } = useTranslation("reader");
  const { text, what } = passage, model = useModel();
  const [kind, setKind] = useState<Kind>("simpler");
  const [had, setHad] = useState<Partial<Record<Kind | "summary", string>>>({}); // an answer once given is there at once
  const job = useAnswer(), stays = useStays(job.status), key = what === "explain" ? kind : "summary", box = useRef<HTMLDivElement>(null);
  const long = text.length > LONGEST[what], ready = !model.none && !long;
  const ask = async () => {
    const s = await job.run(what === "summarize" ? summarize({ text, length: "short" }) : async () => unwrap(await (await api()).POST("/api/v1/study/explain", { body: { text, mode: kind } })).jobId);
    const said = s.status === "done" && (s.result?.explanation ?? s.result?.summary ?? s.text);
    if (said) setHad((h) => ({ ...h, [key]: String(said) }));
  };
  useEffect(() => { if (ready && !had[key]) void ask(); else job.end(); }, [key, ready]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (passage.keys) box.current?.focus(); }, [passage]);
  return (
    <div ref={box} tabIndex={-1} className="sd-inside min-h-full px-4 pb-6">
      <blockquote className="read line-clamp-5 border-s-2 border-brass ps-3 text-[0.9375rem] italic leading-[1.375rem] text-text-2 [overflow-wrap:anywhere]"><bdi>{text}</bdi></blockquote>
      {what === "explain" && !long && <Segmented label={t("explainHow")} value={kind} options={KINDS.map((value) => ({ value, label: t(value) }))} onChange={setKind} className={"mt-4 w-full"} />}
      <NoModel model={model} className="mt-4" />
      {long && <div className="mt-4 text-[0.875rem] leading-[1.3125rem]"><p>{t(what === "explain" ? "tooLong" : "tooLongToSummarize")}</p>{what === "explain" && <Button className="mt-3" variant="secondary" onClick={onSummarize}>{t("summarizeInstead")}</Button>}</div>}
      {ready && <div {...stays} className="mt-5 space-y-4">
        {job.status === "running" && <Doing job={job} />}
        <Written job={had[key] ? { ...job, status: "done" } : job} text={had[key] ?? job.text} again={() => void ask()} />
      </div>}
    </div>
  );
}

/** What a summary was asked for: a page (or none, for the whole document) at a length. */
export interface Made { page?: number; length: Length }

/** A summary of the document or of the page in view. It stays while the panel shows something else. */
function Summary({ docId, page, slides, length, onLength, job, made, onMade }: { docId: string; page: number | null; slides: boolean; length: Length; onLength: (l: Length) => void; job: Asked; made: Made | null; onMade: (of: Made) => void }) {
  const { t } = useTranslation("reader");
  const model = useModel();
  const running = job.status === "running", stays = useStays(job.status);
  const start = (what: Made) => { onMade(what); void job.run(summarize({ doc: docId, ...what })); };
  const text = String(job.result?.summary ?? job.text);
  if (model.none && job.status === "idle") return <NoModel model={model} className="mx-4 mt-1" />;
  return (
    <div className="px-4 pb-6 pt-1">
      <p aria-hidden className="mb-1.5 text-[0.8125rem] leading-[1.125rem] text-muted">{t("summaryLength")}</p>
      <Segmented label={t("summaryLength")} value={length} options={(Object.keys(LENGTHS) as Length[]).map((value) => ({ value, label: t(LENGTHS[value]) }))} onChange={onLength} disabled={running} className="w-full" />
      {/* what runs stands where it was asked for, and takes the same room: the text below does not move */}
      <div {...stays} className={cn("mt-3 space-y-2", page === null ? "min-h-10" : "min-h-[72px]")}>
        {running ? <Doing job={job} /> : model.none ? <NoModel model={model} /> : <>
          <Button className="w-full" onClick={() => start({ length })}>{t("summarizeDocument")}</Button>
          {page !== null && <Button variant="secondary" className="w-full" onClick={() => start({ page, length })}>{t(slides ? "summarizeSlide" : "summarizePage", { n: page })}</Button>}
        </>}
      </div>
      {job.status === "idle" ? <p className="mt-3 text-[0.8125rem] leading-[1.1875rem] text-muted">{t("summaryHelp")}</p> : (
        <section aria-label={t("summary")} className="mt-4 border-t border-border pt-4">
          {made && <h3 dir="auto" className="title-serif mb-2.5 text-[1.0625rem] leading-6">{made.page ? t(slides ? "slideName" : "pageName", { n: made.page }) : t("wholeDocument")}</h3>}
          <Written job={job} text={text} again={() => made && start(made)} />
          {job.status === "done" && job.result?.sampled === true && <p className="mt-4 text-[0.8125rem] leading-[1.1875rem] text-muted">{t("sampled")}</p>}
        </section>
      )}
    </div>
  );
}

/** The terms of the document with a sentence on each. They are kept in the library. */
function Glossary({ docId, job }: { docId: string; job: Asked }) {
  const { t } = useTranslation("reader");
  const model = useModel(), qc = useQueryClient();
  const kept = useQuery({ queryKey: ["glossary", docId], queryFn: async () => unwrap(await (await api()).GET("/api/v1/study/glossary/{doc_id}", { params: { path: { doc_id: docId } } })) as { terms: { term: string; definition: string }[] } });
  const make = async () => { const s = await job.run(async () => unwrap(await (await api()).POST("/api/v1/study/glossary", { body: { doc_id: docId } })).jobId); if (s.status === "done") void qc.invalidateQueries({ queryKey: ["glossary", docId] }); };
  const terms = kept.data?.terms ?? [], running = job.status === "running", stays = useStays(job.status);
  if (kept.isError && !kept.data) return <div className="px-4"><Failed onRetry={() => void kept.refetch()}>{t("glossaryFailed")}</Failed></div>;
  if (!kept.data) return <Loading label={t("glossaryLoading")} rows={4} className="mx-4" />;
  const state = running ? <Doing job={job} /> : (job.status === "failed" || job.status === "stopped") && <Written job={job} text="" again={() => void make()} />;
  if (!terms.length) return (
    <div {...stays} className="px-4 pt-1">
      {state || model.none ? <div className="space-y-4">{state}<NoModel model={model} /></div>
        : <Empty className="px-0 py-10 [&_h2]:text-[1.125rem] [&_h2]:leading-6" title={t(job.status === "done" ? "noTermsFound" : "noTerms")} body={t("noTermsHelp")} action={<Button onClick={() => void make()}>{t("makeGlossary")}</Button>} />}
    </div>
  );
  return (
    <div {...stays} className="px-4 pb-6 pt-1">
      {state && <div className="pb-4">{state}</div>}
      <dl className="divide-y divide-border border-y border-border">
        {terms.map((x) => <div key={x.term} className="py-2.5 [overflow-wrap:anywhere]"><dt dir="auto" className="read text-[1rem] font-semibold leading-[1.4375rem]">{x.term}</dt><dd dir="auto" className="text-[0.84375rem] leading-5 text-text-2">{x.definition}</dd></div>)}
      </dl>
      {!state && (model.none ? <NoModel model={model} className="mt-4" /> : <Button variant="secondary" className="mt-4" onClick={() => void make()}>{t("makeAgain")}</Button>)}
    </div>
  );
}

/** The panel beside the document. It shows one thing: the highlights, a summary, the glossary, or what was asked about a
 *  selected passage; closing that brings back what was here before. */
export function ReaderPanel({ open, docId, page, slides, tab, onTab, passage, onPassage, onClose, summary, glossary, notes, hasNotes }: {
  /** Closed it is only hidden: an explanation, an Undo and a length chosen are there when it opens again. */
  open: boolean;
  docId: string; page: number | null; slides: boolean;
  tab: Tab; onTab: (t: Tab) => void;
  passage: Passage | null; onPassage: (p: Passage | null) => void;
  onClose: (keys: boolean) => void;
  /** Kept by the page, so changing the view or closing the panel does not lose what is being written. */
  summary: { job: Asked; made: Made | null; onMade: (of: Made) => void }; glossary: Asked;
  notes: ReactNode; hasNotes: boolean;
}) {
  const { t } = useTranslation("reader");
  const top = useRef<HTMLDivElement>(null), keys = useRef(false);
  const [length, setLength] = useState<Length>("short"); // not lost to a look at an explanation
  useEffect(() => { top.current?.parentElement?.scrollTo?.({ top: 0 }); }, [tab]);
  return (
    <div className="contents" hidden={!open}>
      {passage && (
        <div className="contents" onKeyDown={(e) => { if (e.key === "Escape") onPassage(null); }}>
          <SidePanel title={t(passage.what === "explain" ? "explanation" : "passageSummary")} onClose={() => onPassage(null)} className={ROOM}>
            <PassageView key={`${passage.what} ${passage.text}`} passage={passage} onSummarize={() => onPassage({ ...passage, what: "summarize" })} />
          </SidePanel>
        </div>
      )}
      <div className="contents" hidden={!!passage} onClickCapture={(e) => { keys.current = e.detail === 0; }}>
        <SidePanel title={t("aids")} onClose={() => onClose(keys.current)} className={ROOM} actions={tab === "notes" && hasNotes && <CopyNotes docId={docId} />}>
          <div ref={top} className="sticky top-0 z-10 bg-surface px-4 pb-3"><Segmented label={t("aids")} value={tab} options={(["notes", "summary", "glossary"] as const).map((value) => ({ value, label: t(value) }))} onChange={onTab} className="w-full" /></div>
          {/* all three stay, so a note half written and a summary on its way are still there after a look at another */}
          <div hidden={tab !== "notes"}>{notes}</div>
          <div hidden={tab !== "summary"}><Summary docId={docId} page={page} slides={slides} length={length} onLength={setLength} {...summary} /></div>
          <div hidden={tab !== "glossary"}><Glossary docId={docId} job={glossary} /></div>
        </SidePanel>
      </div>
    </div>
  );
}

/** All highlights and notes as text, to paste elsewhere. */
function CopyNotes({ docId }: { docId: string }) {
  const { t } = useTranslation("reader");
  const [done, setDone] = useState<"copied" | "notCopied" | null>(null);
  useEffect(() => { if (!done) return; const id = window.setTimeout(() => setDone(null), 3000); return () => window.clearTimeout(id); }, [done]);
  const copy = async () => {
    try {
      const { markdown } = unwrap(await (await api()).POST("/api/v1/annotations/to-notes", { body: { doc_ids: [docId] } }));
      await navigator.clipboard.writeText(markdown ?? "");
      setDone("copied");
    } catch { setDone("notCopied"); }
  };
  return <>
    {done && <span role={done === "copied" ? "status" : "alert"} className={`text-[0.78125rem] ${done === "copied" ? "text-muted" : "text-danger"}`}>{t(done)}</span>}
    <ToolButton icon={done === "copied" ? Check : Copy} label={t("exportNotes")} onClick={() => void copy()} />
  </>;
}
