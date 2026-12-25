import type { Editor } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";
import { useEditorState } from "@tiptap/react";
import { Bold, Italic, Sparkles } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { ToolButton, ToolSeparator } from "@/components/tools";
import { Bar } from "@/features/create/slides/SlideTools";
import { useModel } from "@/features/models/ChooseModel";
import { ACTION_ICONS } from "./actions";

const ACTIONS = ["shorten", "expand", "formalize", "fix_grammar"] as const;
const GAP = 8;

interface Lines { left: number; right: number; top: number; bottom: number }

function Tools({ editor, compact, onRewrite }: { editor: Editor; compact: boolean; onRewrite: (action: string | null) => void }) {
  const { t } = useTranslation("create");
  const model = useModel();
  const now = useEditorState({ editor, selector: ({ editor: e }) => ({ bold: e.isActive("bold"), italic: e.isActive("italic") }) });
  return (
    <Bar label={t("slide.textTools")}>
      <ToolButton icon={Bold} label={t("slide.bold")} keys="mod+b" pressed={now.bold} onClick={() => editor.chain().focus().toggleBold().run()} />
      <ToolButton icon={Italic} label={t("slide.italic")} keys="mod+i" pressed={now.italic} onClick={() => editor.chain().focus().toggleItalic().run()} />
      <ToolSeparator />
      <ToolButton icon={Sparkles} label={t("refine.ask")} showLabel onClick={() => onRewrite(null)} />
      {!model.none && ACTIONS.map((k) => <ToolButton key={k} icon={ACTION_ICONS[k]!} label={t(`refine.actions.${k}`)} showLabel={!compact} onClick={() => onRewrite(k)} />)}
    </Bar>
  );
}

/** The tools for the words that are chosen on the page: bold, italic, and the AI (PRODUCT 4.2). They stand above the words,
 *  or below when there is no room, and go with them while the page is scrolled. Tab goes from the text to the tools. */
export function SelectionToolbar({ editor, desk, disabled, onRewrite }: { editor: Editor | null; desk: RefObject<HTMLElement | null>; disabled: boolean; /** Null: ask what to change. */ onRewrite: (action: string | null) => void }) {
  const [at, setAt] = useState<Lines | null>(null), [place, setPlace] = useState<{ left: number; top: number } | null>(null);
  const box = useRef<HTMLDivElement>(null), pressed = useRef(false);
  // the quick actions are named where the desk is wide enough for their names, and are pictures where it is not
  const [compact, setCompact] = useState(false), named = useRef(0);

  const look = useCallback(() => {
    if (!editor || editor.isDestroyed) return;
    const { selection } = editor.state, inside = !!box.current?.contains(document.activeElement);
    // while the words are being chosen with the pointer nothing jumps into its way
    if (!(selection instanceof TextSelection) || selection.empty || pressed.current || !(editor.isFocused || inside)) { setAt(null); return; }
    try {
      const a = editor.view.coordsAtPos(selection.from), b = editor.view.coordsAtPos(selection.to, -1), line = b.top - a.top < 4;
      setAt({ left: Math.min(a.left, line ? b.left : a.left), right: line ? Math.max(a.left, b.left) : a.left, top: a.top, bottom: b.bottom });
    } catch { setAt({ left: 0, right: 0, top: 0, bottom: 0 }); } // no layout (tests)
  }, [editor]);

  useEffect(() => {
    if (!editor) return;
    const down = (e: PointerEvent) => { if (editor.view.dom.contains(e.target as Node)) { pressed.current = true; setAt(null); } };
    const up = () => { if (pressed.current) { pressed.current = false; requestAnimationFrame(look); } };
    const later = () => requestAnimationFrame(look); // the focus has arrived where it goes
    const tab = (e: KeyboardEvent) => { if (e.key === "Tab" && !e.shiftKey && box.current) { e.preventDefault(); box.current.querySelector("button")?.focus(); } };
    const { dom } = editor.view;
    editor.on("selectionUpdate", look).on("focus", later).on("blur", later);
    dom.addEventListener("keydown", tab);
    window.addEventListener("pointerdown", down, true); window.addEventListener("pointerup", up, true); window.addEventListener("pointercancel", up, true);
    window.addEventListener("resize", look); window.addEventListener("scroll", look, { capture: true, passive: true });
    return () => {
      editor.off("selectionUpdate", look).off("focus", later).off("blur", later);
      dom.removeEventListener("keydown", tab);
      window.removeEventListener("pointerdown", down, true); window.removeEventListener("pointerup", up, true); window.removeEventListener("pointercancel", up, true);
      window.removeEventListener("resize", look); window.removeEventListener("scroll", look, true);
    };
  }, [editor, look]);

  useLayoutEffect(() => {
    const bar = box.current?.getBoundingClientRect(), page = desk.current?.getBoundingClientRect();
    if (!at || !bar || !page) { setPlace(null); return; }
    if (!compact) named.current = bar.width;
    if (compact !== named.current > page.width - 2 * GAP) { setCompact(!compact); return; } // placed once it has its new width
    const above = at.top - bar.height - GAP, below = at.bottom + GAP, first = page.top + GAP, last = page.bottom - bar.height - GAP;
    const left = Math.max(page.left + GAP, Math.min((at.left + at.right) / 2 - bar.width / 2, page.right - bar.width - GAP));
    setPlace({ left, top: above >= first ? Math.min(above, last) : below <= last ? Math.max(below, first) : first });
  }, [at, desk, compact]);

  if (!editor || !at || disabled) return null;
  return createPortal(
    <div ref={box} onMouseDown={(e) => e.preventDefault()} onBlur={() => requestAnimationFrame(look)}
      onKeyDown={(e) => { if (e.key === "Escape" || (e.key === "Tab" && e.shiftKey && e.target === box.current?.querySelector("button"))) { e.preventDefault(); editor.commands.focus(); } }}
      className="fixed z-40 w-max rounded-lg shadow-float" style={{ left: place?.left ?? 0, top: place?.top ?? 0, visibility: place ? "visible" : "hidden" }}><Tools editor={editor} compact={compact} onRewrite={onRewrite} /></div>,
    document.body,
  );
}
