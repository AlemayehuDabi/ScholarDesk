import { Extension, type Editor } from "@tiptap/core";
import type { Node as PMNode } from "@tiptap/pm/model";
import { Plugin, type EditorState } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

/* What the page shows on top of the document and never saves: section numbers, hints on empty lines, the text that the
   next change is about, spelling marks, and where the AI is writing. */

/** Words with a suggestion. `index` is the item of a list. */
export interface IssueMark { id: string; block: string; index: number | null; text: string }

export interface Marks {
  /** The theme prints a number before every section title: these, in order. */
  numbers: string[] | null;
  hints: { title: string; text: string };
  /** What each section that is not written yet will cover. */
  intents: Record<string, string>;
  /** The blocks the next change is about, or only the chosen words. */
  target: { blocks: string[]; words: boolean } | null;
  issues: IssueMark[];
  /** The section the AI is writing. */
  writing: string | null;
  /** Blocks that a suggestion changes. */
  changed: string[];
}
export const NO_MARKS: Marks = { numbers: null, hints: { title: "", text: "" }, intents: {}, target: null, issues: [], writing: null, changed: [] };

/** Where the words of an issue stand. A list has one line of text for each item, other blocks one. */
export function wordsAt(block: PMNode, pos: number, issue: Pick<IssueMark, "index" | "text">): { from: number; to: number } | null {
  let n = 0, at = -1;
  const look = (node: PMNode, start: number) => { if (at < 0 && n++ === (issue.index ?? 0)) { const i = node.textBetween(0, node.content.size, undefined, "\ufffc").indexOf(issue.text); if (i >= 0) at = start + 1 + i; } };
  if (block.isTextblock) look(block, pos);
  else block.descendants((node, inner) => { if (node.isTextblock) look(node, pos + 1 + inner); return !node.isTextblock; });
  return at < 0 ? null : { from: at, to: at + issue.text.length };
}

const lines = () => {
  const box = document.createElement("div");
  box.className = "sd-writing sd-wait";
  box.setAttribute("aria-hidden", "true");
  box.innerHTML = "<i></i><i></i><i></i>";
  return box;
};

function draw(state: EditorState, m: Marks, editable: boolean): DecorationSet {
  const out: Decoration[] = [], { selection } = state;
  const target = new Set(m.target?.words ? [] : m.target?.blocks), changed = new Set(m.changed);
  let section = "", n = 0;
  state.doc.forEach((node, pos, i) => {
    const end = pos + node.nodeSize, attrs: Record<string, string> = {}, add = (c: string) => { attrs.class = `${attrs.class ?? ""} ${c}`.trim(); };
    const hint = (text: string) => { add("is-empty"); attrs["data-placeholder"] = text; };
    const id = String(node.attrs.blockId ?? ""), next = state.doc.maybeChild(i + 1);
    if (node.type.name === "sectionTitle") {
      section = String(node.attrs.sectionId ?? "");
      if (m.numbers?.[n]) attrs["data-number"] = m.numbers[n]!;
      n += 1;
      if (!node.content.size) hint(m.hints.title);
      if (section === m.writing) add("is-writing");
    } else if (node.type.name === "paragraph" && !node.content.size && section !== m.writing) {
      const first = state.doc.maybeChild(i - 1)?.type.name === "sectionTitle", only = first && (!next || next.type.name === "sectionTitle");
      if (only && m.intents[section]) hint(m.intents[section]!);
      else if (editable && (state.doc.childCount === 2 || (selection.empty && selection.from > pos && selection.from < end))) hint(m.hints.text);
    }
    if (target.has(id)) add("sd-target");
    if (changed.has(id)) add("sd-changed");
    if (Object.keys(attrs).length) out.push(Decoration.node(pos, end, attrs));
    for (const issue of m.issues) if (issue.block === id) { const at = wordsAt(node, pos, issue); if (at) out.push(Decoration.inline(at.from, at.to, { class: "sd-issue", "data-issue": issue.id })); }
    if (section === m.writing && (!next || next.type.name === "sectionTitle")) out.push(Decoration.widget(end, lines, { side: 1, key: `writing-${section}` }));
  });
  if (m.target?.words && !selection.empty) out.push(Decoration.inline(selection.from, selection.to, { class: "sd-target" }));
  return DecorationSet.create(state.doc, out);
}

export const MarksExtension = Extension.create<object, { now: Marks }>({
  name: "marks",
  addStorage: () => ({ now: NO_MARKS }),
  addProseMirrorPlugins() {
    return [new Plugin({ props: { decorations: (state) => draw(state, this.storage.now, this.editor.isEditable) } })];
  },
});

/** Show other marks. Nothing in the document changes. */
export function setMarks(editor: Editor, marks: Marks): void {
  (editor.storage.marks as { now: Marks }).now = marks;
  editor.view.dispatch(editor.state.tr.setMeta("addToHistory", false));
}
