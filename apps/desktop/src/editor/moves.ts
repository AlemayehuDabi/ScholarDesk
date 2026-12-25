import type { Editor } from "@tiptap/core";
import type { Node as PMNode } from "@tiptap/pm/model";
import { NodeSelection, Selection, TextSelection } from "@tiptap/pm/state";
import { newId, type Block } from "@/lib/document";
import { blockToNode } from "./convert";
import { wordsAt, type IssueMark } from "./marks";

/* What the page around the text asks the text to do. */

const find = (editor: Editor, id: string): { node: PMNode; pos: number } | null => {
  let found: { node: PMNode; pos: number } | null = null;
  editor.state.doc.forEach((node, pos) => { if (node.attrs.blockId === id) found = { node, pos }; });
  return found;
};

/** Put the caret at the start or the end of the text, or as near as can be to a point on the screen. */
export function focusAt(editor: Editor, where: "start" | "end" | { x: number; y: number }): void {
  const { view, state } = editor;
  let pos = where === "start" ? 0 : state.doc.content.size;
  if (typeof where === "object") {
    const r = view.dom.getBoundingClientRect(), within = (v: number, a: number, b: number) => Math.min(Math.max(v, a + 1), b - 1);
    if (where.y < r.bottom) pos = view.posAtCoords({ left: within(where.x, r.left, r.right), top: within(where.y, r.top, r.bottom) })?.pos ?? pos;
  }
  view.dispatch(state.tr.setSelection(where === "end" || pos === state.doc.content.size ? Selection.atEnd(state.doc) : Selection.near(state.doc.resolve(pos))));
  view.focus();
}

/** A new section after the last one. The caret goes to its title. */
export function addSection(editor: Editor): void {
  const { schema, doc, tr } = editor.state, at = doc.content.size;
  tr.insert(at, [schema.nodes.sectionTitle!.create({ sectionId: newId(), level: 1 }), schema.nodes.paragraph!.create({ blockId: newId() })]);
  editor.view.dispatch(tr.setSelection(TextSelection.create(tr.doc, at + 1)).scrollIntoView());
  editor.view.focus();
}

/** Change a block that is one thing, such as a chart whose numbers are open beside the page. */
export function setBlock(editor: Editor, block: Block): void {
  const at = find(editor, block.id);
  if (at) editor.view.dispatch(editor.state.tr.setNodeMarkup(at.pos, undefined, { ...at.node.attrs, ...blockToNode(block).attrs }));
}

/** Bring a block into view and choose it, or the words in it that something is about. */
export function reveal(editor: Editor, id: string, words?: Pick<IssueMark, "index"> & { original: string }): void {
  const at = find(editor, id);
  if (!at) return;
  const range = words && wordsAt(at.node, at.pos, { index: words.index, text: words.original });
  const { doc, tr } = editor.state;
  editor.view.dispatch(tr.setSelection(range ? TextSelection.create(doc, range.from, range.to) : at.node.isAtom ? NodeSelection.create(doc, at.pos) : Selection.near(doc.resolve(at.pos + 1))));
  const dom = editor.view.nodeDOM(at.pos);
  if (dom instanceof HTMLElement) dom.scrollIntoView?.({ block: "center" });
}
