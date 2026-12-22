import type { Editor, Extensions, JSONContent } from "@tiptap/core";
import { EditorContent, useEditor } from "@tiptap/react";
import { useEffect, useLayoutEffect, useRef, type CSSProperties } from "react";
import type { Block } from "@/lib/document";
import { SlideSlashMenu, type InsertKind } from "./SlideSlashMenu";
import { blockExtensions, fromLine, lineExtensions, toBlocks, toContent, toLine } from "./text";
import "./slides.css";

/** Where the caret starts: at an end of the text, or where the pointer is. */
export type Start = "start" | "end" | "all" | { x: number; y: number };

interface Shared {
  label: string;
  placeholder: string;
  start: Start;
  /** The citations as the drawing printed them, in reading order. */
  citations: string[];
  /** Returns true when the key was used. */
  onKey: (e: KeyboardEvent, editor: Editor) => boolean;
  onEditor: (editor: Editor | null) => void;
}

function place(editor: Editor, start: Start): (() => void) | undefined {
  if (typeof start === "string") { editor.commands.focus(start); return; }
  const at = (x: number, y: number) => { try { return editor.view.posAtCoords({ left: x, top: y })?.pos ?? null; } catch { return null; } }; // no layout (tests)
  const from = at(start.x, start.y);
  if (from === null) { editor.commands.focus("end"); return; }
  editor.chain().focus(undefined, { scrollIntoView: false }).setTextSelection(from).run();
  // the button is still down: moving selects, as in any text
  const move = (e: PointerEvent) => { const to = at(e.clientX, e.clientY); if (to !== null) editor.commands.setTextSelection({ from: Math.min(from, to), to: Math.max(from, to) }); };
  const stop = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", stop); };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", stop);
  return stop;
}

/** The word around an offset in a line. */
export function wordAt(text: string, offset: number): [number, number] {
  for (const w of new Intl.Segmenter(undefined, { granularity: "word" }).segment(text)) {
    if (offset < w.index + w.segment.length || w.index + w.segment.length === text.length) return [w.index, w.index + w.segment.length];
  }
  return [offset, offset];
}

/** The press that opened the text was not in it, so the browser does not see the next ones as a double or triple click. */
function pressAgain(editor: Editor, e: MouseEvent): boolean {
  if (e.detail !== 2 && e.detail !== 3) return false;
  const pos = editor.view.posAtCoords({ left: e.clientX, top: e.clientY });
  if (!pos) return false;
  const at = editor.state.doc.resolve(pos.pos), start = at.start(), text = at.parent.textBetween(0, at.parent.content.size, undefined, "\ufffc");
  const [from, to] = e.detail === 2 ? wordAt(text, at.parentOffset) : [0, at.parent.content.size];
  e.preventDefault();
  editor.chain().focus().setTextSelection({ from: start + from, to: start + to }).run();
  return true;
}

function useLive(extensions: () => Extensions, content: () => JSONContent, onJson: (json: JSONContent) => void, p: Shared): Editor | null {
  const now = useRef({ ...p, onJson });
  const opened = useRef(Date.now());
  now.current = { ...p, onJson };
  const editor: Editor | null = useEditor({
    extensions: extensions(),
    content: content(),
    editorProps: {
      attributes: { "aria-label": p.label, role: "textbox", "aria-multiline": "true" },
      handleDOMEvents: { mousedown: (_view, e): boolean => !!ref.current && Date.now() - opened.current < 1000 && pressAgain(ref.current, e) },
      handleKeyDown: (_view, e) => (ref.current ? now.current.onKey(e, ref.current) : false),
    },
    onUpdate: ({ editor: e }) => now.current.onJson(e.getJSON()),
  }, []);
  const ref = useRef<Editor | null>(editor);
  ref.current = editor;
  useEffect(() => {
    if (!editor) return;
    now.current.onEditor(editor);
    const stop = place(editor, now.current.start);
    return () => { stop?.(); now.current.onEditor(null); };
  }, [editor]);
  return editor;
}

/** One line of the slide, typed in place. */
export function LiveLine({ text, rich, style, onText, ...p }: Shared & { text: string; rich: boolean; style: CSSProperties; onText: (text: string) => void }) {
  const editor = useLive(() => lineExtensions(p.placeholder, rich), () => toLine(text, rich, p.citations), (j) => onText(fromLine(j, rich)), p);
  return <div className="sd-live sd-line" style={style}><EditorContent editor={editor} /></div>;
}

/** Several blocks of the slide, typed in place. `box` is the drawing's own text box: same class, same style, so the
 *  drawing's stylesheet sets this text exactly like the text it replaces. */
export function LiveBlocks({ blocks, css, box, onBlocks, onInsert, ...p }: Shared & {
  blocks: Block[]; css: string; box: { slide: string; vars: string; className: string; style: string; rtl: boolean };
  onBlocks: (blocks: Block[]) => void; onInsert: (kind: InsertKind) => void;
}) {
  const last = useRef(blocks);
  const editor = useLive(() => blockExtensions(p.placeholder), () => toContent(blocks, p.citations), (j) => { last.current = toBlocks(j, last.current); onBlocks(last.current); }, p);
  const slide = useRef<HTMLElement>(null), text = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    slide.current?.setAttribute("style", `${box.vars};background:none`);
    text.current?.setAttribute("style", box.style);
  }, [box.vars, box.style]);
  return (
    <div className="sd-live" dir={box.rtl ? "rtl" : "ltr"}>
      <style>{css}</style>
      <section ref={slide} className={box.slide}><div ref={text} className={box.className}><EditorContent editor={editor} /></div></section>
      <SlideSlashMenu editor={editor} onInsert={onInsert} />
    </div>
  );
}
