/** The slide's text as an editor document (D-028). Its nodes print the same tags as the drawing, so text being edited
 *  looks exactly like the text it replaces. Charts, tables and pictures are not text: the canvas handles them. */
import { Extension, mergeAttributes, Node, type Editor, type JSONContent } from "@tiptap/core";
import Placeholder from "@tiptap/extension-placeholder";
import { Plugin } from "@tiptap/pm/state";
import StarterKit from "@tiptap/starter-kit";
import { inlineToRich, nodeToBlock, richToInline } from "@/editor/convert";
import { newId, type Block } from "@/lib/document";

const TOP = ["paragraph", "heading", "bulletList", "orderedList", "quoteLine", "calloutLine", "sourceLine"];

/** Every block keeps one id for as long as it lives: a split paragraph gets a new one, a paragraph turned into a list
 *  keeps its own. Without this each keystroke would look like a deleted and a new block. */
const BlockIds = Extension.create({
  name: "blockIds",
  addGlobalAttributes() {
    return [{ types: TOP, attributes: { blockId: { default: null, keepOnSplit: false, rendered: false } } }];
  },
  addProseMirrorPlugins() {
    return [new Plugin({
      appendTransaction(changes, _before, state) {
        if (!changes.some((c) => c.docChanged)) return null;
        const seen = new Set<string>();
        const tr = state.tr;
        state.doc.forEach((node, pos) => {
          if (!TOP.includes(node.type.name)) return;
          let id = String(node.attrs.blockId ?? "");
          if (!id || seen.has(id)) {
            const inner = String(node.firstChild?.firstChild?.attrs.blockId ?? ""); // the paragraph this list was made of
            id = inner && !seen.has(inner) ? inner : newId();
            tr.setNodeAttribute(pos, "blockId", id);
          }
          seen.add(id);
        });
        return tr.docChanged ? tr : null;
      },
    })];
  },
});

/** List items hold one line: the slide model has no lists inside lists. */
const ListItem = Node.create({
  name: "listItem",
  content: "paragraph",
  defining: true,
  parseHTML: () => [{ tag: "li" }],
  renderHTML: ({ HTMLAttributes }) => ["li", mergeAttributes(HTMLAttributes), 0],
  addKeyboardShortcuts() { return { Enter: () => this.editor.commands.splitListItem(this.name) || (this.editor.isActive(this.name) && this.editor.commands.liftListItem(this.name)) }; },
});

/** A citation, with the text the drawing printed for it. */
const Cite = Node.create({
  name: "cite", group: "inline", inline: true, atom: true,
  addAttributes: () => ({ refId: { default: "" }, label: { default: "" } }),
  parseHTML: () => [{ tag: "span[data-cite]" }],
  renderHTML: ({ node }) => ["span", { class: "cite", "data-cite": String(node.attrs.refId) }, String(node.attrs.label || "[…]")],
});

const line = (name: string, attrs: Record<string, unknown>, tag: string, extra: (a: Record<string, unknown>) => Record<string, string>) => Node.create({
  name, group: "block", content: "inline*",
  addAttributes: () => Object.fromEntries(Object.entries(attrs).map(([k, d]) => [k, { default: d, rendered: false }])),
  parseHTML: () => [{ tag: `${tag}[data-line="${name}"]` }],
  renderHTML: ({ node }) => [tag, { "data-line": name, ...extra(node.attrs) }, 0],
});
const QuoteLine = line("quoteLine", { source: null }, "blockquote", (a) => ({ style: "font-style:italic", ...(a.source ? { "data-after": ` — ${String(a.source)}` } : {}) }));
const CalloutLine = line("calloutLine", { variant: "info" }, "p", (a) => { const v = String(a.variant); return { "data-before": `${v[0]!.toUpperCase()}${v.slice(1)}: ` }; });
/** Formulas and diagrams, edited as the text they are written in. */
const SourceLine = Node.create({
  name: "sourceLine", group: "block", content: "text*", marks: "", code: true, defining: true,
  addAttributes: () => ({ of: { default: "equation", rendered: false } }),
  parseHTML: () => [{ tag: "p[data-line=sourceLine]" }],
  renderHTML: ({ node }) => ["p", { "data-line": "sourceLine", ...(node.attrs.of === "diagram" ? { style: "font-size:.8em" } : {}) }, ["code", { dir: "ltr" }, 0]],
});

const OneLine = Node.create({ name: "doc", topNode: true, content: "paragraph" });
const kit = { blockquote: false, codeBlock: false, horizontalRule: false, hardBreak: false, strike: false, listItem: false, gapcursor: false, dropcursor: false } as const;

/** For a run of blocks. */
export const blockExtensions = (placeholder: string) => [
  StarterKit.configure({ ...kit, heading: { levels: [1, 2, 3], HTMLAttributes: { class: "hd" } } }),
  ListItem, BlockIds, Cite, QuoteLine, CalloutLine, SourceLine, Placeholder.configure({ placeholder, includeChildren: true }),
];
/** For one line. `rich` allows bold, italic and code. */
export const lineExtensions = (placeholder: string, rich: boolean) => [
  StarterKit.configure({ ...kit, document: false, heading: false, bulletList: false, orderedList: false, ...(rich ? {} : { bold: false, italic: false, code: false }) }),
  OneLine, Cite, Placeholder.configure({ placeholder }),
];

