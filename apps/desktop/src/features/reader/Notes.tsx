import { useQueryClient } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Empty, Failed, Loading } from "@/components/page";
import { ToolButton } from "@/components/tools";
import { Button } from "@/components/ui";
import { api, unwrap } from "@/lib/api";
import { cn } from "@/lib/cn";
import type { Annotation } from "./types";

/** The order of the library: by page, then as they were made. */
const inOrder = (all: Annotation[]) => [...all].sort((a, b) => (a.page ?? 0) - (b.page ?? 0) || (a.created_at ?? "").localeCompare(b.created_at ?? ""));

/** Changing highlights. What the reader shows changes at once; what the library did not take is put back. */
export function useHighlights(docId: string) {
  const qc = useQueryClient();
  // what was typed and is not in the library yet, so that a highlight deleted and brought back still has it
  const drafts = useRef(new Map<string, string>());
  const draft = useCallback((id: string) => drafts.current.get(id), []);
  const keep = useCallback((id: string, note: string) => void drafts.current.set(id, note), []);
  // while the list is not there, one highlight must not stand in for all of them: it is asked for again
  const set = useCallback((change: (all: Annotation[]) => Annotation[]) => {
    const queryKey = ["annotations", docId];
    if (qc.getQueryData(queryKey)) qc.setQueryData<Annotation[]>(queryKey, (all) => inOrder(change(all!)));
    else void qc.invalidateQueries({ queryKey });
  }, [qc, docId]);
  const add = useCallback(async (a: Pick<Annotation, "page" | "rects" | "quote" | "note" | "color" | "created_at">) => {
    const made = unwrap(await (await api()).POST("/api/v1/library/{doc_id}/annotations", { params: { path: { doc_id: docId } }, body: { page: a.page, rects: a.rects, quote: a.quote, note: a.note, color: a.color } })) as unknown as Annotation;
    set((all) => [...all, { ...made, created_at: a.created_at ?? made.created_at }]); // one brought back stands where it stood
    return made;
  }, [docId, set]);
  const remove = useCallback(async (a: Annotation) => {
    set((all) => all.filter((x) => x.id !== a.id));
    try { unwrap(await (await api()).DELETE("/api/v1/annotations/{aid}", { params: { path: { aid: a.id } } })); } catch (e) { set((all) => [...all, a]); throw e; }
  }, [set]);
  const write = useCallback(async (a: Annotation, note: string) => {
    unwrap(await (await api()).PUT("/api/v1/annotations/{aid}", { params: { path: { aid: a.id } }, body: { page: a.page, rects: a.rects, quote: a.quote, note, color: a.color } }));
    if (drafts.current.get(a.id) === note) drafts.current.delete(a.id);
    set((all) => all.map((x) => (x.id === a.id ? { ...x, note } : x)));
  }, [set]);
  return useMemo(() => ({ add, remove, write, draft, keep }), [add, remove, write, draft, keep]);
}
type Highlights = ReturnType<typeof useHighlights>;

/** The note under a highlight: plain text until it is clicked. It saves itself while typing rests and when it is left. */
function NoteField({ a, last, onUse, highlights: { write, keep } }: { a: Annotation; /** The note used last says whether it is saved. */ last: boolean; onUse: () => void; highlights: Highlights }) {
  const { t } = useTranslation("reader");
  const [text, setText] = useState(a.note);
  const [state, setState] = useState<"rest" | "saving" | "saved" | "failed">("rest");
  const now = useRef({ text, saved: a.note, busy: false, a, write });
  Object.assign(now.current, { text, a, write });
  const save = useCallback(async () => {
    const n = now.current;
    if (n.busy || n.text === n.saved) return;
    n.busy = true; setState("saving");
    const sent = n.text;
    try { await n.write(n.a, sent); n.saved = sent; setState("saved"); } catch { setState("failed"); }
    n.busy = false;
    if (n.saved === sent && n.text !== sent) void save(); // typed on while it was being saved
  }, []);
  useEffect(() => { if (text === now.current.saved) return; const id = window.setTimeout(() => void save(), 800); return () => window.clearTimeout(id); }, [text, save]);
  useEffect(() => () => void save(), [save]); // leaving the document loses nothing
  const line = "col-start-1 row-start-1 min-h-8 w-full min-w-0 whitespace-pre-wrap px-2 py-1.5 text-[0.84375rem] leading-5 [overflow-wrap:anywhere]";
  return (
    <div className="mt-1 rounded-tool focus-within:bg-surface focus-within:shadow-[0_0_0_1.5px_var(--brass),0_0_0_4px_var(--brass-wash)] hover:bg-fill focus-within:hover:bg-surface">
      <div className="grid grid-cols-[minmax(0,1fr)]">
        <span aria-hidden className={cn(line, "invisible")}>{text}{"\u200b"}</span>{/* gives the field its height */}
        <textarea rows={1} dir={text ? "auto" : undefined} aria-label={t("noteOn", { quote: a.quote })} placeholder={t("notePlaceholder")} value={text} onFocus={onUse} onChange={(e) => { setText(e.target.value); keep(a.id, e.target.value); if (state !== "rest") setState("rest"); }} onBlur={() => void save()}
          onKeyDown={(e) => { if (e.key === "Escape") e.currentTarget.blur(); }}
          className={cn(line, "sd-bare block resize-none overflow-hidden border-0 bg-transparent text-text shadow-none focus:shadow-none")} />
      </div>
      {(last || state === "failed") && state !== "rest" && (
        <p role={state === "failed" ? "alert" : "status"} className={cn("flex items-center gap-2 px-2 pb-1.5 text-[0.78125rem] leading-[1.125rem]", state === "failed" ? "text-danger" : "text-muted")}>
          {t(state === "failed" ? "notSaved" : state)}
          {state === "failed" && <button type="button" className="rounded-sm font-medium text-text underline underline-offset-2" onClick={() => { onUse(); void save(); }}>{t("common:actions.retry")}</button>}
        </p>
      )}
    </div>
  );
}

