import { Button } from "@astryxdesign/core/Button";
import { ChatComposer, ChatComposerInput, ChatLayout, ChatMessage, ChatMessageBubble, ChatMessageList } from "@astryxdesign/core/Chat";
import { Collapsible } from "@astryxdesign/core/Collapsible";
import { DropdownMenu, DropdownMenuItem } from "@astryxdesign/core/DropdownMenu";
import { Icon } from "@astryxdesign/core/Icon";
import { HStack, StackItem, VStack } from "@astryxdesign/core/Layout";
import { Selector } from "@astryxdesign/core/Selector";
import { Heading, Text } from "@astryxdesign/core/Text";
import { Token } from "@astryxdesign/core/Token";
import { Check, CornerUpLeft, Languages, Presentation, SlidersHorizontal, Sparkles, SpellCheck, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { LANGUAGE_NAMES, LANGUAGES } from "@/lib/i18n";
import type { Document } from "@/lib/document";
import { DiffText } from "@/features/refine/ReviewChanges";
import type { RefineTarget } from "@/features/refine/target";
import { NO_CONTROLS, controlsActive, type Controls, type RefineRequest } from "@/features/refine/types";
import { useQuickActions, type useProofread, type useRefine } from "@/features/refine/useRefine";

/** How a writing job ended, as the editor page reports it. */
export interface JobOutcome { status: "done" | "error" | "cancelled"; error: string | null; failedParts: number; doc: Document | null }

/** A request made on the slide itself: rewrite this piece of text (`n` makes each one new). Without an action, the
 *  caret goes to the message box, to say what to change. */
export interface Ask { n: number; action: string | null; target: RefineTarget }

type Entry =
  | { id: number; kind: "user"; text: string; context?: string }
  | { id: number; kind: "reply"; text: string; steps: string[]; seconds: number; tone?: "error" | "note"; undoTo?: number; outline?: boolean };

/** A finished step reads as done: "Planning the structure…" -> "Planning the structure". */
const plain = (s: string) => s.replace(/[….]+$/u, "");
/** "Spelling." says nothing more than the "Spelling" tag next to it. */
const sameWord = (a: string, b: string) => plain(a.trim()).toLocaleLowerCase() === b.toLocaleLowerCase();
const STEPS = [-2, -1, 0, 1, 2] as const;
const stepKey = (v: number) => (v < 0 ? `n${-v}` : v > 0 ? `p${v}` : "zero");
const LEVELS = ["school", "undergrad", "graduate", "expert"] as const;

/** Re-renders on an interval while mounted: drives the dots and the seconds of the live line. */
function useTick(ms: number): number {
  const [n, setN] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setN((x) => x + 1), ms);
    return () => window.clearInterval(id);
  }, [ms]);
  return n;
}

/** Three small dots, one brighter at a time: "still working", without a bar or a spinner. */
function Dots() {
  const n = useTick(400);
  return (
    <span aria-hidden className="inline-flex shrink-0 gap-0.5">
      {[0, 1, 2].map((i) => <Text key={i} type="supporting" weight="bold" color={n % 3 === i ? "accent" : "disabled"}>•</Text>)}
    </span>
  );
}

/** One quiet line that opens to the list of steps that are already done. */
function Steps({ summary, steps }: { summary: string; steps: string[] }) {
  if (steps.length === 0) return <Text type="supporting" color="secondary">{summary}</Text>;
  return (
    <Collapsible defaultIsOpen={false} trigger={<Text type="supporting" color="secondary" maxLines={1} dir="auto">{summary}</Text>}>
      <VStack gap={1}>
        {steps.map((s, i) => (
          <HStack key={i} gap={2} vAlign="center">
            <Icon icon={Check} size="xsm" color="secondary" />
            <Text type="supporting" color="secondary" dir="auto">{s}</Text>
          </HStack>
        ))}
      </VStack>
    </Collapsible>
  );
}

/** What is done (one line), then dots, what is happening right now and the seconds. Small and muted, like a
 *  thought, not a progress bar. */
