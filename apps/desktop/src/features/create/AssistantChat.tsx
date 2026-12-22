import { ArrowRight, Check, CornerUpLeft, Cpu, Feather, FoldVertical, GraduationCap, Languages, Lightbulb, Plus, RotateCcw, Sparkles, SpellCheck, TriangleAlert, UnfoldVertical, WholeWord, X, type LucideIcon } from "lucide-react";
import { useCallback, useEffect, useImperativeHandle, useRef, useState, type ReactNode, type Ref } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { ToolMenu } from "@/components/Menu";
import { ToolButton } from "@/components/tools";
import { Button } from "@/components/ui";
import { useEngine } from "@/features/models/hooks";
import { ChangePairs } from "@/features/refine/ChangePairs";
import { blockLines, blockPairs } from "@/features/refine/lines";
import type { RefineTarget } from "@/features/refine/target";
import { NO_CONTROLS, type Controls, type InlinePart, type RefineChange, type RefineRequest, type Suggestion } from "@/features/refine/types";
import { useQuickActions, type useProofread, type useRefine } from "@/features/refine/useRefine";
import { cn } from "@/lib/cn";
import type { Block, DocSettings, Document } from "@/lib/document";
import { LANGUAGE_NAMES, LANGUAGES } from "@/lib/i18n";
import { PromptBox } from "./PromptBox";
import { stepKey, StyleMenu } from "./StyleMenu";

/** How a writing job ended, as the editor page reports it. */
export interface JobOutcome { status: "done" | "error" | "cancelled"; error: string | null; failedParts: number; doc: Document | null }

/** A request made on the slide itself: rewrite this piece of text (`n` makes each one new). Without an action, the
 *  caret goes to the message box, to say what to change. */
export interface Ask { n: number; action: string | null; target: RefineTarget }
/** Decide about a suggestion from outside the panel (the bar above the slide). */
export interface AssistantHandle { accept: () => void; discard: () => void }

type Entry =
  | { id: number; kind: "user"; text: string; context?: string }
  | { id: number; kind: "reply"; text: string; steps: string[]; seconds: number; tone?: "error" | "note"; undoTo?: number; outline?: boolean; again?: () => void };

/** A finished step reads as done: "Planning the structure…" -> "Planning the structure". */
const plain = (s: string) => s.replace(/[….]+$/u, "");
/** "Spelling." says nothing more than the "Spelling" tag next to it. */
const sameWord = (a: string, b: string) => plain(a.trim()).toLocaleLowerCase() === b.toLocaleLowerCase();
const ICONS: Record<string, LucideIcon> = { shorten: FoldVertical, expand: UnfoldVertical, simplify: Feather, formalize: GraduationCap, add_example: Lightbulb, fix_grammar: WholeWord };

/** Re-renders every second while mounted: the seconds of the live line. */
function useSeconds(since: number): number {
  const [, setN] = useState(0);
  useEffect(() => { const id = window.setInterval(() => setN((x) => x + 1), 1000); return () => window.clearInterval(id); }, []);
  return Math.max(0, Math.round((Date.now() - since) / 1000));
}

/** What was done, folded into one line that opens to the list. */
function Steps({ summary, steps }: { summary: string; steps: string[] }) {
  if (steps.length < 2) return <p className="text-[12.5px] leading-5 text-muted">{steps[0] ? `${steps[0]}. ` : ""}{summary}</p>;
  return (
    <details className="group/steps text-[12.5px] leading-5 text-muted">
      <summary className="w-fit cursor-pointer list-none rounded-sm underline decoration-border-strong underline-offset-[3px] hover:text-text [&::-webkit-details-marker]:hidden">{summary}</summary>
      <ul className="mt-1.5 space-y-1">{steps.map((s, i) => <li key={i} dir="auto" className="flex gap-2"><Check aria-hidden className="mt-[3px] size-3.5 shrink-0 text-ok" />{s}</li>)}</ul>
    </details>
  );
}

/** What the AI is doing now and for how long, after what it has done. */
function Working({ label, done, started }: { label: string; done: string[]; started: number }) {
  const { t } = useTranslation("create");
  const seconds = useSeconds(started);
  return (
    <div className="space-y-1.5">
      {done.length > 0 && <Steps summary={done.length === 1 ? done[0] ?? "" : t("assistant.stepsDone", { first: done[0], count: done.length - 1 })} steps={done} />}
      <p className="flex items-baseline gap-2 text-[14px] leading-[21px]"><span role="status" aria-live="polite" dir="auto" className="min-w-0">{label}</span><span aria-hidden className="shrink-0 text-[12.5px] tabular-nums text-muted">{t("assistant.seconds", { count: seconds })}</span></p>
    </div>
  );
}

