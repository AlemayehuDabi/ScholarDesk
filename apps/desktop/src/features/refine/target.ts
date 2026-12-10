import type { Node as PMNode } from "@tiptap/pm/model";
import { inlineToRich } from "@/editor/convert";
import type { Section } from "@/lib/document";
import type { RefineSelection } from "./types";

export interface RefineTarget extends RefineSelection { sectionTitle: string }

const SNIPPET_NODES = new Set(["paragraph", "heading", "callout"]);

/** What the user's selection means for refine: the blocks it touches (all in one section), and, when it is a
 *  stretch of text inside one paragraph, that exact text. A cursor means "the block it is in"; a cursor in a
 *  section title means "the whole section". Pure: the caller passes the ProseMirror document and range. */
export function targetFromSelection(doc: PMNode, from: number, to: number, sections: Section[]): RefineTarget | null {
  let current: string | null = null;
  let sectionId: string | null = null;
  const hits: { id: string; node: PMNode; offset: number }[] = [];
  let titleHit: string | null = null;
  doc.forEach((node, offset) => {
    const end = offset + node.nodeSize;
    if (node.type.name === "sectionTitle") current = String(node.attrs.sectionId ?? "");
    const hit = from === to ? offset < from && from < end : from < end && to > offset;
    if (!hit) return;
    if (node.type.name === "sectionTitle") { titleHit ??= current; return; }
    const id = node.attrs.blockId as string | null | undefined;
    if (!id) return;
    sectionId ??= current;
    if (current === sectionId) hits.push({ id, node, offset });
  });
  const byId = new Map(sections.map((s) => [s.id, s]));
  if (hits.length === 0) {
    const s = titleHit ? byId.get(titleHit) : undefined;
    return s && s.blocks.length ? { sectionId: s.id, blockIds: s.blocks.map((b) => b.id), snippet: null, sectionTitle: s.title } : null;
  }
  const sec = byId.get(sectionId ?? "");
  let snippet: string | null = null;
  const only = hits.length === 1 ? hits[0] : undefined;
  if (only && from !== to && SNIPPET_NODES.has(only.node.type.name)) {
    const start = only.offset + 1, stop = only.offset + only.node.nodeSize - 1;
    // inside one textblock a slice is the inline content itself; across an open boundary it is wrapped in the block
    const nodes = (doc.slice(from, to).content.toJSON() ?? []) as { type: string; content?: Parameters<typeof inlineToRich>[0] }[];
    const inline = nodes.length > 0 && nodes.every((n) => n.type === "text" || n.type === "cite") ? nodes : nodes.length === 1 ? nodes[0]?.content : undefined;
    const text = inline ? inlineToRich(inline as Parameters<typeof inlineToRich>[0]).trim() : "";
    if (text && !(from <= start && to >= stop)) snippet = text; // the whole block selected is just "refine the block"
  }
  return { sectionId: sectionId ?? "", blockIds: hits.map((h) => h.id), snippet, sectionTitle: sec?.title ?? "" };
}

/** The whole of one section (or slide) as a target. */
export function sectionTarget(s: Section): RefineTarget | null {
  return s.blocks.length ? { sectionId: s.id, blockIds: s.blocks.map((b) => b.id), snippet: null, sectionTitle: s.title } : null;
}
