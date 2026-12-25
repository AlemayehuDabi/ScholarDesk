import { ArrowUp, Square } from "lucide-react";
import { useLayoutEffect, useRef, type ReactNode, type Ref } from "react";
import { ToolButton } from "@/components/tools";
import { cn } from "@/lib/cn";

/** The assistant's message box: what the message is about, the text, and Send, which is Stop while the AI works.
 *  Enter sends, Shift+Enter starts a new line. */
export function PromptBox({ ref, value, onChange, onSend, onStop, label, sendLabel, stopLabel, busy, disabled, about, tools }: {
  ref?: Ref<HTMLTextAreaElement>;
  value: string; onChange: (v: string) => void; onSend: () => void; onStop: () => void;
  label: string; sendLabel: string; stopLabel: string;
  busy: boolean;
  /** The message can be written but not sent. */
  disabled: boolean;
  about?: ReactNode; tools?: ReactNode;
}) {
  const box = useRef<HTMLTextAreaElement | null>(null);
  useLayoutEffect(() => { // as tall as the text, up to about seven lines
    const el = box.current;
    if (!el) return;
    el.style.height = "0";
    el.style.height = `${Math.min(150, Math.max(44, el.scrollHeight))}px`;
  }, [value]);
  const can = value.trim().length > 0 && !busy && !disabled;
  return (
    <div className="rounded-[10px] bg-surface p-2 shadow-[0_0_0_1px_var(--border-strong)] transition-shadow focus-within:shadow-[0_0_0_1.5px_var(--brass),0_0_0_4px_var(--brass-wash)]" onClick={(e) => { if (e.target === e.currentTarget) box.current?.focus(); }}>
      {about && <div className="mb-1 flex min-w-0 px-1 text-[0.78125rem] leading-5 text-muted">{about}</div>}
      <textarea ref={(el) => { box.current = el; if (typeof ref === "function") ref(el); else if (ref) ref.current = el; }} rows={2} dir="auto" aria-label={label} placeholder={label} value={value} onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); if (can) onSend(); } }}
        className="sd-bare block w-full resize-none border-0 bg-transparent px-1 py-0 text-[0.875rem] leading-[1.375rem] shadow-none outline-none focus:shadow-none" />
      <div className="mt-1 flex items-center gap-1">
        {tools}
        <span className="ms-auto flex"><ToolButton icon={busy ? Square : ArrowUp} label={busy ? stopLabel : sendLabel} side="top" disabled={!busy && !can} onClick={busy ? onStop : onSend}
          className={cn("bg-accent text-accent-contrast hover:bg-accent-hover hover:text-accent-contrast disabled:bg-fill disabled:text-muted disabled:opacity-100", busy && "[&_svg]:size-3 [&_svg]:fill-current")} /></span>
      </div>
    </div>
  );
}
