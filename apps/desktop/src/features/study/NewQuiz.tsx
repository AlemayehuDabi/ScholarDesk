import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { Check, SearchBox } from "@/components/fields";
import { NumberField } from "@/components/NumberField";
import { Failed, Loading, Window } from "@/components/page";
import { Segmented } from "@/components/tools";
import { Button } from "@/components/ui";
import { ChooseModel, ModelNotice, useModel } from "@/features/models/ChooseModel";
import { api, unwrap } from "@/lib/api";
import { cn } from "@/lib/cn";
import { useQuestionTypes } from "./hooks";
import { useMaterial } from "./quiz";
import { ScopePicker } from "./ScopePicker";

/** What to ask about, and how. No chapter chosen means all of them. */
export interface Choice { kind: "quiz" | "exam"; material: string; count: number; minutes: number; types: string[]; topics: string[] }
// the order is the order of the questions: the ones to type come last
export const FIRST: Choice = { kind: "quiz", material: "all", count: 10, minutes: 15, types: ["mcq", "true_false", "short_answer"], topics: [] };
/** How many questions the backend takes. */
const LIMITS = { quiz: [1, 60], exam: [3, 80] } as const;

const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
const name = "text-[0.8125rem] font-medium leading-[1.125rem] text-text-2";
const field = "h-9 rounded-control border-border-strong px-3 py-0 text-[0.875rem]";

/** The chapters of the chosen material, each readable to its end. */
function Chapters({ topics, chosen, find, onFind, onChange }: { topics: string[]; chosen: string[]; find: string; onFind: (v: string) => void; onChange: (v: string[]) => void }) {
  const { t } = useTranslation("study");
  const words = find.trim().toLocaleLowerCase(), shown = topics.filter((x) => x.toLocaleLowerCase().includes(words));
  return (
    <>
      <SearchBox label={t("quiz.findTopic")} value={find} onChange={onFind} />
      <ul aria-labelledby="chapters" className="mt-2 min-h-0 flex-1 overflow-y-auto border-y border-border px-2 py-1">
        {!words && <li><Check checked={chosen.length === 0} onChange={() => onChange([])}>{t("quiz.allTopics")}</Check></li>}
        {shown.map((x) => <li key={x}><Check checked={chosen.includes(x)} onChange={() => onChange(toggle(chosen, x))}>{x}</Check></li>)}
        {shown.length === 0 && <li className="py-2 text-[0.84375rem] text-muted">{t("quiz.noTopic")}</li>}
      </ul>
    </>
  );
}

/** A new quiz or exam: how it is asked on one side, which chapters it comes from on the other. What was chosen is kept
 *  outside, so the window opens again as it was left. */
