import { ArrowUp, Square, X } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { ToolMenu } from "@/components/Menu";
import { ToolButton } from "@/components/tools";
import { ChooseModel, type Model } from "@/features/models/ChooseModel";
import { cn } from "@/lib/cn";
import { useSeconds } from "@/lib/seconds";
import { isolate } from "@/lib/bidi";

const MESSAGE = "chat-message";
/** Back to writing, after a click on something that is gone afterwards. */
export const toMessage = (): void => document.getElementById(MESSAGE)?.focus();

/** The model as the box shows it. One picked there takes a while to start, and may fail while the one before it stays:
 *  `useModel` alone would say neither. */
export function useBoxModel(model: Model) {
  const [picking, setPicking] = useState(false), [read, setRead] = useState<string | null>(null);
  return {
    ...model,
    loading: model.loading || picking,
    error: model.error === read ? null : model.error,
    use: async (id: string) => {
      setRead(null);
      setPicking(true);
      requestAnimationFrame(toMessage); // what was clicked goes away
      try { await model.use(id); } finally { setPicking(false); }
    },
    /** The reason for a failure has been read. */
    clear: () => setRead(model.error),
  };
}
type BoxModel = ReturnType<typeof useBoxModel>;

/** How long it has been, so that a slow start does not look stuck. */
function Elapsed() {
  const { t } = useTranslation("common");
  const [since] = useState(() => Date.now());
  return <span aria-hidden className="shrink-0 text-[0.78125rem] tabular-nums text-muted">{t("status.seconds", { count: useSeconds(since) })}</span>;
}

/** What is wrong with the model, or that one is starting, in one line, with what can be done about it. */
function ModelLine({ model, square }: { model: BoxModel; square: boolean }) {
  const { t } = useTranslation(["chat", "create", "common"]);
  const failed = !model.loading && model.error;
  return (
    <div role="status" className={cn("flex min-h-11 items-center gap-3 rounded-t-[12px] py-2 pe-2.5 ps-4 text-[0.84375rem] leading-[1.1875rem]", failed ? "bg-danger-wash" : "bg-brass-wash", square && "rounded-none")}>
      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{model.loading ? t("create:assistant.modelLoading") : failed ? t("create:assistant.modelFailed", { error: isolate(failed) }) : t("noModel")}</span>
      {model.loading && <Elapsed />}
      {!model.loading && (model.none ? <ChooseModel model={model} /> : <ToolButton icon={X} label={t("common:actions.close")} onClick={() => { model.clear(); toMessage(); }} />)}
    </div>
  );
}

/** The message box: the text, what the chat is and reads (`start`), the model, and Send, which is Stop while an answer is
 *  being written. Enter sends, Shift+Enter starts a new line. */