const Warn = ({ children }: { children: ReactNode }) => <p role="note" className="mt-2.5 flex gap-2 text-[12.5px] leading-[18px] text-brass-ink"><TriangleAlert aria-hidden className="mt-px size-3.5 shrink-0" /><span>{children}</span></p>;
/** The words are the same (only their formatting changed): both versions, with nothing marked. */
const same = (blocks: Block[]): InlinePart[] => [{ op: "equal", text: blocks.flatMap(blockLines).join("\n") }];
const card = "rounded-[10px] bg-surface p-3 shadow-[0_0_0_1px_var(--border)]";

/** The presentation's assistant: one conversation for planning, writing, changing and proofreading. Every change is
 *  shown first, on the slide and here as old and new lines, and can be undone after it is accepted. */
export function AssistantChat({ ref, doc, target, slideNumber, ask, reviewing = false, activity, locked, rf, pf, autoRequest, onAutoRequestUsed, onOutline, onWrite, onStop, onRestore, onReviewOutline, onSettings, onShow }: {
  ref?: Ref<AssistantHandle>;
  doc: Document;
  /** The current slide, as a refine target. */
  target: RefineTarget | null;
  slideNumber: number;
  ask?: Ask | null;
  /** The outline is open next to this panel, with its own button to write the slides. */
  reviewing?: boolean;
  /** The writing job's current message (planning, writing slide n), or null. */
  activity: string | null;
  locked: boolean;
  rf: ReturnType<typeof useRefine>;
  pf: ReturnType<typeof useProofread>;
  autoRequest: string | null;
  onAutoRequestUsed: () => void;
  onOutline: (request: string) => Promise<JobOutcome>;
  onWrite: () => Promise<JobOutcome>;
  onStop: () => void;
  onRestore: (version: number) => Promise<unknown>;
  onReviewOutline: () => void;
  onSettings: (patch: Partial<DocSettings>) => void;
  /** Open the slide something is about. */
  onShow: (sectionId: string) => void;
}) {
  const { t } = useTranslation("create");
  const navigate = useNavigate();
  const actions = useQuickActions();
  const engine = useEngine();
  const noModel = !!engine.data && !engine.data.model_id && !engine.data.running, loading = noModel && !!engine.data?.loading;
  const [log, setLog] = useState<Entry[]>([]);
  const [draft, setDraft] = useState("");
  const [controls, setControls] = useState<Controls>(NO_CONTROLS);
  const [part, setPart] = useState<RefineTarget | null>(null); // the message is about this text, not the whole slide
  const nextId = useRef(1);
  const docRef = useRef(doc);
  docRef.current = doc;
  const lastReq = useRef<{ selection: NonNullable<typeof rf.proposal>["selection"]; req: RefineRequest; context: string } | null>(null);

  // -- the live line: what is happening now, and the steps finished so far ------------------------------------
  const label = activity ?? (rf.running ? (lastReq.current ? t("assistant.rewriting", { context: lastReq.current.context }) : t("refine.working")) : pf.running ? t("proofread.running") : null);
  const act = useRef<{ started: number; done: string[]; last: string | null }>({ started: Date.now(), done: [], last: null });
  const [, setActTick] = useState(0);
  const [lastRun, setLastRun] = useState<{ steps: string[]; seconds: number } | null>(null);
  const lastRunRef = useRef<{ steps: string[]; seconds: number } | null>(null);
  useEffect(() => {
    const a = act.current;
    if (label && !a.last) { act.current = { started: Date.now(), done: [], last: label }; setActTick((n) => n + 1); return; }
    // The generic "Writing…" that precedes "Writing slide 1 of 6" is not a step of its own.
    if (label && a.last && label !== a.last) { act.current = { ...a, done: a.last === t("outline.writing") ? a.done : [...a.done, plain(a.last)], last: label }; setActTick((n) => n + 1); return; }
    if (!label && a.last) {
      lastRunRef.current = { steps: [...a.done, plain(a.last)], seconds: Math.max(1, Math.round((Date.now() - a.started) / 1000)) };
      setLastRun(lastRunRef.current);
      act.current = { started: Date.now(), done: [], last: null };
    }
  }, [label, t]);
  /** The steps of the job that just ended. A very quick job may end before its line was ever shown: then its name. */
  const finished = (fallback: string, since: number) => {
    const a = act.current;
    if (a.last) return { steps: [...a.done, plain(a.last)], seconds: Math.max(1, Math.round((Date.now() - a.started) / 1000)) };
    const r = lastRunRef.current;
    lastRunRef.current = null;
    return r ?? { steps: [plain(fallback)], seconds: Math.max(1, Math.round((Date.now() - since) / 1000)) };
  };

  const push = useCallback((e: Omit<Extract<Entry, { kind: "user" }>, "id"> | Omit<Extract<Entry, { kind: "reply" }>, "id">) => {
    setLog((l) => [...l, { ...e, id: nextId.current++ } as Entry]);
  }, []);
  const note = (text: string, undoTo?: number) => push({ kind: "reply", text, steps: [], seconds: 0, tone: "note", undoTo });

  const busy = label !== null;
  const written = doc.sections.length > 0 && doc.sections.some((s) => s.status === "done");
  const planned = doc.sections.length > 0 && !written;
  const about = target ? t("assistant.slideChip", { n: slideNumber, title: target.sectionTitle || t("refine.untitled") }) : undefined;
  const chosen = part && part.sectionId === target?.sectionId ? part : null;
  const numberOf = (sectionId: string) => doc.sections.findIndex((s) => s.id === sectionId) + 1;

  const afterJob = (o: JobOutcome, before: number, kind: "outline" | "write", since: number, again: () => void) => {
    const { steps, seconds } = finished(kind === "outline" ? t("outline.planning") : t("outline.writing"), since);
    const d = o.doc ?? docRef.current; // the page has not re-rendered yet when the job's promise resolves
    if (o.status === "cancelled") { push({ kind: "reply", text: t("assistant.stopped"), steps, seconds, tone: "note", undoTo: d.version > before ? before : undefined }); return; } // nothing saved: nothing to undo
    if (o.status === "error") { push({ kind: "reply", text: t("outline.genError", { error: o.error ?? "" }), steps: [], seconds, tone: "error", again }); return; }
    if (kind === "outline") push({ kind: "reply", text: t("assistant.outlineReady", { count: d.sections.length }), steps, seconds, undoTo: before, outline: true });
    else push({ kind: "reply", text: o.failedParts ? t("outline.failed", { count: o.failedParts }) : t("assistant.written", { count: d.sections.length }), steps, seconds, undoTo: before, tone: o.failedParts ? "error" : undefined });
  };

  const outline = async (request: string) => {
    const before = docRef.current.version, since = Date.now();
    lastRunRef.current = null;
    push({ kind: "user", text: request });
    afterJob(await onOutline(request), before, "outline", since, () => void outline(request));
  };
  const write = async () => {
    const before = docRef.current.version, since = Date.now();
    lastRunRef.current = null;
    push({ kind: "user", text: t("studio.writeSlides") });
    afterJob(await onWrite(), before, "write", since, () => void write());
  };
  const refine = (text: string, req: RefineRequest, on: RefineTarget | null = target) => {
    if (!on?.blockIds.length) return;
    pf.discard(); setPart(null);
    const selection = { sectionId: on.sectionId, blockIds: on.blockIds, snippet: on.snippet };
    const full = { ...req, controls };
    lastReq.current = { selection, req: full, context: about ?? "" };
    push({ kind: "user", text, context: about });
    void rf.run(selection, full);
  };
  const box = useRef<HTMLTextAreaElement>(null);
  const asked = useRef(ask?.n ?? 0);
  useEffect(() => { // eslint-disable-line react-hooks/exhaustive-deps -- runs once for each new `ask`
    if (!ask || ask.n === asked.current) return;
    asked.current = ask.n;
    const name = ask.action && t(`refine.actions.${ask.action}`, { defaultValue: actions.data?.find((a) => a.key === ask.action)?.label ?? ask.action });
    if (name && !busy && !locked && !noModel) refine(name, { action: ask.action ?? undefined }, ask.target);
    else { setPart(ask.target); box.current?.focus(); }
  });
  const proofread = () => {
    rf.discard();
    push({ kind: "user", text: t("assistant.checkSpelling") });
    void pf.run();
  };

  const send = () => {
    const text = draft.trim();
    if (!text || busy || locked || noModel) return;
    setDraft("");
    if (written) refine(text, { instruction: text }, chosen ?? target);
    else void outline(text);
  };

  // Documents created from the gallery arrive with a request: plan it here, once, so it shows in the conversation.
  const auto = useRef(false);
  useEffect(() => {
    if (!autoRequest || auto.current) return;
    auto.current = true;
    onAutoRequestUsed();
    void outline(autoRequest);
  });

  const accept = async () => {
    const p = rf.proposal;
    if (!p) return;
    const before = docRef.current.version;
    if (await rf.accept(p.changes.map((c) => c.blockId))) note(t("assistant.applied"), before);
  };
  const discard = () => { rf.discard(); note(t("assistant.discarded")); };
  useImperativeHandle(ref, () => ({ accept: () => void accept(), discard }));
  const again = () => { const l = lastReq.current; rf.discard(); if (l) void rf.run(l.selection, l.req); };
  const stop = () => { if (activity) onStop(); else if (rf.running) void rf.cancel(); else if (pf.running) void pf.cancel(); };

  // -- the actions ----------------------------------------------------------------------------------------------
  const quick = [
    ...(actions.data ?? []).filter((a) => !a.needs.includes("language")).map((a) => { const name = t(`refine.actions.${a.key}`, { defaultValue: a.label }); return { key: a.key, name, icon: ICONS[a.key] ?? Sparkles, run: () => refine(name, { action: a.key }) }; }),
    { key: "spelling", name: t("assistant.checkSpelling"), icon: SpellCheck, run: proofread },
  ];
  const translate = (actions.data ?? []).find((a) => a.needs.includes("language"));
  const idle = written && !busy && !locked && target !== null && !noModel;
  const translateMenu = (wide: boolean) => translate && (
    <ToolMenu label={t(`refine.actions.${translate.key}`, { defaultValue: translate.label })} icon={Languages} value={wide ? t(`refine.actions.${translate.key}`, { defaultValue: translate.label }) : undefined} disabled={!idle}
      className={wide ? "h-auto min-h-8 w-full justify-start gap-2 whitespace-normal px-2 py-1 text-start leading-[17px] [&_svg]:shrink-0" : undefined}
      items={LANGUAGES.filter((l) => l !== doc.language).map((l) => ({ key: l, label: LANGUAGE_NAMES[l] ?? l, onSelect: () => refine(t("assistant.translateTo", { language: LANGUAGE_NAMES[l] ?? l }), { action: translate.key, params: { language: l } }) }))} />
  );

  // -- the end of the conversation is what matters -----------------------------------------------------------------
  const scroller = useRef<HTMLDivElement>(null), result = useRef<HTMLDivElement>(null);
  const answer = (!rf.running && rf.proposal) || (!pf.running && pf.result);
  const count = log.length;
  useEffect(() => {
    if (answer) result.current?.scrollIntoView({ block: "start" });
    else if (scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight;
  }, [!!answer, count, busy]); // eslint-disable-line react-hooks/exhaustive-deps

  // A button that was used is often gone or resting afterwards: the keyboard then goes on from the message box.
  const inside = useRef(false);
  useEffect(() => { if (inside.current && document.activeElement === document.body) box.current?.focus(); });

  const proposal = rf.running ? null : rf.proposal, changes = proposal?.changes ?? [];
  const lastUndo = log.findLast((e) => e.kind === "reply" && e.undoTo !== undefined)?.id;
  const lastEntry = log.at(-1);
  const empty = log.length === 0 && !busy && !answer && !rf.problem && !pf.problem;
  const choose = !loading && <Button size="sm" onClick={() => navigate("/models")}>{t("assistant.chooseModel")}</Button>;

  const issue = (s: Suggestion) => {
    const n = numberOf(s.sectionId), kind = t(`proofread.kind.${s.kind}`);
    return (
      <li key={s.id} className="group/issue relative flex items-start gap-1 px-3 py-2 hover:bg-fill">
        <button type="button" onClick={() => onShow(s.sectionId)} aria-label={t("suggest.show", { n, text: s.original })} className="min-w-0 flex-1 text-start after:absolute after:inset-0">
          <span dir="auto" className="flex flex-wrap items-center gap-x-1.5 text-[13.5px] leading-5 [overflow-wrap:anywhere]">
            <del className="rounded-sm bg-danger-wash text-danger"><span className="sr-only">{t("refine.removed")}: </span>{s.original}</del><ArrowRight aria-hidden className="size-3 shrink-0 text-muted rtl:-scale-x-100" /><ins className="rounded-sm bg-ok-wash text-ok no-underline"><span className="sr-only">{t("refine.added")}: </span>{s.suggestion}</ins>
          </span>
          <span dir="auto" className="block text-[12.5px] leading-[18px] text-muted">{t("editor.slide", { n })}. {sameWord(s.reason, kind) ? kind : s.reason}</span>
        </button>
        <span className="relative z-[1] flex"><ToolButton icon={Check} label={t("assistant.fix")} className="size-7 text-ok hover:text-ok" disabled={locked} onClick={() => void pf.accept([s.id])} /><ToolButton icon={X} label={t("assistant.skip")} className="size-7" onClick={() => pf.skip(s.id)} /></span>
      </li>
    );
  };
  const found = pf.running ? [] : pf.result?.suggestions ?? [];
  const errors = found.filter((s) => s.kind === "spelling" || s.kind === "grammar"), ideas = found.filter((s) => !errors.includes(s));
  const issues = (title: string, list: Suggestion[]) => list.length > 0 && (
    <section aria-label={title} className="overflow-hidden rounded-[10px] shadow-[0_0_0_1px_var(--border)]">
      <div className="flex min-h-9 items-center gap-2 border-b border-border ps-3 pe-1.5"><h3 className="font-sans text-[13px] font-semibold">{title}</h3>
        {list.length > 1 && <Button size="sm" variant="ghost" className="ms-auto px-2" disabled={locked} onClick={() => void pf.accept(list.map((s) => s.id))}>{t("assistant.fixAll", { count: list.length })}</Button>}</div>
      <ul className="divide-y divide-border">{list.map(issue)}</ul>
    </section>
  );
  const change = (c: RefineChange) => {
    const pairs = blockPairs([c.before], c.after);
    return (
      <div key={c.blockId}>
        <ChangePairs pairs={pairs.length ? pairs : [{ before: same([c.before]), after: same(c.after) }]} />
        {c.droppedCitations.length > 0 && <Warn>{t("refine.droppedCitations", { count: c.droppedCitations.length })}</Warn>}
        {c.drift && <Warn>{t("refine.drift")}</Warn>}
      </div>
    );
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col" onFocus={() => { inside.current = true; }} onBlur={(e) => { inside.current = !e.relatedTarget && (!e.target.isConnected || e.target.matches(":disabled")); }}>
      <div ref={scroller} role="log" aria-label={t("studio.assistant")} className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 pb-4 pt-1">
        {empty && (
          <div className="pt-1">
            <h3 className="title-serif text-[22px] leading-[27px]">{written ? t("assistant.helloWritten") : planned ? t("studio.outlineReady", { count: doc.sections.length }) : t("studio.helloDeck")}</h3>
            <p className="mt-1 text-[13.5px] leading-5 text-muted">{written ? t("assistant.helloWrittenBody") : planned ? t("studio.outlineReadyBody") : t("studio.helloBody")}</p>
            {written && (
              <div className="-mx-2 mt-3 grid grid-cols-2 gap-x-1">
                {quick.map((a) => (
                  <button key={a.key} type="button" disabled={!idle} onClick={a.run} className="flex min-h-8 items-center gap-2 rounded-tool px-2 py-1 text-start text-[13px] leading-[17px] text-text-2 hover:bg-fill hover:text-text disabled:opacity-40 [&_svg]:size-4 [&_svg]:shrink-0"><a.icon aria-hidden />{a.name}</button>
                ))}
                {translateMenu(true)}
              </div>
            )}
            {!written && !planned && (
              <ul className="-mx-2 mt-3">{[1, 2, 3].map((n) => { const s = t(`studio.suggest.presentation${n}`); return <li key={n}><button type="button" disabled={locked || noModel} onClick={() => void outline(s)} className="flex w-full gap-2.5 rounded-tool px-2 py-1.5 text-start text-[13.5px] leading-5 text-text-2 hover:bg-fill hover:text-text disabled:opacity-40"><Plus aria-hidden className="mt-0.5 size-4 shrink-0 text-brass-ink" />{s}</button></li>; })}</ul>
            )}
            {planned && !reviewing && <div className="mt-4 flex flex-wrap gap-2"><Button disabled={locked || noModel} onClick={() => void write()}>{t("studio.writeSlides")}</Button><Button variant="ghost" onClick={onReviewOutline}>{t("studio.reviewOutline")}</Button></div>}
          </div>
        )}

        {log.map((e) => e.kind === "user" ? (
          <div key={e.id} className="ms-8 flex flex-col items-end">
            <p dir="auto" className="max-w-full whitespace-pre-wrap rounded-[10px] bg-fill px-3 py-1.5 text-[14px] leading-[21px] [overflow-wrap:anywhere]">{e.text}</p>
            {e.context && <p className="mt-1 max-w-full truncate text-[12px] text-muted">{t("assistant.on", { context: e.context })}</p>}
          </div>
        ) : (
          <div key={e.id} className="space-y-1.5">
            {e.steps.length > 0 && <Steps summary={t("assistant.doneIn", { count: e.seconds })} steps={e.steps} />}
            <p dir="auto" className={cn("[overflow-wrap:anywhere]", e.tone === "error" ? "text-[14px] leading-[21px] text-danger" : e.tone === "note" ? "text-[13px] leading-5 text-muted" : "text-[14px] leading-[21px]")}>{e.text}</p>
            <div className="flex flex-wrap gap-2 empty:hidden">
              {e.outline && e === lastEntry && planned && !reviewing && !busy && <><Button size="sm" onClick={() => void write()}>{t("studio.writeSlides")}</Button><Button size="sm" variant="ghost" onClick={onReviewOutline}>{t("studio.reviewOutline")}</Button></>}
              {e.again && e === lastEntry && !busy && (noModel ? choose : <Button size="sm" variant="secondary" disabled={locked} onClick={e.again}><RotateCcw aria-hidden />{t("slide.tryAgain")}</Button>)}
              {e.undoTo !== undefined && e.id === lastUndo && !busy && !proposal && <Button size="sm" variant="secondary" disabled={locked} onClick={() => { const v = e.undoTo!; setLog((l) => l.map((x) => (x.id === e.id ? { ...x, undoTo: undefined } : x))); void onRestore(v); }}><CornerUpLeft aria-hidden className="rtl:-scale-x-100" />{t("editor.undo")}</Button>}
            </div>
          </div>
        ))}

        {label && <Working label={label} done={act.current.done} started={act.current.started} />}

        {proposal && (
          <div ref={result} className="space-y-2">
            {lastRun && <Steps summary={t("assistant.doneIn", { count: lastRun.seconds })} steps={lastRun.steps} />}
            <p className="text-[14px] leading-[21px]">{changes.length ? t("assistant.proposal") : t("refine.nothingChanged")}</p>
            {changes.length > 0 && (
              <section aria-label={t("suggest.forSlide", { n: numberOf(proposal.selection.sectionId) })} className={card}>
                <div className="mb-2 flex items-baseline gap-2"><h3 className="font-sans text-[13px] font-semibold">{t("suggest.forSlide", { n: numberOf(proposal.selection.sectionId) })}</h3>
                  {proposal.selection.sectionId !== target?.sectionId && <button type="button" onClick={() => onShow(proposal.selection.sectionId)} className="ms-auto rounded-sm text-[12.5px] text-muted underline underline-offset-[3px] hover:text-text">{t("suggest.showSlide")}</button>}</div>
                <div className="space-y-2.5 divide-y divide-border [&>*+*]:pt-2.5">{changes.map(change)}</div>
              </section>
            )}
            {proposal.skipped.filter((s) => s.reason !== "unchanged" || changes.length > 0).map((s) => <p key={s.blockId} className="text-[12.5px] leading-[18px] text-muted">{t(`refine.skipReason.${s.reason}`)}</p>)}
          </div>
        )}
        {!rf.running && !rf.proposal && rf.problem?.kind === "error" && (
          <div role="alert" className="space-y-2"><p className="text-[14px] leading-[21px] text-danger [overflow-wrap:anywhere]">{t("refine.failed", { error: rf.problem.message })}</p>{noModel ? choose : lastReq.current && <Button size="sm" variant="secondary" disabled={locked} onClick={again}><RotateCcw aria-hidden />{t("slide.tryAgain")}</Button>}</div>
        )}

        {!pf.running && pf.result && (
          <div ref={result} className="space-y-3">
            <p className="text-[14px] leading-[21px]">{found.length ? t("assistant.proofFound", { count: found.length }) : t("proofread.none")}</p>
            {issues(t("suggest.errors"), errors)}
            {issues(t("suggest.ideas"), ideas)}
            {[pf.skipped > 0 && t("proofread.skipped", { count: pf.skipped }), pf.result.failed > 0 && t("proofread.failedParts", { count: pf.result.failed }), pf.result.truncated && t("proofread.truncated")].filter(Boolean).map((x) => <p key={String(x)} className="text-[12.5px] leading-[18px] text-muted">{x}</p>)}
          </div>
        )}
        {!pf.running && pf.problem && (
          <div role="alert" className="space-y-2"><p className="text-[14px] leading-[21px] text-danger [overflow-wrap:anywhere]">{pf.problem.kind === "conflict" ? t("suggest.stale") : t("refine.failed", { error: pf.problem.message })}</p>
            {noModel ? choose : <Button size="sm" variant="secondary" disabled={locked} onClick={() => void pf.run()}><RotateCcw aria-hidden />{t("suggest.checkAgain")}</Button>}</div>
        )}
      </div>

      <div className="shrink-0 space-y-2 border-t border-border px-3 pb-3 pt-2.5">
        {proposal ? (
          <div className="space-y-2">
            {rf.problem && <p role="alert" className="text-[13px] leading-[18px] text-danger">{rf.problem.kind === "conflict" ? t("refine.conflict") : `${t("trouble.accept")} ${rf.problem.message}`}</p>}
            <div className="flex flex-wrap items-center gap-2">
              {rf.problem?.kind === "conflict" ? <Button onClick={again}>{t("refine.again")}</Button> : changes.length > 0 && <Button onClick={() => void accept()}>{t("assistant.accept")}</Button>}
              <Button variant="secondary" onClick={changes.length ? discard : rf.discard}>{t(changes.length ? "refine.discard" : "refine.close")}</Button>
              {!rf.problem && <Button variant="ghost" className="ms-auto px-2" disabled={locked || noModel} onClick={again}><RotateCcw aria-hidden />{t("slide.tryAgain")}</Button>}
            </div>
          </div>
        ) : !empty && idle && <div role="toolbar" aria-label={t("refine.quick")} className="flex flex-wrap items-center">{quick.map((a) => <ToolButton key={a.key} icon={a.icon} label={a.name} side="top" onClick={a.run} />)}{translateMenu(false)}</div>}
        {loading && !busy && <p role="status" className="flex items-center gap-2 px-1 text-[13px] leading-[19px] text-muted"><Cpu aria-hidden className="size-4 shrink-0 text-brass-ink" />{t("assistant.modelLoading")}</p>}
        {noModel && !loading && !busy && (
          <div role="status" className="flex items-start gap-2.5 rounded-[10px] bg-brass-wash p-3 text-[13px] leading-[19px]"><Cpu aria-hidden className="mt-px size-4 shrink-0 text-brass-ink" /><div className="space-y-2"><p>{t("assistant.noModel")}</p>{choose}</div></div>
        )}
        <PromptBox
          ref={box} value={draft} onChange={setDraft} onSend={send} onStop={stop} busy={busy} disabled={locked || noModel}
          label={written ? t("assistant.placeholderSlide") : t("studio.describeDeck")} sendLabel={t("assistant.send")} stopLabel={t("outline.stop")}
          about={written && (chosen
            ? <span className="inline-flex min-w-0 items-center gap-1 rounded-tool bg-brass-wash ps-2 text-brass-ink"><span className="truncate">{t("assistant.chosenText", { n: slideNumber })}</span><button type="button" aria-label={t("assistant.wholeSlide")} onClick={() => setPart(null)} className="grid size-5 shrink-0 place-items-center rounded-tool hover:text-text"><X aria-hidden className="size-3.5" /></button></span>
            : about && <span className="truncate" dir="auto">{about}</span>)}
          tools={<StyleMenu controls={controls} onControls={setControls} settings={doc.settings} onSettings={onSettings} written={written} planned={doc.sections.length > 0} disabled={locked}
            onApply={idle ? () => refine([controls.formality ? t(`refine.formalitySteps.${stepKey(controls.formality)}`) : "", controls.length ? t(`refine.lengthSteps.${stepKey(controls.length)}`) : "", controls.level ? t(`levels.${controls.level}`) : ""].filter(Boolean).join(", "), {}) : null} />}
        />
      </div>
    </div>
  );
}