export function NewQuiz({ choice, onChange, onMake, onClose }: { choice: Choice; onChange: (c: Choice) => void; onMake: (c: Choice) => void; onClose: () => void }) {
  const { t } = useTranslation("study");
  const navigate = useNavigate(), scope = useMaterial(), types = useQuestionTypes(), model = useModel();
  const [find, setFind] = useState("");
  const form = useRef<HTMLFormElement>(null);
  // It opens on its first choice, not on the list under it.
  useEffect(() => { form.current?.querySelector<HTMLElement>("[role=radio][aria-checked=true]")?.focus(); }, [scope.hasDocs]);
  const set = (patch: Partial<Choice>) => onChange({ ...choice, ...patch });
  const { kind, count } = choice, [least, most] = LIMITS[kind];
  const material = scope.nameOf(choice.material) === null ? "all" : choice.material, body = scope.toBody(material); // a document chosen earlier may be gone
  const chapters = useQuery({
    queryKey: ["study", "topics", material], enabled: scope.hasDocs,
    queryFn: async () => unwrap(await (await api()).GET("/api/v1/study/topics", { params: { query: { doc_ids: body.doc_ids?.join(",") ?? null, collection_id: body.collection_id ?? null } } })) as unknown as { topic: string }[],
  });
  const names = chapters.data?.map((x) => x.topic), topics = names ? choice.topics.filter((x) => names.includes(x)) : choice.topics;
  const ready = !model.none && choice.types.length > 0 && names?.length !== 0;
  // Escape belongs to what is open in the window first: a menu, then the words being looked for
  const close = () => {
    if (document.querySelector("[role=menu]")) return;
    if (find && document.activeElement?.getAttribute("role") === "searchbox") setFind(""); else onClose();
  };
  const cancel = <Button variant="secondary" onClick={onClose}>{t("common:actions.cancel")}</Button>;

  if (!scope.hasDocs) return (
    <Window title={t("quiz.new")} onClose={onClose} width="min(480px,100%)" foot={<>{cancel}{scope.bare && <Button onClick={() => navigate("/library")}>{t("quiz.openLibrary")}</Button>}</>}>
      {scope.failed ? <Failed onRetry={scope.retry} /> : scope.loaded ? <p className="text-[0.875rem] leading-[1.3125rem]">{t(scope.busy ? "quiz.docsBusy" : "quiz.emptyNoDocs")}</p> : <Loading label={t("quiz.loading")} rows={3} />}
    </Window>
  );
  const foot = (
    <>
      <ModelNotice model={model} text={t("quiz.noModel")} className="me-auto py-1.5" />
      {cancel}
      {model.none && !model.loading ? <span className="[&_button]:h-8 [&_button]:px-3.5 [&_button]:text-sm"><ChooseModel model={model} /></span>
        : <Button type="submit" form="new-quiz" disabled={!ready}>{t("quiz.make", { count })}</Button>}
    </>
  );
  return (
    <Window title={t("quiz.new")} onClose={close} width="min(784px,100%)" foot={foot} className="grid grid-cols-[min(19rem,48%)_minmax(0,1fr)] gap-x-7">
      <form ref={form} id="new-quiz" className="space-y-5" onSubmit={(e) => { e.preventDefault(); if (ready) onMake({ ...choice, material, topics }); }}>
        {/* the two go under each other where their names do not fit side by side */}
        <Segmented label={t("quiz.new")} value={kind} onChange={(k) => set({ kind: k, count: k === "exam" ? Math.max(count, 10) : Math.min(count, LIMITS.quiz[1]) })} className="w-full [&_button]:px-1.5"
          options={[{ value: "quiz", label: t("quiz.kindQuiz") }, { value: "exam", label: t("quiz.kindExam") }]} />
        <ScopePicker value={material} onChange={(v) => { set({ material: v, topics: [] }); setFind(""); }} options={scope} />
        <div className="grid grid-cols-2 items-end gap-3">
          {/* alone, its name may run over both columns while the field stays as wide as beside the minutes */}
          <label className={cn("grid gap-1.5", kind === "quiz" && "col-span-2")}><span className={name}>{t("quiz.questions")}</span><NumberField label={t("quiz.questions")} value={count} onChange={(n) => set({ count: n })} min={least} max={most} className={cn(field, kind === "quiz" && "w-[calc(50%-6px)]")} /></label>
          {kind === "exam" && <label className="grid gap-1.5"><span className={name}>{t("quiz.minutes")}</span><NumberField label={t("quiz.minutes")} value={choice.minutes} onChange={(n) => set({ minutes: n })} min={1} max={300} className={field} /></label>}
        </div>
        <fieldset>
          <legend className={name}>{t("quiz.types")}</legend>
          <div className="mt-0.5">{(types.data ?? FIRST.types.map((key) => ({ key, label: key }))).map((q) => <Check key={q.key} checked={choice.types.includes(q.key)} onChange={() => set({ types: toggle(choice.types, q.key) })}>{t(`quiz.${q.key}`, { defaultValue: q.label })}</Check>)}</div>
          {choice.types.length === 0 && <p role="alert" className="text-[0.78125rem] leading-[1.125rem] text-danger">{t("quiz.typesNone")}</p>}
        </fieldset>
      </form>
      {/* as tall as the choices beside it, taller when the window has room and there are chapters to fill it */}
      <div className="relative" style={{ minHeight: `max(360px, min(${((names?.length ?? 20) + 1) * 32 + 80}px, 100dvh - 300px, 520px))` }}>{/* until they are known: many, so it does not jump */}
        <div className="absolute inset-0 flex flex-col">
          <p className="flex items-baseline gap-3 pb-1.5"><span id="chapters" className={name}>{t("quiz.topics")}</span>{names && topics.length > 0 && <span className="ms-auto text-[0.78125rem] leading-[1.125rem] tabular-nums text-muted">{t("quiz.someTopics", { n: topics.length, total: names.length })}</span>}</p>
          {names && names.length > 1 ? <Chapters topics={names} chosen={topics} find={find} onFind={setFind} onChange={(v) => set({ topics: v })} />
            : names ? <p className="text-[0.875rem] leading-5 text-muted">{names[0] ? t("quiz.oneTopic", { name: names[0] }) : t("quiz.noText")}</p>
            : chapters.isError ? <Failed onRetry={() => void chapters.refetch()} /> : <Loading label={t("quiz.loading")} rows={5} />}
        </div>
      </div>
    </Window>
  );
}
