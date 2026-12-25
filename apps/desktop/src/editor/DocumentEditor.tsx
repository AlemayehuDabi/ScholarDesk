import type { Editor, JSONContent } from "@tiptap/core";
import { EditorState, Selection } from "@tiptap/pm/state";
import { EditorContent, useEditor } from "@tiptap/react";
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Document } from "@/lib/document";
import { docToContent } from "./convert";
import { DOCUMENT_EXTENSIONS } from "./extensions";
import { documentItems } from "./items";
import { MarksExtension, setMarks, type Marks } from "./marks";
import { SlashMenu } from "./SlashMenu";
import "./editor.css";

const EXTENSIONS = [...DOCUMENT_EXTENSIONS, MarksExtension];

/** Put other text on the page. Nobody typed it, so it is not saved, and undo starts again from here. The caret stays near
 *  where it was. */
function show(editor: Editor, doc: Document): void {
  const { state, schema } = editor, next = schema.nodeFromJSON(docToContent(doc));
  editor.view.updateState(EditorState.create({ doc: next, plugins: state.plugins, selection: Selection.near(next.resolve(Math.min(state.selection.from, next.content.size))) }));
  editor.emit("selectionUpdate", { editor, transaction: editor.state.tr.setMeta("shown", true) });
}

/** The text of a document on its page (reports, essays, letters…): section titles, each followed by its blocks. */
export const DocumentEditor = memo(function DocumentEditor({ content, editable, cites, marks, onChange, onEditor }: {
  /** What is on the page. Another object replaces it: after writing, undo, or to show an older version. */
  content: { doc: Document };
  editable: boolean;
  /** What stands in the text for each source. */
  cites: Record<string, string>;
  marks: Marks;
  /** The text after something was typed or changed in it. */
  onChange: (content: JSONContent) => void;
  onEditor?: (editor: Editor) => void;
}) {
  const { t } = useTranslation("create");
  const [first] = useState(() => docToContent(content.doc)), label = t("editor.label");
  const editorProps = useMemo(() => ({ attributes: { class: "tiptap", role: "textbox", "aria-multiline": "true", "aria-label": label } }), [label]);
  const editor = useEditor({ immediatelyRender: true, shouldRerenderOnTransaction: false, extensions: EXTENSIONS, content: first, editable, editorProps, onUpdate: ({ editor: e }) => onChange(e.getJSON()) });
  const items = useMemo(() => documentItems(t), [t]);

  // `false`: becoming read-only is not a change to the text
  useEffect(() => { editor.setEditable(editable, false); }, [editor, editable]);
  useEffect(() => { onEditor?.(editor); }, [editor, onEditor]);
  useLayoutEffect(() => {
    const cite = editor.storage.cite as { labels: Record<string, string>; drawn: Set<() => void> };
    cite.labels = cites;
    for (const draw of cite.drawn) draw();
  }, [editor, cites]);
  const shown = useRef(content);
  // right after React is done: the new blocks are React components themselves
  useLayoutEffect(() => queueMicrotask(() => {
    if (editor.isDestroyed) return;
    setMarks(editor, marks);
    if (shown.current !== content) { shown.current = content; show(editor, content.doc); }
  }), [editor, content, marks]);

  return <><EditorContent editor={editor} /><SlashMenu editor={editor} items={items} insertTitle="slash.group.page" /></>;
});
