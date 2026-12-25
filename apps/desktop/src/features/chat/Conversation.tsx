import { ArrowDown, Check, Copy } from "lucide-react";
import { memo, useCallback, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { Notice, ToolButton } from "@/components/tools";
import { Button } from "@/components/ui";
import { cn } from "@/lib/cn";
import { useSeconds } from "@/lib/seconds";
import { isolate } from "@/lib/bidi";
import type { Cite, Message } from "./hooks";
import { Prose } from "./Prose";
import { Notes, PlainNumber, sideOf, SourceNumber } from "./sources";
import { isBusy, useTurns, type Turn } from "./turns";

/** The one column everything in a conversation stands in: about eighty letters wide. */
export const column = "mx-auto w-full max-w-[42.5rem] px-5";
const NONE: Cite[] = [];

export interface Exchange { question: string | null; text: string; cites: Cite[]; /** "none": the question is stored without an answer. */ state: Turn["state"] | "none" }

/** Each question with its answer. One that was sent again because no answer came is still one question. */
export function exchangesOf(messages: readonly Message[], turn?: Turn): Exchange[] {
  const out: Exchange[] = [], live = turn && turn.state !== "unsent" ? turn : undefined;
  const open = () => { const last = out.at(-1); return last?.state === "none" ? last : undefined; };
  const ask = (question: string) => { if (open()?.question !== question) out.push({ question, text: "", cites: NONE, state: "none" }); };
  const answer = (m: Message) => {
    if (!open()) out.push({ question: null, text: "", cites: NONE, state: "none" });
    Object.assign(open()!, { text: m.content, cites: m.citations ?? NONE, state: "done" });
  };
  for (const m of live ? messages.slice(0, live.after) : messages) if (m.role === "user") ask(m.content); else answer(m);
  if (live) {
    ask(live.text);
    const stored = messages.slice(live.after).find((m) => m.role !== "user"); // what was written before Stop
    if (stored) answer(stored); else Object.assign(out.at(-1)!, { text: live.reply, cites: live.citations });
    out.at(-1)!.state = live.state === "done" && !out.at(-1)!.text ? "none" : live.state;
  }
  return out;
}

/** What was asked, quiet and compact, at the end side. It is the heading of its answer. */
function Question({ text }: { text: string }) {
  const { t } = useTranslation("chat");
  const long = text.length > 600 || text.split("\n").length > 9, [all, setAll] = useState(false);
  return (
    <div className="ms-auto w-fit max-w-[85%] rounded-[10px] bg-fill px-3.5 py-2">
      <h2 dir="auto" className={cn("whitespace-pre-wrap font-sans text-[0.9375rem] font-normal leading-[1.5] tracking-normal [overflow-wrap:anywhere]", long && !all && "line-clamp-6")}>{text}</h2>
      {long && <button type="button" aria-expanded={all} onClick={() => setAll(!all)} className="mt-1 rounded-sm text-[0.8125rem] leading-5 text-muted underline decoration-border-strong underline-offset-[3px] hover:text-text">{all ? t("showLess") : t("showAll")}</button>}
    </div>
  );
}

function CopyAnswer({ text }: { text: string }) {
  const { t } = useTranslation("chat");
  const [done, setDone] = useState<boolean | null>(null);
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); setDone(true); } catch { setDone(false); }
    window.setTimeout(() => setDone(null), 1500);
  };
  return (
    <>
      <ToolButton icon={done ? Check : Copy} label={t("copy")} onClick={() => void copy()} className="-ms-2 text-muted" />
      <span role="status" dir="auto">{done === null ? "" : done ? t("copied") : t("copyFailed")}</span>
    </>
  );
}

/** Where the answer goes on: the pen is on the paper. */
const Pen = () => <i aria-hidden className="inline-block h-[1.05em] w-[2px] translate-y-[0.18em] rounded-full bg-brass" />;
/** Every number a passage can have while its source is still on the way. */
const ANY: ReadonlySet<number> = new Set(Array.from({ length: 40 }, (_, i) => i + 1)), NO: ReadonlySet<number> = new Set();