/** Every highlight as one line of an index: its page, its words, and what was noted on it. */
export const Notes = memo(function Notes({ all, failed, onRetry, highlights, canHighlight, chosen, onGo }: {
  all: Annotation[] | undefined; failed: boolean; onRetry: () => void;
  highlights: Highlights;
  /** Words can be highlighted in this document. */
  canHighlight: boolean;
  chosen: string | null;
  /** Shows the place in the document, where there is one. */
  onGo?: (a: Annotation) => void;
}) {
  const { t } = useTranslation("reader");
  const [used, setUsed] = useState<string | null>(null);
  const [gone, setGone] = useState<{ a: Annotation; at: number; held: boolean; h: number } | null>(null);
  const [problem, setProblem] = useState<{ text: string; again: () => void } | null>(null);
  const list = useRef<HTMLUListElement>(null);
  const [back, setBack] = useState<string | null>(null);
  useEffect(() => { if (!gone || gone.held) return; const id = window.setTimeout(() => setGone(null), 8000); return () => window.clearTimeout(id); }, [gone]);
  useEffect(() => { if (back) list.current?.querySelector<HTMLElement>(`[data-note="${back}"] :is(button, textarea)`)?.focus(); }, [back]);
  if (failed && !all) return <div className="px-4 pt-1"><Failed onRetry={onRetry}>{t("notesFailed")}</Failed></div>;
  if (!all) return <Loading label={t("notesLoading")} rows={4} className="mx-4" />;
  const remove = (was: Annotation, at: number, keys: boolean, h = 0) => {
    const a = { ...was, note: highlights.draft(was.id) ?? was.note };
    setProblem(null); setGone({ a, at, held: keys, h });
    highlights.remove(a).catch(() => { setGone(null); setProblem({ text: t("notDeleted"), again: () => remove(a, at, keys) }); });
  };
  const putBack = (a: Annotation, keys: boolean) => {
    setGone(null); setProblem(null);
    highlights.add(a).then((made) => { if (keys) setBack(made.id); }, () => setProblem({ text: t("notRestored"), again: () => putBack(a, keys) }));
  };
  const undo = gone && (
    // it keeps the height of the note, so the next one does not slide under the pointer; reached with the keyboard, it
    // waits until the keyboard leaves it
    <li key="gone" style={{ minHeight: gone.h }} className={cn("flex items-start gap-2 px-4 py-2.5 text-[0.8125rem] leading-7 text-muted", gone.at > 0 && "border-t border-border")} onBlur={() => setGone((g) => g && { ...g, held: false })}>
      <span role="status" className="min-w-0 flex-1">{t("deleted")}</span><Button size="sm" variant="secondary" autoFocus={gone.held} onClick={(e) => putBack(gone.a, e.detail === 0)}>{t("common:actions.undo")}</Button>
    </li>
  );
  const rows = all.map((a, i) => {
    const place = onGo && a.page !== null;
    // the rule and the alignment follow the app's direction, as the page number does; the words keep their own
    const words = <span className="line-clamp-6 [overflow-wrap:anywhere]"><bdi>{a.quote}</bdi></span>, look = "read block w-full border-s-2 border-brass ps-3 text-start text-[0.96875rem] italic leading-[1.375rem]";
    return (
      <li key={a.id} data-note={a.id} aria-current={chosen === a.id || undefined} className={cn("group/note relative grid grid-cols-[34px_minmax(0,1fr)] py-3 pe-4 ps-4", i > 0 && "border-t border-border", chosen === a.id && "bg-brass-wash")}>
        <span aria-hidden className="pt-px text-[0.78125rem] leading-5 tabular-nums text-brass-ink">{a.page !== null && t("pageShort", { n: a.page })}</span>
        <div className="min-w-0">
          <blockquote>{place ? <button type="button" aria-label={t("goTo", { n: a.page, quote: a.quote })} onClick={() => onGo(a)} className={cn(look, "rounded-e-[3px] hover:bg-fill")}>{words}</button> : <span className={look}>{words}</span>}</blockquote>
          <div className="-ms-2 me-6"><NoteField a={a} last={used === a.id} onUse={() => setUsed(a.id)} highlights={highlights} /></div>
        </div>
        <span className="absolute bottom-2.5 end-2 opacity-0 transition-opacity focus-within:opacity-100 group-hover/note:opacity-100 [@media(hover:none)]:opacity-100">
          <ToolButton icon={Trash2} label={t("deleteNote")} side="left" className="size-7 text-muted hover:text-danger" onClick={(e) => remove(a, i, e.detail === 0, e.currentTarget.closest("li")?.offsetHeight)} />
        </span>
      </li>
    );
  });
  if (undo) rows.splice(Math.min(gone.at, rows.length), 0, undo);
  return (
    <>
      {problem && <div className="px-4 pb-2"><Failed onRetry={problem.again}>{problem.text}</Failed></div>}
      {rows.length ? <ul ref={list} aria-label={t("notes")} className="pb-4">{rows}</ul>
        : <Empty className="py-10 [&_h2]:text-[1.125rem] [&_h2]:leading-6" title={t(canHighlight ? "noNotes" : "noHighlights")} body={t(canHighlight ? "noNotesHelp" : "noHighlightsHelp")} />}
    </>
  );
});
