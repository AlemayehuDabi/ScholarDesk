import type { Editor } from "@tiptap/core";
import type { KeyboardEvent, Ref } from "react";

/** Text that is edited where it stands on the page and is as tall as it needs. */
export function Words({ editor, value, label, hint = "", code = false, disabled, onChange, onEnter, ref, ...rest }: {
  /** The document it belongs to: undo there takes back what was typed here, too. */
  editor?: Editor; value: string; label: string; hint?: string; /** Several lines, written from left to right. */ code?: boolean; disabled?: boolean;
  onChange: (v: string) => void; onEnter?: () => void; ref?: Ref<HTMLTextAreaElement>; "data-cell"?: string;
}) {
  const keys = (e: KeyboardEvent) => {
    const key = e.key.toLowerCase();
    if (editor && (e.ctrlKey || e.metaKey) && (key === "z" || key === "y")) {
      if (key === "y" || e.shiftKey ? editor.commands.redo() : editor.commands.undo()) e.preventDefault(); // else the page goes back through the saved versions
    } else if (e.key === "Enter" && !code && !e.nativeEvent.isComposing) { e.preventDefault(); onEnter?.(); }
  };
  return (
    <span className="sd-words" dir={code ? "ltr" : undefined}>
      <span aria-hidden>{value || hint}{"\u200b"}</span>
      <textarea {...rest} ref={ref} rows={1} dir={code ? "ltr" : "auto"} spellCheck={!code} aria-label={label} placeholder={hint} disabled={disabled} value={value} onKeyDown={keys} onChange={(e) => onChange(code ? e.target.value : e.target.value.replace(/\s*\n\s*/g, " "))} />
    </span>
  );
}
