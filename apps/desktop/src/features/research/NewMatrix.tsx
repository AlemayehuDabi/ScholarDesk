import { Plus, X } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { Field, inputClass, SearchBox } from "@/components/fields";
import { FileGlyph } from "@/components/FileGlyph";
import { Failed, Loading, Window } from "@/components/page";
import { ToolButton } from "@/components/tools";
import { Button } from "@/components/ui";
import { useDocs } from "@/features/library/hooks";
import { ChooseModel, ModelNotice, type Model } from "@/features/models/ChooseModel";
import { cn } from "@/lib/cn";
import { useMatrixDefaults } from "./hooks";
import { bylineOf } from "./csl";
import { columnsOf, MOST_COLUMNS, MOST_PAPERS, type Line } from "./matrix";
import type { LibraryPaper, MatrixColumn } from "./types";

/** What was filled in. It is kept until a matrix was made of it, so closing the window or stopping loses nothing. */
export interface Form { name: string; picked: string[]; lines: Line[] | null }
export const EMPTY_FORM: Form = { name: "", picked: [], lines: null };
/** A matrix to make. */
export interface Plan { name: string; papers: { id: string; title: string }[]; columns: MatrixColumn[] }

const titleOf = (d: LibraryPaper) => d.title || d.original_name || "";