function Working({ label, done, started }: { label: string; done: string[]; started: number }) {
  const { t } = useTranslation("create");
  useTick(1000);
  const secs = Math.max(0, Math.round((Date.now() - started) / 1000));
  return (
    <ChatMessage sender="assistant">
      <ChatMessageBubble variant="ghost">
        <VStack gap={1.5}>
          {done.length > 0 && <Steps summary={done.length === 1 ? done[0] ?? "" : t("assistant.stepsDone", { first: done[0], count: done.length - 1 })} steps={done} />}
          <HStack gap={2} vAlign="center">
            <Dots />
            <span role="status" aria-live="polite" className="min-w-0">
              <Text type="supporting" color="secondary" maxLines={1} dir="auto">{label}</Text>
            </span>
            <Text type="supporting" color="disabled" hasTabularNumbers>{t("assistant.seconds", { count: secs })}</Text>
          </HStack>
        </VStack>
      </ChatMessageBubble>
    </ChatMessage>
  );
}

function Bubble({ children }: { children: React.ReactNode }) {
  return <ChatMessage sender="assistant"><ChatMessageBubble variant="ghost"><VStack gap={2}>{children}</VStack></ChatMessageBubble></ChatMessage>;
}

/** The presentation Assistant (D-024 follow-up): one conversation for planning, writing, refining and
 *  proofreading. While the AI works it shows only what it is doing now; every change is reviewed first and can be
 *  undone from the message. */
