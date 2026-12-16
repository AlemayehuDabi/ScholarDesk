import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button, ProgressBar } from "@/components/ui";
import { api, unwrap } from "@/lib/api";
import { cn } from "@/lib/cn";
import { useJob } from "@/lib/jobs";
import type { Annotation } from "./types";

type Tab = "notes" | "summary" | "glossary";
type Style = "short" | "detailed" | "bullets";

export function ReaderPanel({ docId, page, annotations, explainText, summarizeText, onGoToPage, onClearExplain, onClearSummarize }: {
  docId: string;
  page: number;
  annotations: Annotation[];
  explainText: string | null;
  summarizeText: string | null;
  onGoToPage: (p: number) => void;
  onClearExplain: () => void;
  onClearSummarize: () => void;
}) {
  const { t } = useTranslation("reader");
  const [tab, setTab] = useState<Tab>("notes");
  return (
    <div className="flex h-full flex-col">
      {explainText && <ExplainCard text={explainText} onClose={onClearExplain} />}
      {summarizeText && <SummarizeCard text={summarizeText} onClose={onClearSummarize} />}
      <div role="tablist" aria-label={t("notes")} className="flex gap-5 border-b border-border px-[18px]">
        {(["notes", "summary", "glossary"] as const).map((id) => (
          <button key={id} role="tab" type="button" aria-selected={tab === id} onClick={() => setTab(id)} className={cn("-mb-px border-b-2 pb-3 pt-3.5 text-[15px]", tab === id ? "border-brass font-medium text-text" : "border-transparent text-muted hover:text-text")}>
            {t(id)}
          </button>
        ))}
      </div>
      <div role="tabpanel" className="flex-1 overflow-y-auto p-[18px]">
        {tab === "notes" && <Notes docId={docId} annotations={annotations} onGoToPage={onGoToPage} />}
        {tab === "summary" && <Summary docId={docId} page={page} />}
        {tab === "glossary" && <Glossary docId={docId} />}
      </div>
    </div>
  );
}

function Notes({ docId, annotations, onGoToPage }: { docId: string; annotations: Annotation[]; onGoToPage: (p: number) => void }) {
  const { t } = useTranslation("reader");
  const qc = useQueryClient();
  const [copied, setCopied] = useState(false);
  const refresh = () => qc.invalidateQueries({ queryKey: ["annotations", docId] });
  const update = async (a: Annotation, note: string) => {
    await (await api()).PUT("/api/v1/annotations/{aid}", { params: { path: { aid: a.id } }, body: { page: a.page, rects: a.rects, quote: a.quote, note, color: a.color } });
    void refresh();
  };
  const remove = async (a: Annotation) => {
    await (await api()).DELETE("/api/v1/annotations/{aid}", { params: { path: { aid: a.id } } });
    void refresh();
  };
  const copy = async () => {
    const { markdown } = unwrap(await (await api()).POST("/api/v1/annotations/to-notes", { body: { doc_ids: [docId] } }));
    await navigator.clipboard?.writeText(markdown ?? "");
    setCopied(true);
  };
  if (annotations.length === 0) return <p className="text-sm text-muted">{t("noAnnotations")}</p>;
  return (
    <div className="space-y-3">
      <ul className="space-y-3">
        {annotations.map((a) => (
          <li key={a.id} className="rounded-xl border border-border p-3 text-sm">
            <div className="mb-1 flex items-center justify-between text-xs text-muted">
              <button type="button" className="rounded border border-brass-rule bg-brass-wash px-1.5 font-medium text-brass-ink hover:border-brass" onClick={() => a.page && onGoToPage(a.page)}>{a.page ? `p. ${a.page}` : ""}</button>
              <button type="button" aria-label={t("deleteNote")} onClick={() => void remove(a)} className="hover:text-danger"><Trash2 className="size-3.5" /></button>
            </div>
            <blockquote className="read border-s-2 border-brass ps-3 text-[1.02rem] italic">{a.quote}</blockquote>
            <input aria-label={t("notePlaceholder")} placeholder={t("notePlaceholder")} defaultValue={a.note} onBlur={(e) => { if (e.target.value !== a.note) void update(a, e.target.value); }} className="mt-2 h-8 w-full rounded-lg border border-border-strong bg-surface px-2.5 text-[13px]" />
          </li>
        ))}
      </ul>
      <Button variant="secondary" size="sm" onClick={() => void copy()}>{copied ? t("copied") : t("exportNotes")}</Button>
    </div>
  );
}

