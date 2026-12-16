import { Extension, mergeAttributes, Node } from "@tiptap/core";
import { ReactNodeViewRenderer } from "@tiptap/react";
import { ChartView, DiagramView, EquationView, ImageView, PageBreakView, TableView } from "./nodeviews";

/** Block types that carry a stable `blockId` (the identity ops and versions refer to). */
export const BLOCK_NODE_TYPES = [
  "paragraph", "heading", "bulletList", "orderedList", "blockquote", "callout",
  "tableBlock", "chartBlock", "diagramBlock", "imageBlock", "equationBlock", "pageBreak",
];

export const BlockId = Extension.create({
  name: "blockId",
  addGlobalAttributes() {
    return [{
      types: BLOCK_NODE_TYPES,
      attributes: { blockId: { default: null, keepOnSplit: false, rendered: false } },
    }];
  },
});

/** Quote source, kept as an attribute on the blockquote. */
export const QuoteSource = Extension.create({
  name: "quoteSource",
  addGlobalAttributes() {
    return [{ types: ["blockquote"], attributes: { source: { default: null, rendered: false } } }];
  },
});

export const Cite = Node.create({
  name: "cite",
  group: "inline",
  inline: true,
  atom: true,
  addAttributes() { return { refId: { default: "" } }; },
  parseHTML() { return [{ tag: "span[data-cite]" }]; },
  renderHTML({ node, HTMLAttributes }) {
    return ["span", mergeAttributes(HTMLAttributes, { "data-cite": node.attrs.refId, class: "mx-px rounded border border-brass-rule bg-brass-wash px-1.5 align-[0.1em] font-sans text-[0.78em] font-medium text-brass-ink", title: String(node.attrs.refId) }), "[ref]"];
  },
});

export const Callout = Node.create({
  name: "callout",
  group: "block",
  content: "inline*",
  addAttributes() { return { variant: { default: "info" } }; },
  parseHTML() { return [{ tag: "div[data-callout]" }]; },
  renderHTML({ node, HTMLAttributes }) {
    const v = String(node.attrs.variant);
    const tone = v === "warning" ? "border-danger bg-danger-wash" : v === "tip" ? "border-ok bg-ok-wash" : "border-brass bg-brass-wash";
    return ["div", mergeAttributes(HTMLAttributes, { "data-callout": v, class: `my-3 rounded-md border-s-4 px-4 py-2.5 ${tone}` }), 0];
  },
});

export const SectionTitle = Node.create({
  name: "sectionTitle",
  group: "block",
  content: "inline*",
  defining: true,
  addAttributes() { return { sectionId: { default: null, rendered: false }, level: { default: 1 }, status: { default: "done" } }; },
  parseHTML() { return [{ tag: "div[data-section-title]" }]; },
  renderHTML({ node, HTMLAttributes }) {
    const level = Number(node.attrs.level) || 1;
    const size = level === 1 ? "text-[1.65rem]" : level === 2 ? "text-[1.35rem]" : "text-[1.15rem]";
    const pending = node.attrs.status === "outline" ? " opacity-60" : "";
    return ["div", mergeAttributes(HTMLAttributes, { "data-section-title": String(node.attrs.sectionId ?? ""), "data-status": String(node.attrs.status), class: `title-serif mt-9 leading-tight ${size}${pending}` }), 0];
  },
});

function atom(name: string, attrs: Record<string, unknown>, view: Parameters<typeof ReactNodeViewRenderer>[0]) {
  return Node.create({
    name, group: "block", atom: true, draggable: true, selectable: true,
    addAttributes() { return Object.fromEntries(Object.entries(attrs).map(([k, d]) => [k, { default: d }])); },
    parseHTML() { return [{ tag: `div[data-atom="${name}"]` }]; },
    renderHTML({ HTMLAttributes }) { return ["div", mergeAttributes(HTMLAttributes, { "data-atom": name })]; },
    addNodeView() { return ReactNodeViewRenderer(view); },
  });
}

export const TableBlock = atom("tableBlock", { caption: null, header: [], rows: [] }, TableView);
export const ChartBlock = atom("chartBlock", { caption: null, chart: { type: "bar", categories: [], series: [] } }, ChartView);
export const DiagramBlock = atom("diagramBlock", { caption: null, mermaid: "" }, DiagramView);
export const ImageBlock = atom("imageBlock", { assetId: "", caption: null, alt: "" }, ImageView);
export const EquationBlock = atom("equationBlock", { latex: "" }, EquationView);
export const PageBreak = atom("pageBreak", {}, PageBreakView);

export const BLOCK_EXTENSIONS = [BlockId, QuoteSource, Cite, Callout, TableBlock, ChartBlock, DiagramBlock, ImageBlock, EquationBlock, PageBreak];