export function AssistantChat({ doc, target, slideNumber, ask, reviewing = false, activity, locked, rf, pf, autoRequest, onAutoRequestUsed, onOutline, onWrite, onStop, onRestore, onReviewOutline }: {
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
  onRestore: (version: number) => Promise<void>;
  onReviewOutline: () => void;
}) {
  const { t } = useTranslation("create");
  const actions = useQuickActions();
  const [log, setLog] = useState<Entry[]>([]);
  const [draft, setDraft] = useState("");
  const [adjust, setAdjust] = useState(false);
  const [controls, setControls] = useState<Controls>(NO_CONTROLS);
  const [skipped, setSkipped] = useState<Set<string>>(new Set());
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

  const busy = label !== null;
  const written = doc.sections.length > 0 && doc.sections.some((s) => s.status === "done");
  const planned = doc.sections.length > 0 && !written;
  const chip = target ? t("assistant.slideChip", { n: slideNumber, title: target.sectionTitle || t("refine.untitled") }) : undefined;

  const afterJob = (o: JobOutcome, before: number, kind: "outline" | "write", since: number) => {
    const { steps, seconds } = finished(kind === "outline" ? t("outline.planning") : t("outline.writing"), since);
    const d = o.doc ?? docRef.current; // the page has not re-rendered yet when the job's promise resolves
    if (o.status === "cancelled") { push({ kind: "reply", text: t("assistant.stopped"), steps, seconds, tone: "note", undoTo: d.version > before ? before : undefined }); return; } // nothing saved: nothing to undo
    if (o.status === "error") { push({ kind: "reply", text: t("outline.genError", { error: o.error ?? "" }), steps, seconds, tone: "error" }); return; }
    if (kind === "outline") push({ kind: "reply", text: t("assistant.outlineReady", { count: d.sections.length }), steps, seconds, undoTo: before, outline: true });
    else push({ kind: "reply", text: o.failedParts ? t("outline.failed", { count: o.failedParts }) : t("assistant.written", { count: d.sections.length }), steps, seconds, undoTo: before, tone: o.failedParts ? "error" : undefined });
  };

  const outline = async (request: string) => {
    const before = docRef.current.version;
    const since = Date.now();
    lastRunRef.current = null;
    push({ kind: "user", text: request });
    afterJob(await onOutline(request), before, "outline", since);
  };
  const write = async () => {
    const before = docRef.current.version;
    const since = Date.now();
    lastRunRef.current = null;
    push({ kind: "user", text: t("studio.writeSlides") });
    afterJob(await onWrite(), before, "write", since);
  };
  const refine = (text: string, req: RefineRequest, on: RefineTarget | null = target) => {
    if (!on?.blockIds.length) return;
    pf.discard(); setSkipped(new Set());
    const selection = { sectionId: on.sectionId, blockIds: on.blockIds, snippet: on.snippet };
    const full = { ...req, controls };
    lastReq.current = { selection, req: full, context: chip ?? "" };
    push({ kind: "user", text, context: chip });
    void rf.run(selection, full);
  };
  const asked = useRef(ask?.n ?? 0);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ask || ask.n === asked.current) return;
    asked.current = ask.n;
    const name = ask.action && t(`refine.actions.${ask.action}`, { defaultValue: actions.data?.find((a) => a.key === ask.action)?.label ?? ask.action });
    if (name && !busy && !locked) refine(name, { action: ask.action ?? undefined }, ask.target);
    else box.current?.querySelector<HTMLElement>("[contenteditable=true], textarea")?.focus();
  });
  const proofread = () => {
    rf.discard(); setSkipped(new Set());
    push({ kind: "user", text: t("assistant.checkSpelling") });
    void pf.run();
  };

  const send = (value: string) => {
    const text = value.trim();
    if (!text || busy || locked) return;
    setDraft("");
    if (written) refine(text, { instruction: text });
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
    if (await rf.accept(p.changes.map((c) => c.blockId))) push({ kind: "reply", text: t("assistant.applied"), steps: [], seconds: 0, tone: "note", undoTo: before });
  };
  const discard = () => { rf.discard(); push({ kind: "reply", text: t("assistant.discarded"), steps: [], seconds: 0, tone: "note" }); };

  const stop = () => { if (activity) onStop(); else if (rf.running) void rf.cancel(); else if (pf.running) void pf.cancel(); };

  // -- what goes above the composer ----------------------------------------------------------------------------
  const quick = (actions.data ?? []).filter((a) => !a.needs.includes("language"));
  const translate = (actions.data ?? []).find((a) => a.needs.includes("language"));
  const showChips = written && !busy && !locked && target !== null;
  const lastIsOutline = (() => { const e = log[log.length - 1]; return e?.kind === "reply" && e.outline === true; })();
  const proofOpen = (pf.result?.suggestions ?? []).filter((s) => !skipped.has(s.id));

  const stepOptions = (key: "formality" | "length") => STEPS.map((v) => ({ value: String(v), label: t(`refine.${key}Steps.${stepKey(v)}`) }));
  const drawer = adjust ? (
    <VStack gap={2}>
      <HStack gap={2}>
        <StackItem size="fill"><Selector size="sm" label={t("refine.formality")} value={String(controls.formality)} onChange={(v) => setControls({ ...controls, formality: Number(v ?? 0) })} options={stepOptions("formality")} /></StackItem>
        <StackItem size="fill"><Selector size="sm" label={t("refine.length")} value={String(controls.length)} onChange={(v) => setControls({ ...controls, length: Number(v ?? 0) })} options={stepOptions("length")} /></StackItem>
      </HStack>
      <HStack gap={2} vAlign="end">
        <StackItem size="fill">
          <Selector size="sm" label={t("refine.level")} value={controls.level ?? ""} onChange={(v) => setControls({ ...controls, level: (v || null) as Controls["level"] })}
            options={[{ value: "", label: t("refine.levelKeep") }, ...LEVELS.map((l) => ({ value: l as string, label: t(`levels.${l}`) }))]} />
        </StackItem>
        <Button size="sm" variant="secondary" label={t("assistant.applyAdjust")} isDisabled={!controlsActive(controls) || busy || !target || !written}
          onClick={() => refine([controls.formality ? t(`refine.formalitySteps.${stepKey(controls.formality)}`) : "", controls.length ? t(`refine.lengthSteps.${stepKey(controls.length)}`) : "", controls.level ? t(`levels.${controls.level}`) : ""].filter(Boolean).join(" · "), {})} />
      </HStack>
    </VStack>
  ) : undefined;

  const composer = (
    // Opaque, so the conversation scrolling under the sticky composer never shows through the quick actions.
    <VStack ref={box} gap={2} className="bg-surface pt-2">
      {showChips && (
        <HStack gap={1} wrap="wrap">
          {quick.map((a) => {
            const name = t(`refine.actions.${a.key}`, { defaultValue: a.label });
            return <Token key={a.key} size="sm" label={name} icon={<Icon icon={Sparkles} size="xsm" />} onClick={() => refine(name, { action: a.key })} />;
          })}
          {translate && (
            <DropdownMenu button={{ label: t(`refine.actions.${translate.key}`, { defaultValue: translate.label }), variant: "ghost", size: "sm", icon: <Icon icon={Languages} size="xsm" /> }} menuWidth={200} menuMaxHeight={320}>
              {LANGUAGES.filter((l) => l !== doc.language).map((l) => (
                <DropdownMenuItem key={l} label={LANGUAGE_NAMES[l] ?? l}
                  onClick={() => refine(t("assistant.translateTo", { language: LANGUAGE_NAMES[l] ?? l }), { action: translate.key, params: { language: l } })} />
              ))}
            </DropdownMenu>
          )}
          <Token size="sm" label={t("assistant.checkSpelling")} icon={<Icon icon={SpellCheck} size="xsm" />} onClick={proofread} />
        </HStack>
      )}
      <ChatComposer
        density="compact"
        value={draft}
        onChange={setDraft}
        onSubmit={send}
        isStopShown={busy}
        onStop={stop}
        isDisabled={locked && !busy}
        placeholder={written ? t("assistant.placeholderSlide") : t("studio.describeDeck")}
        input={<ChatComposerInput label={written ? t("assistant.placeholderSlide") : t("studio.describeDeck")} className="sd-bare" />}
        headerActions={written && chip ? <Token size="sm" label={chip} icon={<Icon icon={Presentation} size="xsm" />} /> : undefined}
        drawer={drawer}
        footerActions={written ? (
          <Button size="sm" variant="ghost" isIconOnly label={t("assistant.adjust")} tooltip={t("assistant.adjust")} icon={<Icon icon={adjust ? X : SlidersHorizontal} size="sm" />} onClick={() => setAdjust((a) => !a)} />
        ) : undefined}
      />
      <Text type="supporting" color="secondary">{t("studio.privacy")}</Text>
    </VStack>
  );

  const empty = log.length === 0 && !busy;
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-auto">
      <ChatLayout
        density="compact"
        composer={composer}
        emptyState={
          <VStack gap={3} padding={6}>
            <Heading level={2} justify="center">{written ? t("assistant.helloWritten") : planned ? t("studio.outlineReady", { count: doc.sections.length }) : t("studio.helloDeck")}</Heading>
            <Text type="supporting" color="secondary" justify="center">{written ? t("assistant.helloWrittenBody") : planned ? t("studio.outlineReadyBody") : t("studio.helloBody")}</Text>
            {!written && !planned && (
              <HStack gap={1} wrap="wrap" hAlign="center">
                {[1, 2, 3].map((n) => { const s = t(`studio.suggest.presentation${n}`); return <Token key={n} size="sm" label={s} onClick={() => void outline(s)} />; })}
              </HStack>
            )}
            {planned && !reviewing && <HStack gap={2} hAlign="center"><Button size="sm" variant="primary" label={t("studio.writeSlides")} onClick={() => void write()} /><Button size="sm" variant="ghost" label={t("studio.reviewOutline")} onClick={onReviewOutline} /></HStack>}
          </VStack>
        }
      >
        {empty ? null : (
          <ChatMessageList density="compact" gap={3} isStreaming={busy}>
            {log.map((e) => e.kind === "user" ? (
              <ChatMessage key={e.id} sender="user">
                <ChatMessageBubble metadata={e.context ? <Text type="supporting" color="secondary">{t("assistant.on", { context: e.context })}</Text> : undefined}>
                  <Text type="inherit" dir="auto">{e.text}</Text>
                </ChatMessageBubble>
              </ChatMessage>
            ) : (
              <Bubble key={e.id}>
                {e.steps.length > 0 && <Steps summary={t("assistant.doneIn", { count: e.seconds })} steps={e.steps} />}
                <span className={e.tone === "error" ? "text-danger" : undefined}>
                  <Text type={e.tone === "note" ? "supporting" : "body"} color={e.tone === "note" ? "secondary" : "inherit"} dir="auto">{e.text}</Text>
                </span>
                {(e.undoTo !== undefined || (e.outline && lastIsOutline && planned && !reviewing)) && (
                  <HStack gap={2} wrap="wrap">
                    {e.outline && lastIsOutline && planned && !reviewing && !busy && <>
                      <Button size="sm" variant="primary" label={t("studio.writeSlides")} onClick={() => void write()} />
                      <Button size="sm" variant="ghost" label={t("studio.reviewOutline")} onClick={onReviewOutline} />
                    </>}
                    {e.undoTo !== undefined && !busy && <Button size="sm" variant="ghost" label={t("editor.undo")} icon={<Icon icon={CornerUpLeft} size="sm" />} onClick={() => void onRestore(e.undoTo as number)} />}
                  </HStack>
                )}
              </Bubble>
            ))}

            {label && <Working label={label} done={act.current.done} started={act.current.started} />}

            {!rf.running && rf.proposal && (
              <Bubble>
                {lastRun && <Steps summary={t("assistant.doneIn", { count: lastRun.seconds })} steps={lastRun.steps} />}
                <Text type="body">{rf.proposal.changes.length ? t("assistant.proposal") : t("refine.nothingChanged")}</Text>
                {rf.proposal.changes.map((c) => (
                  <div key={c.blockId} className="rounded-card bg-quiet p-3">
                    <DiffText parts={c.inline} />
                    {c.droppedCitations.length > 0 && <Text type="supporting" color="secondary">{t("refine.droppedCitations", { count: c.droppedCitations.length })}</Text>}
                    {c.drift && <Text type="supporting" color="secondary">{t("refine.drift")}</Text>}
                  </div>
                ))}
                {rf.problem?.kind === "conflict" && <Text type="supporting" color="secondary">{t("refine.conflict")}</Text>}
                <HStack gap={2}>
                  {rf.problem?.kind === "conflict" ? (
                    <Button size="sm" variant="primary" label={t("refine.again")} onClick={() => { const l = lastReq.current; rf.discard(); if (l) void rf.run(l.selection, l.req); }} />
                  ) : rf.proposal.changes.length > 0 && (
                    <Button size="sm" variant="primary" label={t("assistant.accept")} icon={<Icon icon={Check} size="sm" />} onClick={() => void accept()} />
                  )}
                  <Button size="sm" variant="ghost" label={rf.proposal.changes.length ? t("refine.discard") : t("refine.close")} onClick={discard} />
                </HStack>
              </Bubble>
            )}
            {!rf.running && !rf.proposal && rf.problem?.kind === "error" && (
              <Bubble><span className="text-danger"><Text type="body" color="inherit">{t("refine.failed", { error: rf.problem.message })}</Text></span></Bubble>
            )}

            {!pf.running && pf.result && (
              <Bubble>
                {lastRun && <Steps summary={t("assistant.doneIn", { count: lastRun.seconds })} steps={lastRun.steps} />}
                <Text type="body">{proofOpen.length ? t("assistant.proofFound", { count: proofOpen.length }) : t("proofread.none")}</Text>
                {proofOpen.map((s) => (
                  <div key={s.id} className="rounded-card bg-quiet p-3">
                    <VStack gap={1}>
                      <HStack gap={2} wrap="wrap" vAlign="center">
                        <del className="rounded-sm bg-danger-wash px-0.5 text-danger"><span className="sr-only">{t("refine.removed")}: </span>{s.original}</del>
                        <ins className="rounded-sm bg-ok-wash px-0.5 no-underline"><span className="sr-only">{t("refine.added")}: </span>{s.suggestion}</ins>
                      </HStack>
                      <Text type="supporting" color="secondary" dir="auto">{sameWord(s.reason, t(`proofread.kind.${s.kind}`)) ? t(`proofread.kind.${s.kind}`) : `${t(`proofread.kind.${s.kind}`)} · ${s.reason}`}</Text>
                      <HStack gap={2}>
                        <Button size="sm" variant="secondary" label={t("assistant.fix")} onClick={() => void pf.accept([s.id])} />
                        <Button size="sm" variant="ghost" label={t("assistant.skip")} onClick={() => setSkipped((p) => new Set(p).add(s.id))} />
                      </HStack>
                    </VStack>
                  </div>
                ))}
                {proofOpen.length > 1 && <Button size="sm" variant="primary" label={t("assistant.fixAll", { count: proofOpen.length })} onClick={() => void pf.accept(proofOpen.map((s) => s.id))} />}
                {pf.problem?.kind === "conflict" && <Text type="supporting" color="secondary">{t("refine.conflict")}</Text>}
              </Bubble>
            )}
            {!pf.running && !pf.result && pf.problem?.kind === "error" && (
              <Bubble><span className="text-danger"><Text type="body" color="inherit">{t("refine.failed", { error: pf.problem.message })}</Text></span></Bubble>
            )}
          </ChatMessageList>
        )}
      </ChatLayout>
    </div>
  );
}