/** An answer in the reading face, its sources as small numbers in the text and as notes at its foot. */
function Answer({ text, cites, live, grounded }: { text: string; cites: Cite[]; live: boolean; grounded: boolean }) {
  const { by, numbers } = useMemo(() => { const by = new Map(cites.map((c) => [c.n, c])); return { by, numbers: live ? (grounded ? ANY : NO) : new Set(by.keys()) }; }, [cites, live, grounded]);
  const cite = useCallback((n: number) => { const c = by.get(n); return c ? <SourceNumber cite={c} /> : <PlainNumber n={n} />; }, [by]);
  return (
    <div dir={sideOf(text)}>
      <Prose text={text} numbers={numbers} cite={cite} tail={live ? <Pen /> : undefined} />
      {cites.length > 0 && <Notes cites={cites} />}
    </div>
  );
}

/** What is being done before the first word, in the person's language: the engine names its steps in English. */
export function stepOf(step: string): [string, Record<string, string>?] {
  const pages = /^Reading pages (\d+)\D+(\d+)$/.exec(step);
  return pages ? ["step.pages", { from: pages[1]!, to: pages[2]! }] : /^(Searching|Looking)/.test(step) ? ["step.searching"] : /^Reading/.test(step) ? ["step.passages"] : ["thinking"];
}
function Step({ step, since }: { step: string; since: number }) {
  const { t } = useTranslation(["chat", "common"]);
  const seconds = useSeconds(since);
  return <p className="flex min-h-tool items-center gap-2.5 text-[0.875rem] text-text-2"><i aria-hidden className="h-5 w-[2px] rounded-full bg-brass" /><span role="status">{t(...stepOf(step))}</span><span aria-hidden className="text-[0.78125rem] tabular-nums text-muted">{t("common:status.seconds", { count: seconds })}</span></p>;
}

const Row = memo(function Row({ n, x: { question, text, cites, state }, turn, grounded, canAsk, onAgain }: { n: number; x: Exchange; turn?: Turn; grounded: boolean; canAsk: boolean; onAgain: (text: string) => void }) {
  const { t } = useTranslation(["chat", "common"]);
  const busy = state !== "none" && isBusy(state);
  const again = (label: string) => question !== null && <Button size="sm" variant="secondary" disabled={!canAsk} onClick={() => onAgain(question)}>{label}</Button>;
  return (
    <div>
      {question !== null && <Question text={question} />}
      <div data-cited={cites.length ? n : undefined} className="mt-5">
        {text && <Answer text={text} cites={cites} live={busy} grounded={grounded} />}
        {busy && state !== "stopping" && !text && turn && <Step step={turn.step} since={turn.since} />}
        {state === "failed" && turn ? <div className="mt-3 overflow-hidden rounded-[10px]"><Notice tone="danger" action={again(t("common:actions.retry"))}>{t("failed", { error: isolate(turn.error ?? t("common:status.backendDown")) })}</Notice></div>
          : state === "stopping" ? <p role="status" className="mt-1.5 flex min-h-tool items-center text-[0.8125rem] leading-5 text-muted">{t("stopping")}</p>
          : !busy && (
            <div dir={text ? sideOf(text) : undefined} className="mt-1.5 flex min-h-tool flex-wrap items-center gap-x-2.5 gap-y-1 text-[0.8125rem] leading-5 text-muted">
              {text && <CopyAnswer text={text} />}
              {state !== "done" && <><span dir="auto">{t(state === "stopped" ? "stopped" : "noAnswer")}</span>{again(t("askAgain"))}</>}
            </div>
          )}
      </div>
    </div>
  );
}, (a, b) => a.n === b.n && a.grounded === b.grounded && a.canAsk === b.canAsk && a.onAgain === b.onAgain && a.turn === b.turn && a.x.question === b.x.question && a.x.text === b.x.text && a.x.cites === b.x.cites && a.x.state === b.x.state);

/** Where the reader was in each chat while the app is open; not in here means at the end. */
const places = new Map<string, number>();

/** Keeps the view at the end while an answer grows, until the reader scrolls up. From then on it stays where it is,
 *  also when another page is opened and this one comes back. */