export function Composer({ value, onChange, onSend, onStop, onPage, ready, busy, stopping, model, active, hint, trouble, large, start, children }: {
  value: string; onChange: (v: string) => void; onSend: () => void; onStop: () => void;
  /** Page Up and Page Down turn the pages of the conversation, which the keyboard would otherwise have to go to first. */
  onPage?: (by: 1 | -1) => void;
  /** A message can be sent now. Writing one is always possible. */
  ready: boolean;
  busy: boolean; stopping: boolean; model: BoxModel;
  /** The name of the model that answers. */
  active: string | null;
  hint: string;
  /** Why the last message was not sent; its text is back in the box. */
  trouble: string | null;
  large: boolean; start: ReactNode; children: ReactNode;
}) {
  const { t } = useTranslation(["chat", "create"]);
  const navigate = useNavigate();
  const frame = useRef<HTMLDivElement>(null), box = useRef<HTMLTextAreaElement>(null);
  const fit = useRef(() => {});
  fit.current = () => { // as tall as the text; the frame keeps its height meanwhile, so the page above does not move
    const el = box.current, around = frame.current;
    if (!el || !around) return;
    around.style.minHeight = `${around.offsetHeight}px`;
    el.style.height = "0";
    el.style.height = `${Math.min(large ? 280 : 208, el.scrollHeight)}px`;
    around.style.minHeight = "";
  };
  useLayoutEffect(() => fit.current(), [value]);
  // The box of a new chat gives way to the one of the conversation, also while someone writes on: the caret stays at the end.
  useLayoutEffect(() => { const el = box.current!; el.setSelectionRange(el.value.length, el.value.length); }, []);
  useEffect(() => { // a side panel makes the box narrower
    let wide = 0;
    const watch = new ResizeObserver(([e]) => { const w = Math.round(e?.contentRect.width ?? 0); if (w !== wide) { wide = w; fit.current(); } });
    watch.observe(frame.current!);
    return () => watch.disconnect();
  }, []);
  const can = value.trim().length > 0 && ready, chip = !model.none && active;
  return (
    // a click beside the text also starts writing; one in a menu of this box comes through here too, but is not in it
    <div ref={frame} onClick={(e) => { const at = e.target as HTMLElement; if (e.currentTarget.contains(at) && !at.closest("button,a,input,label,[role=status]")) box.current?.focus(); }}
      className="@container flow-root cursor-text rounded-[12px] bg-surface shadow-[0_0_0_1px_var(--border-strong)] transition-shadow has-[textarea:focus]:shadow-[0_0_0_1.5px_var(--brass),0_0_0_4px_var(--brass-wash)]">
      {trouble && <p role="alert" className="rounded-t-[12px] bg-danger-wash px-4 py-2.5 text-[0.84375rem] leading-[1.1875rem] [overflow-wrap:anywhere]">{trouble}</p>}
      {(model.none || model.loading || model.error) && <ModelLine model={model} square={!!trouble} />}
      <textarea ref={box} id={MESSAGE} rows={1} autoFocus dir={value ? "auto" : undefined} value={value} aria-label={t("messageLabel")} placeholder={hint} onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); if (can) onSend(); }
          if (onPage && (e.key === "PageUp" || e.key === "PageDown") && e.currentTarget.scrollHeight <= e.currentTarget.clientHeight + 1) { e.preventDefault(); onPage(e.key === "PageDown" ? 1 : -1); }
        }}
        className={cn("sd-bare block w-full resize-none border-0 bg-transparent px-4 py-0 shadow-none outline-none focus:shadow-none", large ? "mt-3.5 min-h-[76px] text-[1.0625rem] leading-[1.55] [@media(max-height:680px)]:min-h-[52px]" : "mt-3 min-h-[26px] text-[0.9375rem] leading-[1.6]")} />
      {/* where room is short what is read gives way first, as it only takes what the others leave; Send never does, and
          in a very narrow box the model and Send take a line of their own */}
      <div className={cn("flex cursor-default items-center gap-1 px-2 pb-2 pt-1.5", chip && "@max-[24.9375rem]:flex-col @max-[24.9375rem]:items-stretch")}>
        <span className="flex min-w-0 flex-1 items-center gap-1">{start}</span>
        <span className={cn("ms-auto flex items-center gap-1.5 ps-2", chip ? "min-w-0 @max-[24.9375rem]:w-full @max-[24.9375rem]:justify-end" : "shrink-0")}>
          {chip && (
            <ToolMenu label={t("modelChip", { name: chip })} value={<span title={chip} className="block max-w-[170px] truncate @min-[37.5rem]:max-w-[260px]">{chip}</span>} align="end" disabled={busy || model.loading} className="min-w-0 shrink px-2"
              items={[...model.installed.map((m) => ({ key: m.id, label: m.name, checked: m.active, onSelect: () => { if (!m.active) void model.use(m.id); } })), ...(model.installed.length ? [null] : []), { key: "more", label: t("create:assistant.moreModels"), onSelect: () => navigate("/models") }]} />
          )}
          <ToolButton icon={busy ? Square : ArrowUp} label={busy ? t("stop") : t("send")} side="top" disabled={busy ? stopping : !can} onClick={() => { box.current?.focus(); (busy ? onStop : onSend)(); }}
            className={cn("bg-accent text-accent-contrast hover:bg-accent-hover hover:text-accent-contrast disabled:bg-fill disabled:text-muted disabled:opacity-100", large && "size-9", busy && "[&_svg]:size-3 [&_svg]:fill-current")} />
        </span>
      </div>
      {children}
    </div>
  );
}