function Summary({ docId, page }: { docId: string; page: number }) {
  const { t } = useTranslation("reader");
  const job = useJob();
  const [style, setStyle] = useState<Style>("short");
  const [scope, setScope] = useState<"doc" | "page">("doc");
  const run = () =>
    job.run(async () =>
      unwrap(await (await api()).POST("/api/v1/study/summarize", { body: { doc_id: docId, style, text: null, heading: null, page_from: scope === "page" ? page : null, page_to: scope === "page" ? page : null } })).jobId,
    );
  const working = job.state.status === "running";
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-1" role="radiogroup" aria-label={t("summary")}>
        {(["short", "detailed", "bullets"] as const).map((s) => (
          <Button key={s} size="sm" role="radio" aria-checked={style === s} variant={style === s ? "primary" : "secondary"} onClick={() => setStyle(s)}>
            {t(s === "short" ? "summaryShort" : s === "detailed" ? "summaryDetailed" : "summaryBullets")}
          </Button>
        ))}
      </div>
      <div className="flex gap-1">
        <Button size="sm" variant={scope === "doc" ? "primary" : "secondary"} onClick={() => setScope("doc")}>{t("wholeDocument")}</Button>
        <Button size="sm" variant={scope === "page" ? "primary" : "secondary"} onClick={() => setScope("page")}>{t("thisPage")}</Button>
      </div>
      <Button onClick={() => void run()} disabled={working}>{job.state.text ? t("regenerate") : t("generate")}</Button>
      {working && <div role="status"><div className="mb-1 text-xs text-muted">{job.state.message || t("generating")}</div><ProgressBar value={job.state.progress} label={t("generating")} /></div>}
      {job.state.status === "error" && <p role="alert" className="text-sm text-danger">{t("failed", { error: job.state.error })}</p>}
      {(job.state.text || (job.state.result as { summary?: string } | null)?.summary) && (
        <div className="read whitespace-pre-wrap rounded-xl bg-surface-2 p-3.5 text-[1.05rem]" aria-live="polite">{(job.state.result as { summary?: string } | null)?.summary ?? job.state.text}</div>
      )}
    </div>
  );
}

function Glossary({ docId }: { docId: string }) {
  const { t } = useTranslation("reader");
  const job = useJob();
  const cached = useQuery({ queryKey: ["glossary", docId], queryFn: async () => unwrap(await (await api()).GET("/api/v1/study/glossary/{doc_id}", { params: { path: { doc_id: docId } } })) as { terms: { term: string; definition: string }[] } });
  const run = async () => {
    await job.run(async () => unwrap(await (await api()).POST("/api/v1/study/glossary", { body: { doc_id: docId } })).jobId);
    void cached.refetch();
  };
  const terms = cached.data?.terms ?? [];
  const working = job.state.status === "running";
  return (
    <div className="space-y-3">
      <Button onClick={() => void run()} disabled={working}>{terms.length ? t("regenerate") : t("generate")}</Button>
      {working && <div role="status"><div className="mb-1 text-xs text-muted">{job.state.message || t("generating")}</div><ProgressBar value={job.state.progress} label={t("generating")} /></div>}
      {job.state.status === "error" && <p role="alert" className="text-sm text-danger">{t("failed", { error: job.state.error })}</p>}
      {terms.length === 0 && !working && <p className="text-sm text-muted">{t("noTerms")}</p>}
      <dl className="space-y-3 text-sm">
        {terms.map((x) => <div key={x.term}><dt className="read text-[1.05rem] font-semibold">{x.term}</dt><dd className="text-text-2">{x.definition}</dd></div>)}
      </dl>
    </div>
  );
}

function ExplainCard({ text, onClose }: { text: string; onClose: () => void }) {
  const { t } = useTranslation("reader");
  const job = useJob();
  const [mode, setMode] = useState<"simpler" | "example" | "analogy">("simpler");
  useEffect(() => {
    void job.run(async () => unwrap(await (await api()).POST("/api/v1/study/explain", { body: { text, mode } })).jobId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, mode]);
  const answer = (job.state.result as { explanation?: string } | null)?.explanation ?? job.state.text;
  return (
    <section aria-label={t("explain")} className="border-b border-border bg-surface-2 p-[18px]">
      <div className="mb-2 flex items-center justify-between">
        <div className="flex gap-1" role="radiogroup" aria-label={t("explain")}>
          {(["simpler", "example", "analogy"] as const).map((m) => (
            <Button key={m} size="sm" role="radio" aria-checked={mode === m} variant={mode === m ? "primary" : "secondary"} onClick={() => setMode(m)}>{t(m)}</Button>
          ))}
        </div>
        <button type="button" onClick={onClose} className="text-xs text-muted underline">×</button>
      </div>
      <blockquote className="read mb-2 line-clamp-3 border-s-2 border-brass ps-3 text-[0.95rem] italic text-text-2">{text}</blockquote>
      {job.state.status === "error" ? <p role="alert" className="text-sm text-danger">{t("failed", { error: job.state.error })}</p> : <p className="read whitespace-pre-wrap text-[1.05rem]" aria-live="polite">{answer || t("generating")}</p>}
    </section>
  );
}

function SummarizeCard({ text, onClose }: { text: string; onClose: () => void }) {
  const { t } = useTranslation("reader");
  const job = useJob();
  useEffect(() => {
    void job.run(async () => unwrap(await (await api()).POST("/api/v1/study/summarize", { body: { text, doc_id: null, style: "short", heading: null, page_from: null, page_to: null } })).jobId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);
  const answer = (job.state.result as { summary?: string } | null)?.summary ?? job.state.text;
  return (
    <section aria-label={t("summarizeSelection")} className="border-b border-border bg-surface-2 p-[18px]">
      <div className="mb-2 flex items-center justify-between"><span className="text-sm font-medium">{t("summarizeSelection")}</span><button type="button" onClick={onClose} className="text-xs text-muted underline">×</button></div>
      {job.state.status === "error" ? <p role="alert" className="text-sm text-danger">{t("failed", { error: job.state.error })}</p> : <p className="read whitespace-pre-wrap text-[1.05rem]" aria-live="polite">{answer || t("generating")}</p>}
    </section>
  );
}