function useEnd(box: RefObject<HTMLDivElement | null>, id: string, sent: number | undefined, onMove: () => void) {
  const inner = useRef<HTMLDivElement>(null);
  const follow = useRef(!places.has(id)), top = useRef(places.get(id) ?? 0), last = useRef(sent), moved = useRef(onMove);
  const [away, setAway] = useState(false);
  moved.current = onMove;
  const gap = useCallback(() => box.current!.scrollHeight - box.current!.clientHeight - box.current!.scrollTop, [box]);
  const note = useCallback(() => { top.current = box.current!.scrollTop; setAway(!follow.current && gap() > 60); moved.current(); }, [box, gap]);
  const settle = useCallback(() => { if (follow.current) box.current!.scrollTop = box.current!.scrollHeight; note(); }, [box, note]);
  useLayoutEffect(() => {
    if (!follow.current) box.current!.scrollTop = top.current;
    settle();
    const watch = new ResizeObserver(settle); // the text grows, or the window or the message box changes
    watch.observe(box.current!);
    watch.observe(inner.current!);
    return () => { watch.disconnect(); if (follow.current) places.delete(id); else places.set(id, top.current); };
  }, [box, id, settle]);
  useLayoutEffect(() => { // a new question is always shown
    if (sent === last.current) return;
    last.current = sent;
    if (sent) { follow.current = true; settle(); }
  }, [sent, settle]);
  const onScroll = () => { // the smallest move up lets go; coming back to the end holds on again
    const left = gap();
    if (left <= 1) follow.current = true; else if (box.current!.scrollTop < top.current) follow.current = false; else if (left < 8) follow.current = true;
    note();
  };
  // the button that asks for this goes away, so the conversation takes the focus
  const toEnd = () => {
    box.current!.focus({ preventScroll: true });
    box.current!.scrollTo({ top: box.current!.scrollHeight, behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  };
  /** The reader is looking at something that is about to change its height: it must not slide away. */
  const hold = () => { follow.current = false; };
  return { inner, away, onScroll, toEnd, hold };
}

/** The conversation: one column that scrolls, with a way back to the end when the reader has left it. */
export function Conversation({ id, title, messages, grounded, canAsk, box, onAgain, onAbout }: {
  id: string; title: string; messages: readonly Message[];
  /** Answers come from documents and name their sources. */
  grounded: boolean;
  canAsk: boolean; box: RefObject<HTMLDivElement | null>;
  onAgain: (text: string) => void;
  /** Which answer with sources the reader is at. */
  onAbout: (n: number) => void;
}) {
  const { t } = useTranslation("chat");
  const turn = useTurns((s) => s[id]);
  const look = () => {
    const el = box.current!, middle = el.getBoundingClientRect().top + el.clientHeight / 2, all = [...el.querySelectorAll<HTMLElement>("[data-cited]")];
    const end = el.scrollHeight - el.clientHeight - el.scrollTop < 8;
    const at = end ? all.at(-1) : (all.filter((x) => x.getBoundingClientRect().top < middle).at(-1) ?? all[0]);
    onAbout(at ? Number(at.dataset.cited) : -1);
  };
  const { inner, away, onScroll, toEnd, hold } = useEnd(box, id, turn?.since, look);
  const list = exchangesOf(messages, turn);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div ref={box} tabIndex={0} role="region" aria-label={title} onScroll={onScroll} className="min-h-0 flex-1 overflow-y-auto outline-offset-[-2px] [scrollbar-gutter:stable_both-edges]">
        <div ref={inner} role="log" aria-busy={isBusy(turn?.state)} onClickCapture={(e) => { if ((e.target as Element).closest("[aria-expanded]")) hold(); }} className={cn(column, "space-y-11 pb-10 pt-8")}>
          {list.map((x, i) => <Row key={i} n={i} x={x} turn={i === list.length - 1 ? turn : undefined} grounded={grounded} canAsk={canAsk} onAgain={onAgain} />)}
        </div>
      </div>
      {/* in a line of its own, so it never lies on the text */}
      {away && <div className={cn(column, "shrink-0")}><div className="-mx-3 flex justify-center border-t border-border py-1"><ToolButton icon={ArrowDown} label={t("scrollToBottom")} showLabel onClick={toEnd} className="h-7" /></div></div>}
    </div>
  );
}

/** Quiet lines while a conversation is being opened. They appear only when that takes more than a moment. */
export function Opening() {
  const { t } = useTranslation("chat");
  const line = (w: string) => <span key={w} className="block h-3 rounded-full bg-fill" style={{ width: w }} />;
  return (
    <div className="min-h-0 flex-1 overflow-hidden">
      <div role="status" aria-label={t("loading")} className={cn(column, "sd-late pt-8")}>
        <span className="ms-auto block h-9 w-2/5 rounded-[10px] bg-fill" />
        <div className="mt-7 space-y-3.5">{["96%", "91%", "94%", "58%"].map(line)}</div>
      </div>
    </div>
  );
}