// -- blocks <-> editor content --------------------------------------------------------------------------------
/** `labels` are the citations as the drawing printed them, in reading order. */
const inline = (text: string, labels: string[]): JSONContent[] => richToInline(text).map((n) => (n.type === "cite" ? { ...n, attrs: { ...n.attrs, label: labels.shift() ?? "" } } : n));

function toNode(b: Block, labels: string[]): JSONContent[] {
  const attrs = { blockId: b.id };
  switch (b.type) {
    case "paragraph": return [{ type: "paragraph", attrs, content: inline(b.text, labels) }];
    case "heading": return [{ type: "heading", attrs: { ...attrs, level: b.level }, content: inline(b.text, labels) }];
    case "bullets": return [{ type: b.ordered ? "orderedList" : "bulletList", attrs, content: (b.items.length ? b.items : [""]).map((x) => ({ type: "listItem", content: [{ type: "paragraph", content: inline(x, labels) }] })) }];
    case "quote": return [{ type: "quoteLine", attrs: { ...attrs, source: b.source ?? null }, content: inline(b.text, labels) }];
    case "callout": return [{ type: "calloutLine", attrs: { ...attrs, variant: b.variant }, content: inline(b.text, labels) }];
    case "equation": case "diagram": {
      const text = b.type === "equation" ? b.latex : b.mermaid;
      return [{ type: "sourceLine", attrs: { ...attrs, of: b.type }, content: text ? [{ type: "text", text }] : [] }];
    }
    default: return [];
  }
}
export function toContent(blocks: Block[], citations: string[] = []): JSONContent {
  const labels = [...citations];
  return { type: "doc", content: blocks.flatMap((b) => toNode(b, labels)) };
}

/** `before` gives back what the editor does not show, such as a diagram's caption. */
export function toBlocks(doc: JSONContent, before: Block[] = []): Block[] {
  return (doc.content ?? []).flatMap((n): Block[] => {
    const id = String(n.attrs?.blockId || newId());
    const old = before.find((b) => b.id === id);
    const text = inlineToRich(n.content);
    switch (n.type) {
      case "quoteLine": return [{ id, type: "quote", text, source: (n.attrs?.source as string | null) ?? null }];
      case "calloutLine": return [{ id, type: "callout", variant: n.attrs?.variant as "info", text }];
      case "sourceLine": return [n.attrs?.of === "diagram" ? { id, type: "diagram", caption: old?.type === "diagram" ? old.caption ?? null : null, mermaid: text } : { id, type: "equation", latex: text }];
      // empty items stay while the list is being typed; `tidy` removes them afterwards
      case "bulletList": case "orderedList": return [{ id, type: "bullets", ordered: n.type === "orderedList", items: (n.content ?? []).map((li) => inlineToRich(li.content?.[0]?.content)) }];
      default: { const b = nodeToBlock(n, id); return b ? [b] : []; }
    }
  });
}

export const toLine = (text: string, rich: boolean, citations: string[] = []): JSONContent =>
  ({ type: "doc", content: [{ type: "paragraph", content: rich ? inline(text, [...citations]) : text ? [{ type: "text", text }] : [] }] });
export function fromLine(doc: JSONContent, rich: boolean): string {
  const nodes = doc.content?.[0]?.content;
  return rich ? inlineToRich(nodes) : (nodes ?? []).map((n) => n.text ?? "").join("");
}

// -- kinds of text ------------------------------------------------------------------------------------------------
export type TextKind = "paragraph" | "heading" | "bullets" | "numbered" | "quote" | "callout" | "equation" | "diagram";

/** The kind of the line the caret is in. */
export function kindOf(e: Editor): TextKind {
  if (e.isActive("bulletList")) return "bullets";
  if (e.isActive("orderedList")) return "numbered";
  if (e.isActive("heading")) return "heading";
  if (e.isActive("quoteLine")) return "quote";
  if (e.isActive("calloutLine")) return "callout";
  if (e.isActive("sourceLine")) return e.getAttributes("sourceLine").of === "diagram" ? "diagram" : "equation";
  return "paragraph";
}

/** Turn the chosen lines into another kind. Asking for the list they already are makes them ordinary text again. */
export function setKind(e: Editor, kind: TextKind): void {
  const now = kindOf(e);
  if (kind === "bullets" || kind === "numbered") {
    const chain = e.chain().focus();
    if (now !== "paragraph" && now !== "bullets" && now !== "numbered") chain.setNode("paragraph");
    (kind === "bullets" ? chain.toggleBulletList() : chain.toggleOrderedList()).run();
    return;
  }
  if (now === "bullets" || now === "numbered") e.chain().focus().liftListItem("listItem").run();
  const [node, attrs] = ({
    paragraph: ["paragraph"], heading: ["heading", { level: 2 }], quote: ["quoteLine"], callout: ["calloutLine"],
    equation: ["sourceLine", { of: "equation" }], diagram: ["sourceLine", { of: "diagram" }],
  } as Record<Exclude<TextKind, "bullets" | "numbered">, [string, Record<string, unknown>?]>)[kind];
  e.chain().focus().setNode(node, attrs).run();
}

/** The blocks the selection touches, or the one the caret is in. */
export function selectedBlocks(e: Editor): string[] {
  const { from, to } = e.state.selection, ids: string[] = [];
  e.state.doc.forEach((node, offset) => {
    if (offset <= to && offset + node.nodeSize >= from && (from === to ? offset < from : true) && typeof node.attrs.blockId === "string") ids.push(node.attrs.blockId);
  });
  return ids;
}
