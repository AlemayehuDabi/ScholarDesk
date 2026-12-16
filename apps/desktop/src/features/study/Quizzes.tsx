import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate } from "react-router-dom";
import { NumberField } from "@/components/NumberField";
import { Badge, Button, Card, ProgressBar, SectionHead } from "@/components/ui";
import { api, unwrap } from "@/lib/api";
import { cn } from "@/lib/cn";
import { useJob } from "@/lib/jobs";
import { pct } from "./format";
import { useQuestionTypes, useQuizzes, useScopeOptions } from "./hooks";
import { ScopePicker } from "./ScopePicker";

export function Quizzes() {
  const { t } = useTranslation("study");
  const navigate = useNavigate();
  const qc = useQueryClient();
  const quizzes = useQuizzes();
  const qtypes = useQuestionTypes();
  const scope = useScopeOptions();
  const [kind, setKind] = useState<"quiz" | "exam">("quiz");
  const [scopeKey, setScopeKey] = useState("all");
  const [count, setCount] = useState(10);
  const [minutes, setMinutes] = useState(15);
  const [types, setTypes] = useState<string[]>(["mcq", "true_false", "short_answer"]);
  const [topics, setTopics] = useState<string[]>([]);
  const job = useJob();
  const working = job.state.status === "running";
  const body = scope.toBody(scopeKey);

  const available = useQuery({
    queryKey: ["study", "topics", scopeKey], enabled: scope.hasDocs,
    queryFn: async () => unwrap(await (await api()).GET("/api/v1/study/topics", { params: { query: { doc_ids: body.doc_ids?.join(",") ?? null, collection_id: body.collection_id ?? null } } })) as unknown as { topic: string; chunks: number }[],
  });

  const generate = async () => {
    const common = { ...body, project_id: null, topics: topics.length ? topics : null, types, title: null };
    const final = await job.run(async () =>
      unwrap(kind === "exam"
        ? await (await api()).POST("/api/v1/study/exam", { body: { ...common, count, minutes } })
        : await (await api()).POST("/api/v1/study/quiz", { body: { ...common, count } })).jobId,
    );
    await qc.invalidateQueries({ queryKey: ["study"] });
    const id = (final.result as { quizId?: string } | null)?.quizId;
    if (final.status === "done" && id) navigate(`/study/quiz/${id}`);
  };
  const toggle = <T,>(list: T[], v: T): T[] => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const remove = async (id: string) => {
    await (await api()).DELETE("/api/v1/quizzes/{quiz_id}", { params: { path: { quiz_id: id } } });
    void qc.invalidateQueries({ queryKey: ["study"] });
  };

  return (
    <div className="space-y-9">
      <Card className="space-y-5 p-6">
        <h2 className="title-serif text-[1.3rem]">{t("quiz.newTitle")}</h2>
        {scope.loaded && !scope.hasDocs ? <p className="text-sm text-muted">{t("scope.none")}</p> : (
          <>
            <div role="radiogroup" aria-label={t("quiz.newTitle")} className="inline-flex gap-1 rounded-lg border border-border bg-surface-2 p-[3px]">
              <Button role="radio" aria-checked={kind === "quiz"} size="sm" variant="ghost" className={cn("h-7 rounded-md", kind === "quiz" && "bg-surface text-text shadow-raised")} onClick={() => setKind("quiz")}>{t("quiz.kindQuiz")}</Button>
              <Button role="radio" aria-checked={kind === "exam"} size="sm" variant="ghost" className={cn("h-7 rounded-md", kind === "exam" && "bg-surface text-text shadow-raised")} onClick={() => { setKind("exam"); setCount((c) => Math.max(c, 10)); }}>{t("quiz.kindExam")}</Button>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <ScopePicker value={scopeKey} onChange={(v) => { setScopeKey(v); setTopics([]); }} options={scope} />
              <label className="block text-sm"><span className="mb-1.5 block font-medium text-text-2">{t("quiz.questions")}</span><NumberField label={t("quiz.questions")} value={count} onChange={setCount} min={kind === "exam" ? 3 : 1} max={80} className="h-9 rounded-lg border-border-strong px-3 py-0" /></label>
              {kind === "exam" && (
                <label className="block text-sm"><span className="mb-1.5 block font-medium text-text-2">{t("quiz.minutes")}</span><NumberField label={t("quiz.minutes")} value={minutes} onChange={setMinutes} min={1} max={300} className="h-9 rounded-lg border-border-strong px-3 py-0" /></label>
              )}
            </div>
            <fieldset><legend className="mb-2 text-sm font-medium text-text-2">{t("quiz.types")}</legend>
              <div className="flex flex-wrap gap-3">
                {qtypes.data?.map((q) => (
                  <label key={q.key} className="flex items-center gap-2 text-sm"><input type="checkbox" className="accent-accent" checked={types.includes(q.key)} onChange={() => setTypes((x) => (x.length === 1 && x.includes(q.key) ? x : toggle(x, q.key)))} />{t(`quiz.${q.key}`, { defaultValue: q.label })}</label>
                ))}
              </div>
            </fieldset>
            {(available.data?.length ?? 0) > 1 && (
              <fieldset><legend className="mb-2 text-sm font-medium text-text-2">{t("quiz.topics")} <span className="font-normal text-muted">({topics.length ? topics.length : t("quiz.allTopics")})</span></legend>
                <div className="flex max-h-32 flex-wrap gap-1.5 overflow-y-auto">
                  {available.data!.map((x) => (
                    <button key={x.topic} type="button" aria-pressed={topics.includes(x.topic)} onClick={() => setTopics((c) => toggle(c, x.topic))} className={cn("rounded-full border px-3 py-1 text-[13px] transition-colors", topics.includes(x.topic) ? "border-brass bg-brass-wash text-brass-ink" : "border-border-strong hover:bg-surface-2")}>{x.topic}</button>
                  ))}
                </div>
              </fieldset>
            )}
            <Button onClick={() => void generate()} disabled={working || !scope.hasDocs}>{working ? t("quiz.generating") : t("quiz.make")}</Button>
          </>
        )}
        {working && <div role="status" aria-live="polite"><div className="mb-1.5 text-[13px] text-muted">{job.state.message || t("quiz.generating")}</div><ProgressBar value={job.state.progress} label={t("quiz.generating")} /></div>}
        {job.state.status === "error" && <p role="alert" className="text-sm text-danger">{job.state.error}</p>}
      </Card>

      <section aria-label={t("quiz.yourQuizzes")}>
        <SectionHead title={t("quiz.yourQuizzes")} />
        {quizzes.data?.length === 0 && <p className="text-sm text-muted">{t("quiz.none")}</p>}
        <ul className={cn("overflow-hidden rounded-xl border border-border bg-surface", !quizzes.data?.length && "hidden")}>
          {quizzes.data?.map((q) => (
            <li key={q.id} className="border-t border-border first:border-t-0">
              <div className="flex items-center gap-3.5 px-[18px] py-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2"><span className="truncate font-medium">{q.title}</span><Badge tone="outline">{q.kind === "exam" ? t("quiz.exam") : t("quiz.quiz")}</Badge></div>
                  <div className="text-[13px] text-muted">
                    {t("quiz.questionsCount", { count: q.questions })}{q.time_limit_s ? " · " : ""}{q.time_limit_s ? t("quiz.timeLimit", { minutes: Math.round(q.time_limit_s / 60) }) : ""} {q.attempts ? `· ${t("quiz.attempts", { count: q.attempts })}` : ""} {q.best_score != null ? `· ${t("quiz.best", { pct: pct(q.best_score) })}` : ""}
                  </div>
                </div>
                <Link to={`/study/quiz/${q.id}`}><Button size="sm">{t("quiz.start")}</Button></Link>
                <Button size="icon" variant="ghost" aria-label={`${t("quiz.delete")}: ${q.title}`} onClick={() => void remove(q.id)}><Trash2 className="size-4" /></Button>
              </div>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