/** The window for a new matrix: which papers, and what to ask each of them. */
export function NewMatrix({ form, onForm, model, starting, error, onBuild, onClose }: {
  form: Form; onForm: (f: Form) => void; model: Model; starting: boolean; /** Why the last try did not start. */ error: string | null; onBuild: (plan: Plan) => void; onClose: () => void;
}) {
  const { t } = useTranslation("research");
  const docs = useDocs(null), defaults = useMatrixDefaults();
  const [find, setFind] = useState("");
  const by = ({ csl }: LibraryPaper) => bylineOf(csl, t("papers.etAl"));

  // papers that can be read come first; the others stay in sight and say why they cannot be chosen
  const all: LibraryPaper[] = docs.data ?? [], ready = all.filter((d) => d.status === "ready"), words = find.trim().toLocaleLowerCase();
  const shown = [...ready, ...all.filter((d) => d.status !== "ready")].filter((d) => `${titleOf(d)} ${d.original_name ?? ""} ${by(d).replace(/[\u2068\u2069]/g, "")}`.toLocaleLowerCase().includes(words));
  const picked = form.picked.filter((id) => ready.some((d) => d.id === id)), here = shown.filter((d) => d.status === "ready").map((d) => d.id);
  const every = here.length > 0 && here.every((id) => picked.includes(id));
  const pick = (ids: string[], on: boolean) => onForm({ ...form, picked: [...picked.filter((id) => !ids.includes(id)), ...(on ? ids : [])] });

  // Tab stops once at the papers, and the arrow keys go from paper to paper: there can be hundreds
  const [at, setAt] = useState(""), stop = here.includes(at) ? at : here[0];
  const walk = (e: KeyboardEvent<HTMLUListElement>) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const boxes = [...e.currentTarget.querySelectorAll<HTMLInputElement>("input:enabled")];
    boxes[boxes.indexOf(e.target as HTMLInputElement) + step]?.focus();
  };

  const lines = form.lines ?? (defaults.data?.map((c, id): Line => ({ id, key: c.key, label: t(`matrix.default.${c.key}`, { defaultValue: c.label }) })) ?? (defaults.isError ? [{ id: 0, key: null, label: "" }] : []));
  const columns = columnsOf(lines), setLines = (next: Line[]) => onForm({ ...form, lines: next });
  const list = useRef<HTMLOListElement>(null), next = useRef<{ part: "input" | "button"; at: number } | null>(null); // where the keyboard goes on after the rows changed
  useEffect(() => {
    const to = next.current;
    if (!to) return;
    next.current = null;
    const parts = list.current?.querySelectorAll<HTMLElement>(to.part) ?? [];
    parts[Math.min(to.at, parts.length - 1)]?.focus();
  });
  const add = () => { next.current = { part: "input", at: lines.length }; setLines([...lines, { id: Math.max(-1, ...lines.map((l) => l.id)) + 1, key: null, label: "" }]); };
  const remove = (i: number) => { next.current = { part: "button", at: i }; setLines(lines.filter((_, n) => n !== i)); };
  const enter = (i: number) => (e: KeyboardEvent) => {
    if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
    e.preventDefault();
    if (i < lines.length - 1) list.current?.querySelectorAll("input")[i + 1]?.focus();
    else if (lines[i]!.label.trim() && lines.length < MOST_COLUMNS) add();
  };

  const many = picked.length > MOST_PAPERS, short = picked.length === 0 ? t("matrix.needPaper") : columns.length === 0 ? t("matrix.needColumn") : "";
  const noModel = model.none && !model.loading && !model.error;
  const build = () => onBuild({ name: form.name.trim() || t("matrix.defaultName"), papers: picked.map((id) => ({ id, title: titleOf(ready.find((d) => d.id === id)!) })), columns });
  const foot = (
    <>
      {/* "Starting" is said here: a button that changed its width would let the second click of a double click hit Cancel */}
      <p role={error || many ? "alert" : starting ? "status" : undefined} className={cn("me-auto min-w-0 text-[0.8125rem] leading-[1.125rem] [overflow-wrap:anywhere]", error || many ? "text-danger" : "text-muted")}>
        {error ? t("matrix.makeFailed", { error }) : starting ? t("matrix.starting") : many ? t("matrix.tooMany", { max: MOST_PAPERS, count: picked.length }) : noModel ? t("matrix.noModel") : short}
      </p>
      <Button variant="secondary" onClick={onClose}>{t("common:actions.cancel")}</Button>
      {model.none && !model.loading ? <span className="[&_button]:h-8 [&_button]:px-3.5 [&_button]:text-sm"><ChooseModel model={model} /></span>
        : <Button disabled={!!short || many || starting || model.none} onClick={build}>{t("matrix.build", { count: picked.length })}</Button>}
    </>
  );

  return (
    <Window title={t("matrix.new")} width="min(800px,100%)" onClose={onClose} foot={foot} className="flex flex-col gap-4">
      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_264px] gap-7">
        <section aria-label={t("matrix.pick")} className="flex min-h-0 flex-col">
          <div className="flex h-5 items-baseline gap-2">
            <h3 className="font-sans text-[0.8125rem] font-medium leading-[1.125rem] text-text-2">{t("matrix.pick")}</h3>
            <span role="status" className="text-[0.8125rem] tabular-nums text-muted">{picked.length > 0 && t("matrix.chosen", { count: picked.length })}</span>
            {here.length > 0 && <button type="button" onClick={() => pick(here, !every)} className="ms-auto rounded-sm text-[0.8125rem] text-text-2 underline decoration-border-strong underline-offset-[3px] hover:text-text hover:decoration-current">{every ? t("matrix.none") : t("matrix.all")}</button>}
          </div>
          <SearchBox label={t("matrix.find")} value={find} onChange={setFind} className="mt-1.5" />
          <div className="mt-2.5 min-h-0 grow basis-[max(360px,52vh)] overflow-y-auto border-y border-border">
            {docs.isError && !docs.data ? <Failed onRetry={() => void docs.refetch()} />
            : !docs.data ? <Loading label={t("matrix.pick")} className="border-y-0" />
            : shown.length === 0 ? <p className="px-1 py-3 text-[0.875rem] leading-5 text-muted">{all.length > 0 ? t("matrix.noMatch", { query: find.trim() }) : <>{t("matrix.emptyLibrary")} <Link to="/library" className="text-text underline decoration-border-strong underline-offset-[3px] hover:decoration-current">{t("matrix.toLibrary")}</Link></>}</p>
            : (
              <ul aria-label={t("matrix.pick")} onKeyDown={walk} className="divide-y divide-border">
                {shown.map((d) => {
                  const off = d.status !== "ready", more = off ? t(d.status === "error" ? "matrix.unreadable" : "matrix.preparing") : by(d);
                  return (
                    <li key={d.id}>
                      <label title={titleOf(d)} className={cn("flex min-h-10 cursor-pointer items-start gap-2.5 px-1 py-2 hover:bg-fill", off && "cursor-not-allowed hover:bg-transparent")}>
                        <input type="checkbox" aria-labelledby={`t-${d.id}`} aria-describedby={more ? `m-${d.id}` : undefined} disabled={off} checked={picked.includes(d.id)} onChange={(e) => pick([d.id], e.target.checked)}
                          tabIndex={d.id === stop ? 0 : -1} onFocus={() => setAt(d.id)} className="mt-1 size-4 shrink-0" />
                        <span className="mt-0.5"><FileGlyph name={d.original_name ?? ""} small /></span>
                        <span className="min-w-0 text-[0.875rem] leading-5">
                          <span id={`t-${d.id}`} dir="auto" className={cn("line-clamp-2 [overflow-wrap:anywhere] [text-align:-webkit-match-parent]", off && "text-muted")}>{titleOf(d)}</span>
                          {more && <span id={`m-${d.id}`} className="line-clamp-1 text-[0.78125rem] leading-[1.125rem] text-muted [overflow-wrap:anywhere]">{more}</span>}
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </section>
        <div className="-m-1.5 flex min-h-0 flex-col overflow-y-auto p-1.5 [scroll-padding:8px]">{/* room for the ring around a field */}
          <Field label={t("matrix.name")}>{(ids) => <input {...ids} dir="auto" maxLength={120} value={form.name} placeholder={t("matrix.defaultName")} onChange={(e) => onForm({ ...form, name: e.target.value })} className={inputClass} />}</Field>
          <h3 className="mt-5 font-sans text-[0.8125rem] font-medium leading-[1.125rem] text-text-2">{t("matrix.columns")}</h3>
          <p className="mt-0.5 text-[0.78125rem] leading-[1.125rem] text-muted">{t("matrix.columnsHelp")}</p>
          <ol ref={list} aria-label={t("matrix.columns")} className="mt-2 divide-y divide-border border-y border-border">
            {lines.map((l, i) => (
              <li key={l.id} className="flex items-center gap-1 py-1 [&>span>button:hover]:text-danger">
                <input dir="auto" aria-label={t("matrix.columnLabel", { n: i + 1 })} maxLength={80} value={l.label} placeholder={t("matrix.columnPlaceholder")} onKeyDown={enter(i)}
                  onChange={(e) => setLines(lines.map((x) => (x.id === l.id ? { ...x, label: e.target.value, key: null } : x)))}
                  className="h-8 min-w-0 flex-1 rounded-tool border-0 bg-transparent px-2 text-[0.875rem] hover:bg-fill focus:bg-surface" />
                <ToolButton icon={X} side="left" label={t("matrix.removeColumn", { name: l.label.trim() || i + 1 })} disabled={lines.length <= 1} onClick={() => remove(i)} />
              </li>
            ))}
          </ol>
          {/* not before the usual questions are there: a line added first would replace them */}
          {lines.length === 0 && !defaults.data ? null : lines.length < MOST_COLUMNS ? <Button size="sm" variant="ghost" className="mt-1.5 self-start px-2" onClick={add}><Plus aria-hidden />{t("matrix.addColumn")}</Button>
            : <p className="mt-2 text-[0.78125rem] leading-[1.125rem] text-muted">{t("matrix.columnsFull", { max: MOST_COLUMNS })}</p>}
        </div>
      </div>
      {!noModel && <ModelNotice model={model} text={t("matrix.noModel")} />}
    </Window>
  );
}
