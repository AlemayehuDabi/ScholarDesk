import { X } from "lucide-react";
import { useCallback, useId, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { Field } from "@/components/fields";
import { Empty, List } from "@/components/page";
import { ToolButton } from "@/components/tools";
import { Button } from "@/components/ui";
import { Prose } from "@/features/chat/Prose";
import { passageOf, placeOf, PlainNumber, sideOf, SourceNumber, sourcesOf } from "@/features/chat/sources";
import { ChooseModel, ModelNotice, useModel } from "@/features/models/ChooseModel";
import { api, unwrap } from "@/lib/api";
import { citationLink, type Citation } from "@/lib/citations";
import { isolate } from "@/lib/bidi";
import { bylineOf } from "./csl";
import { useKept, useKeptJob } from "@/lib/kept";
import { listed } from "./online";
import { Busy, useHeldFocus } from "./parts";
import { useSay } from "./say";
import type { LibraryPaper } from "./types";

interface About { papers: { id: string; title: string }[]; question: string }
const useCompare = () => useKeptJob<{ text: string; citations: Citation[] }, About>("compare");

/** Under the list of papers: the question, and the button that compares the ticked ones. */
export function CompareForm({ papers, most }: { papers: LibraryPaper[]; most: number }) {
  const { t } = useTranslation("research");
  const { job, run } = useCompare(), model = useModel(), why = useId();
  const [question, setQuestion] = useKept("tools:question", "");
  const running = job.status === "running", few = papers.length < 2;
  const compare = () => void run(
    async () => unwrap(await (await api()).POST("/api/v1/research/synthesis", { body: { doc_ids: papers.map((d) => d.id), question: question.trim() || null } })).jobId,
    { papers: papers.map((d) => ({ id: d.id, title: d.title })), question: question.trim() },
  );
  return (
    <form className="shrink-0 space-y-2.5 border-t border-border p-3" onSubmit={(e) => { e.preventDefault(); if (!few && !running && !model.none) compare(); }}>
      {/* without a model there is nothing to ask yet, and the list of papers gets the room */}
      {model.none ? <ModelNotice model={model} text={t("tools.compareModel")}><ChooseModel model={model} /></ModelNotice> : (
        <>
          <Field label={t("tools.question")}>
            {(ids) => <textarea {...ids} dir={question ? "auto" : undefined} rows={2} maxLength={500} value={question} onChange={(e) => setQuestion(e.target.value)} placeholder={t("tools.questionHint")} className="block w-full resize-none rounded-control border border-border-strong bg-surface px-3 py-1.5 text-[0.84375rem] leading-5" />}
          </Field>
          <Button type="submit" className="w-full" disabled={few || running} aria-describedby={why}>{few ? t("tools.many") : t("tools.compareCount", { count: papers.length })}</Button>
          <p id={why} className="text-[0.78125rem] leading-[1.125rem] text-muted empty:hidden">{few ? t("tools.compareFew") : papers.length >= most ? t("tools.compareMost", { count: most }) : ""}</p>
        </>
      )}
    </form>
  );
}

/** While it is written, a number is only a number: its passage is known at the end. */
const ANY = new Set(Array.from({ length: 36 }, (_, i) => i + 1));
const plain = (n: number) => <PlainNumber n={n} />;

/** What the comparison says. Every number in it opens the passage it stands for. */
export function Comparison({ papers, onRemove }: { papers: LibraryPaper[]; onRemove: (id: string) => void }) {
  const { t, i18n } = useTranslation("research"), { t: chat } = useTranslation("chat");
  const { job, stop } = useCompare(), say = useSay();
  const { about, result } = job, [n, of] = job.at;
  const box = useHeldFocus<HTMLDivElement>();
  const cites = useMemo(() => new Map((result?.citations ?? []).map((c) => [c.n, c])), [result]);
  const numbers = useMemo(() => new Set(cites.keys()), [cites]);
  const cite = useCallback((x: number) => <SourceNumber cite={cites.get(x)!} />, [cites]);

  if (about && (job.status === "running" || job.text || result)) {
    const sources = sourcesOf(result?.citations ?? []), unused = about.papers.filter((p) => !result?.citations.some((c) => c.docId === p.id));
    const writing = !!job.text || /^writing/i.test(job.message), text = result?.text ?? job.text;
    return (
      <div ref={box}><article aria-label={t("tools.comparison")} className="max-w-[70ch]">
        <h2 dir="auto" className="title-serif text-[1.3125rem] leading-7 [overflow-wrap:anywhere]">{about.question || t("tools.comparisonOf", { count: about.papers.length })}</h2>
        {!result && <p className="mt-0.5 text-[0.8125rem] leading-5 text-muted [overflow-wrap:anywhere]">{listed(about.papers.map((p) => isolate(p.title)), i18n.language)}</p>}
        {job.status === "running" && <Busy label={writing ? t("tools.writing") : n && of ? t("tools.readingPaper", { n, total: of, title: isolate(about.papers[n - 1]?.title ?? "") }) : t("tools.starting")} since={job.since} value={writing ? undefined : job.progress} stopping={job.stopping} onStop={() => void stop()} className="mt-4" />}
        {/* a stop while it is writing still ends as done, with the part that was written */}
        {(job.status === "cancelled" || (job.status === "done" && job.stopping)) && <p role="status" className="mt-4 text-[0.84375rem] leading-5 text-muted">{t("tools.stopped")}</p>}
        {job.status === "error" && <p role="alert" className="mt-4 text-[0.84375rem] leading-5 text-danger">{t("tools.compareFailed")} {say(job.error)}</p>}
        <div dir={sideOf(text)} className="mt-4"><Prose text={text} numbers={result ? numbers : ANY} cite={result ? cite : plain} /></div>
        {result && (
          <section aria-label={t("tools.sources")} className="mt-9">
            <h3 className="title-serif mb-2 text-[1.0625rem] leading-6">{t("tools.sources")}</h3>
            <ul className="divide-y divide-border border-y border-border">
              {sources.map(({ title, places }) => (
                <li key={places[0]!.cite.docId} dir={sideOf(places[0]!.cite.quote || title)} className="py-3">
                  <h4 className="px-2 text-[0.90625rem] font-medium leading-5 [overflow-wrap:anywhere]">{title}</h4>
                  {places.map(({ numbers: marks, cite: c }) => (
                    <Link key={c.n} to={citationLink(c)} className="mt-1 flex gap-3 rounded-tool px-2 py-1.5 hover:bg-fill">
                      <span className="w-6 shrink-0 text-end text-[0.78125rem] font-semibold leading-5 tabular-nums text-brass-ink">{marks.join(", ")}</span>
                      <span className="min-w-0"><span className="block text-[0.8125rem] leading-5 text-muted"><bdi>{placeOf(c, chat)}</bdi></span>{c.quote && <span dir="auto" className="read line-clamp-3 text-[0.90625rem] !leading-[1.375rem] text-text-2">{passageOf(c)}</span>}</span>
                    </Link>
                  ))}
                </li>
              ))}
            </ul>
            {unused.length > 0 && <p className="mt-3 text-[0.8125rem] leading-5 text-muted">{t("tools.unused", { titles: listed(unused.map((p) => isolate(p.title)), i18n.language) })}</p>}
          </section>
        )}
      </article></div>
    );
  }
  return (
    <div ref={box}>
      {job.status === "error" && <p role="alert" className="mb-5 text-[0.84375rem] leading-5 text-danger">{t("tools.compareFailed")} {say(job.error)}</p>}
      {papers.length === 0 ? <Empty title={t("tools.synthesis")} body={t("tools.synthHelp")} /> : (
        <>
          <h2 className="title-serif text-[1.3125rem] leading-7">{t("tools.toCompare", { count: papers.length })}</h2>
          <p className="mb-4 mt-0.5 max-w-[70ch] text-[0.8125rem] leading-5 text-muted">{t("tools.synthHelp")}</p>
          <List label={t("tools.toCompare", { count: papers.length })}>
            {papers.map((d) => (
              <li key={d.id} className="flex items-center gap-4 px-2 py-2.5">
                <div className="min-w-0 flex-1"><p className="title-serif text-pretty text-[0.96875rem] leading-[1.3125rem] [overflow-wrap:anywhere]"><bdi>{d.title}</bdi></p><p className="text-[0.8125rem] leading-5 text-muted [overflow-wrap:anywhere]">{bylineOf(d.csl, t("papers.etAl"))}</p></div>
                <ToolButton icon={X} label={t("tools.leaveOut", { title: isolate(d.title) })} onClick={() => onRemove(d.id)} />
              </li>
            ))}
          </List>
        </>
      )}
    </div>
  );
}
