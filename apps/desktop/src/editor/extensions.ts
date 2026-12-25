import { Extension, mergeAttributes, Node, textblockTypeInputRule, wrappingInputRule } from "@tiptap/core";
import type { Node as PMNode } from "@tiptap/pm/model";
import { Plugin } from "@tiptap/pm/state";
import { ReactNodeViewRenderer } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { newId } from "@/lib/document";
import { ChartView, DiagramView, EquationView, ImageView, PageBreakView, TableView } from "./nodeviews";

/* What can stand in a document. Only what the Document schema can hold is allowed here, so nothing that is typed or pasted
   gets lost when it is saved. The elements and class names are the web export's, whose style sheet sets the page. */

/** Block types that carry a stable `blockId` (the identity ops, versions and the AI refer to). */
const BLOCKS = ["paragraph", "heading", "bulletList", "orderedList", "blockquote", "callout", "tableBlock", "chartBlock", "diagramBlock", "imageBlock", "equationBlock", "pageBreak"];

/** A paragraph that became a list or a quote is still the same block. */
const idInside = (node: PMNode): string => { let id = ""; node.descendants((n) => { id ||= String(n.attrs.blockId ?? ""); return !id; }); return id; };

/** Every block and section gets an id when it appears and keeps it. Splitting one makes the second half a new one. */
const Ids = Extension.create({
  name: "blockId",
  addGlobalAttributes: () => [{ types: BLOCKS, attributes: { blockId: { default: null, keepOnSplit: false, rendered: false } } }],
  addProseMirrorPlugins: () => [new Plugin({
    appendTransaction(changes, _before, state) {
      if (!changes.some((c) => c.docChanged)) return null;
      const seen = new Set<string>(), tr = state.tr;
      state.doc.forEach((node, pos) => {
        const name = node.type.name === "sectionTitle" ? "sectionId" : "blockId";
        const own = String(node.attrs[name] ?? ""), id = [own, idInside(node)].find((x) => x && !seen.has(x)) ?? newId();
        if (id !== own) tr.setNodeAttribute(pos, name, id);
        seen.add(id);
      });
      return tr.docChanged ? tr : null;
    },
  })],
  // a line break has no place in the document, so Shift+Enter starts a new line of the same kind as Enter does
  addKeyboardShortcuts: () => ({ "Shift-Enter": ({ editor }) => editor.commands.first(({ commands }) => [() => commands.splitListItem("listItem"), () => commands.splitBlock()]) }),
});

const Heading = Node.create({
  name: "heading", group: "block", content: "inline*", defining: true,
  addAttributes: () => ({ level: { default: 2, rendered: false } }),
  parseHTML: () => [{ tag: "[data-heading]", priority: 60, getAttrs: (el) => ({ level: Number(el.dataset.heading) }) }, ...[1, 2, 3, 4].map((n) => ({ tag: `h${n}`, attrs: { level: Math.min(n, 3) } }))],
  renderHTML: ({ node, HTMLAttributes }) => [`h${Number(node.attrs.level) + 2}`, mergeAttributes(HTMLAttributes, { "data-heading": node.attrs.level }), 0],
  addKeyboardShortcuts() { return Object.fromEntries([1, 2, 3].map((level) => [`Mod-Alt-${level}`, () => this.editor.commands.toggleNode(this.name, "paragraph", { level })])); },
  addInputRules() { return [1, 2, 3].map((level) => textblockTypeInputRule({ find: new RegExp(`^#{${level}}\\s$`), type: this.type, getAttributes: { level } })); },
});

const list = (name: "bulletList" | "orderedList", tag: "ul" | "ol", find: RegExp, key: string) => Node.create({
  name, group: "block", content: "listItem+",
  parseHTML: () => [{ tag }],
  renderHTML: ({ HTMLAttributes }) => [tag, HTMLAttributes, 0],
  addKeyboardShortcuts() { return { [key]: () => this.editor.commands.toggleList(name, "listItem") }; },
  addInputRules() { return [wrappingInputRule({ find, type: this.type })]; },
});

/** One line of a list. The document has no lists inside lists. */
const ListItem = Node.create({
  name: "listItem", content: "paragraph", defining: true,
  parseHTML: () => [{ tag: "li" }],
  renderHTML: ({ HTMLAttributes }) => ["li", HTMLAttributes, 0],
  addKeyboardShortcuts() { return { Enter: () => this.editor.commands.splitListItem(this.name), "Shift-Tab": () => this.editor.commands.liftListItem(this.name) }; },
});

const Quote = Node.create({
  name: "blockquote", group: "block", content: "paragraph+", defining: true,
  addAttributes: () => ({ source: { default: null, parseHTML: (el) => el.dataset.source ?? null, renderHTML: ({ source }) => (source ? { "data-source": String(source) } : {}) } }),
  parseHTML: () => [{ tag: "blockquote" }],
  renderHTML: ({ HTMLAttributes }) => ["blockquote", HTMLAttributes, 0],
  addKeyboardShortcuts() { return { "Mod-Shift-b": () => this.editor.commands.toggleWrap(this.name) }; },
  addInputRules() { return [wrappingInputRule({ find: /^\s*>\s$/, type: this.type })]; },
});

