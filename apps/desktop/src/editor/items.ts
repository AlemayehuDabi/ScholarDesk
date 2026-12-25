import type { Editor } from "@tiptap/core";
import { NodeSelection, Selection } from "@tiptap/pm/state";
import type { TFunction } from "i18next";
import { BarChart3, Heading1, Heading2, Heading3, Info, List, ListOrdered, Quote, Scissors, Sigma, Table, Workflow } from "lucide-react";
import type { BlockType } from "@/lib/document";
import { blockToNode, emptyBlock } from "./convert";
import type { SlashItem } from "./SlashMenu";

/** Put a new block on the page: in place of the empty line the caret is in, or after what the caret is in. The first thing
 *  that can be filled in takes the keyboard. */
function insert(editor: Editor, type: BlockType, t: TFunction<"create">): void {
  if (editor.state.selection.$from.depth > 1) editor.commands.clearNodes(); // a line of a list or a quote steps out of it first
  const { doc, schema, tr, selection: { $from } } = editor.state, line = $from.parent.type.name === "paragraph" && !$from.parent.content.size;
  const from = line ? $from.before(1) : $from.after(1), next = doc.nodeAt($from.after(1));
  const node = schema.nodeFromJSON(blockToNode(emptyBlock(type, (kind, n) => t(`slide.${kind}`, { n }))));
  // the caret always has a line to go on with
  tr.replaceWith(from, $from.after(1), !next || next.type.name === "sectionTitle" ? [node, schema.nodes.paragraph!.create()] : node);
  tr.setSelection(type === "page_break" ? Selection.near(tr.doc.resolve(from + node.nodeSize)) : NodeSelection.create(tr.doc, from));
  editor.view.dispatch(tr.scrollIntoView());
  requestAnimationFrame(() => {
    const at = editor.isDestroyed ? null : editor.view.nodeDOM(from), field = at instanceof HTMLElement ? at.querySelector("textarea") : null;
    field?.focus();
    if (type === "diagram") field?.select(); // the example is there to be written over
  });
}

/** Everything reachable with "/" in a document. Adding a command is adding an item. */
export const documentItems = (t: TFunction<"create">): SlashItem[] => [
  { id: "h1", group: "text", icon: Heading1, labelKey: "slash.heading1", keywords: "heading title h1", run: (e) => e.chain().focus().setNode("heading", { level: 1 }).run() },
  { id: "h2", group: "text", icon: Heading2, labelKey: "slash.heading2", keywords: "heading h2", run: (e) => e.chain().focus().setNode("heading", { level: 2 }).run() },
  { id: "h3", group: "text", icon: Heading3, labelKey: "slash.heading3", keywords: "heading h3", run: (e) => e.chain().focus().setNode("heading", { level: 3 }).run() },
  { id: "bullets", group: "text", icon: List, labelKey: "slash.bullets", keywords: "list bullet ul", run: (e) => e.chain().focus().toggleList("bulletList", "listItem").run() },
  { id: "numbered", group: "text", icon: ListOrdered, labelKey: "slash.numbered", keywords: "list numbered ol", run: (e) => e.chain().focus().toggleList("orderedList", "listItem").run() },
  { id: "quote", group: "text", icon: Quote, labelKey: "slash.quote", keywords: "quote blockquote", run: (e) => e.chain().focus().toggleWrap("blockquote").run() },
  { id: "callout", group: "text", icon: Info, labelKey: "slash.callout", keywords: "callout note info tip warning", run: (e) => e.chain().focus().setNode("callout", { variant: "info" }).run() },
  { id: "table", group: "insert", icon: Table, labelKey: "slash.table", keywords: "table grid", run: (e) => insert(e, "table", t) },
  { id: "chart", group: "insert", icon: BarChart3, labelKey: "slash.chart", keywords: "chart graph plot bar line pie", run: (e) => insert(e, "chart", t) },
  { id: "equation", group: "insert", icon: Sigma, labelKey: "slash.equation", keywords: "equation math latex formula", run: (e) => insert(e, "equation", t) },
  { id: "diagram", group: "insert", icon: Workflow, labelKey: "slash.diagram", keywords: "diagram flowchart mermaid", run: (e) => insert(e, "diagram", t) },
  { id: "pagebreak", group: "insert", icon: Scissors, labelKey: "slash.pageBreak", keywords: "page break divider", run: (e) => insert(e, "page_break", t) },
];
