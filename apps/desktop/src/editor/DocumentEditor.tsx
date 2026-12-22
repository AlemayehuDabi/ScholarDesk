import type { Editor, JSONContent } from "@tiptap/core";
import Placeholder from "@tiptap/extension-placeholder";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import type { Document } from "@/lib/document";
import { contentToSections, docToContent } from "./convert";
import { BLOCK_EXTENSIONS, SectionTitle } from "./extensions";
import { SlashMenu } from "./SlashMenu";
import "./editor.css";

const baseExtensions = (placeholder: string) => [
  StarterKit.configure({ heading: { levels: [1, 2, 3] }, codeBlock: false }),
  Placeholder.configure({ placeholder }),
  ...BLOCK_EXTENSIONS,
];

/** The whole-document editor (reports, essays, notes...). Sections are `sectionTitle` nodes followed by
 *  their blocks. `onChange` fires after edits with the document the editor now represents. */
export function DocumentEditor({ doc, editable, resetKey, onChange, onReady }: {
  doc: Document;
  editable: boolean;
  /** Change this to replace the editor content from `doc` (after generation, undo or revert). */
  resetKey: number;
  onChange: (next: Document) => void;
  onReady?: (editor: Editor) => void;
}) {
  const { t } = useTranslation("create");
  const docRef = useRef(doc);
  docRef.current = doc;
  const editor = useEditor({
    extensions: [...baseExtensions(t("editor.placeholder")), SectionTitle],
    content: docToContent(doc) as JSONContent,
    editable,
    editorProps: { attributes: { class: "tiptap prose-doc min-h-[60vh] outline-none", "aria-label": t("editor.label"), dir: "auto" } },
    onUpdate: ({ editor: e }) => {
      const sections = contentToSections(e.getJSON(), docRef.current);
      onChange({ ...docRef.current, sections });
    },
  });
  useEffect(() => { if (editor) onReady?.(editor); }, [editor, onReady]);
  // `false`: toggling read-only is not a user edit, so it must not fire onUpdate (that would trigger an autosave)
  useEffect(() => { editor?.setEditable(editable, false); }, [editor, editable]);
  // External changes (generation, undo, revert) replace the content without echoing back as an edit.
  const first = useRef(true);
  useEffect(() => {
    if (!editor) return;
    if (first.current) { first.current = false; return; }
    editor.commands.setContent(docToContent(docRef.current) as JSONContent, false);
  }, [resetKey, editor]);
  return (<><EditorContent editor={editor} /><SlashMenu editor={editor} /></>);
}

/** Editor for one slide's blocks. `content` is read once: give it a `key` that changes with the slide and whenever the
 *  slide is replaced from outside (undo, an accepted AI change), so neither old text nor another slide's undo history
 *  can come back. */
export function SlideBlocksEditor({ content, editable, onChange, onReady }: {
  content: JSONContent;
  editable: boolean;
  onChange: (json: JSONContent) => void;
  onReady?: (editor: Editor) => void;
}) {
  const { t } = useTranslation("create");
  const editor = useEditor({
    extensions: baseExtensions(t("editor.slidePlaceholder")),
    content,
    editable,
    editorProps: { attributes: { class: "tiptap prose-slide outline-none", "aria-label": t("editor.slideLabel"), dir: "auto" } },
    onUpdate: ({ editor: e }) => onChange(e.getJSON()),
  });
  useEffect(() => { if (editor) onReady?.(editor); }, [editor, onReady]);
  // `false`: toggling read-only is not a user edit, so it must not fire onUpdate (that would trigger an autosave)
  useEffect(() => { editor?.setEditable(editable, false); }, [editor, editable]);
  return (<><EditorContent editor={editor} /><SlashMenu editor={editor} /></>);
}