const Callout = Node.create({
  name: "callout", group: "block", content: "inline*", defining: true,
  addAttributes: () => ({ variant: { default: "info", parseHTML: (el) => el.dataset.callout, rendered: false } }),
  parseHTML: () => [{ tag: "div[data-callout]" }],
  renderHTML: ({ node, HTMLAttributes }) => {
    const kind = String(node.attrs.variant); // the export prints its name before the text
    return ["div", mergeAttributes(HTMLAttributes, { class: `callout ${kind}`, "data-callout": kind, "data-before": `${kind.charAt(0).toUpperCase()}${kind.slice(1)}:` }), 0];
  },
});

/** A source in the text. It shows what the export prints there, which depends on the citation style of the whole document,
 *  so every citation is written again when `labels` change (see DocumentEditor). */
const Cite = Node.create<object, { labels: Record<string, string>; drawn: Set<() => void> }>({
  name: "cite", group: "inline", inline: true, atom: true,
  addStorage: () => ({ labels: {}, drawn: new Set() }),
  addAttributes: () => ({ refId: { default: "", parseHTML: (el) => el.dataset.cite, rendered: false } }),
  parseHTML: () => [{ tag: "span[data-cite]" }],
  renderHTML({ node, HTMLAttributes }) { return ["span", mergeAttributes(HTMLAttributes, { "data-cite": node.attrs.refId, class: "cite" }), this.storage.labels[String(node.attrs.refId)] ?? "[?]"]; },
  renderText({ node }) { return this.storage.labels[String(node.attrs.refId)] ?? "[?]"; },
  addNodeView() {
    return ({ node }) => {
      const dom = document.createElement("span"), id = String(node.attrs.refId), { drawn } = this.storage;
      const draw = () => { dom.textContent = this.storage.labels[id] ?? "[?]"; };
      dom.className = "cite";
      dom.dataset.cite = id;
      draw();
      drawn.add(draw);
      return { dom, ignoreMutation: () => true, destroy: () => drawn.delete(draw) };
    };
  },
});

const SectionTitle = Node.create({
  name: "sectionTitle", group: "block", content: "inline*", defining: true,
  addAttributes: () => ({ sectionId: { default: null, keepOnSplit: false, rendered: false }, level: { default: 1, parseHTML: (el) => Number(el.dataset.level) || 1, renderHTML: ({ level }) => ({ "data-level": String(level) }) } }),
  parseHTML: () => [{ tag: "[data-section-title]", priority: 60 }],
  renderHTML: ({ node, HTMLAttributes }) => [`h${(Number(node.attrs.level) || 1) + 1}`, mergeAttributes(HTMLAttributes, { class: "sec", "data-section-title": String(node.attrs.sectionId ?? "") }), 0],
  // the first title always stays: a document begins with one
  addKeyboardShortcuts() { return { Backspace: () => { const { empty, $anchor } = this.editor.state.selection; return empty && $anchor.pos === 1 && $anchor.parent.type === this.type; } }; },
});

const copied = (text: string | undefined): Record<string, unknown> => { try { return JSON.parse(text ?? "") as Record<string, unknown>; } catch { return {}; } };

/** A block that is one thing: its view shows it as it is printed, and brings its own tools when it is chosen. */
function atom(name: string, attrs: Record<string, unknown>, view: Parameters<typeof ReactNodeViewRenderer>[0]) {
  return Node.create({
    name, group: "block", atom: true, selectable: true,
    addAttributes: () => Object.fromEntries(Object.entries(attrs).map(([k, d]) => [k, { default: d, rendered: false }])),
    parseHTML: () => [{ tag: `div[data-atom="${name}"]`, getAttrs: (el) => copied(el.dataset.block) }], // a copied block keeps what is in it
    renderHTML: ({ node }) => ["div", { "data-atom": name, "data-block": JSON.stringify({ ...node.attrs, blockId: null }) }],
    addNodeView: () => ReactNodeViewRenderer(view, { stopEvent: ({ event }) => event.target instanceof Element && !!event.target.closest("input, textarea, button, [data-tools]") }),
  });
}

export const DOCUMENT_EXTENSIONS = [
  StarterKit.configure({
    document: false, heading: false, bulletList: false, orderedList: false, listItem: false, blockquote: false, // our own, below
    codeBlock: false, horizontalRule: false, hardBreak: false, strike: false, // the Document schema has no place for these
    dropcursor: { color: "var(--brass)", width: 2 },
  }),
  Node.create({ name: "doc", topNode: true, content: "sectionTitle block*" }),
  Ids, SectionTitle, Heading, ListItem, list("bulletList", "ul", /^\s*([-+*])\s$/, "Mod-Shift-8"), list("orderedList", "ol", /^1[.)]\s$/, "Mod-Shift-7"), Quote, Callout, Cite,
  atom("tableBlock", { caption: null, header: [], rows: [] }, TableView),
  atom("chartBlock", { caption: null, chart: { type: "bar", categories: [], series: [] } }, ChartView),
  atom("diagramBlock", { caption: null, mermaid: "" }, DiagramView),
  atom("imageBlock", { assetId: "", caption: null, alt: "" }, ImageView),
  atom("equationBlock", { latex: "" }, EquationView),
  atom("pageBreak", {}, PageBreakView),
];
