export interface Citation {
  n: number;
  chunkId: string;
  docId: string;
  title: string;
  label: string;
  page: number | null;
  pageEnd: number | null;
  slide: number | null;
  heading: string;
  boxes: { page: number; box: number[] }[];
  quote: string;
  /** Set for passages from an offline knowledge pack instead of the library. */
  packId?: string;
  packTitle?: string;
  articlePath?: string;
}

export type Segment = { kind: "text"; text: string } | { kind: "cite"; n: number };

/** Split an answer into text and [n] citation markers (consecutive markers become separate chips). */
export function splitCitations(text: string, validNumbers: ReadonlySet<number>): Segment[] {
  const out: Segment[] = [];
  const re = /\[(\d+)\]/g;
  let last = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const n = Number(m[1]);
    if (!validNumbers.has(n)) continue; // an unknown marker stays plain text, never a fake chip
    if (m.index > last) out.push({ kind: "text", text: text.slice(last, m.index) });
    out.push({ kind: "cite", n });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ kind: "text", text: text.slice(last) });
  return out;
}

/** Where a citation chip should open the reader. */
export function readerLink(c: Pick<Citation, "docId" | "page" | "slide" | "chunkId">): string {
  const q = new URLSearchParams();
  const page = c.slide ?? c.page;
  if (page != null) q.set("page", String(page));
  q.set("hl", c.chunkId);
  return `/reader/${c.docId}?${q.toString()}`;
}

/** Where any citation opens: a library passage in the reader, or a knowledge-pack article in the pack browser. */
export function citationLink(c: Pick<Citation, "docId" | "page" | "slide" | "chunkId" | "packId" | "articlePath">): string {
  if (c.packId) return `/packs?pack=${encodeURIComponent(c.packId)}&article=${encodeURIComponent(c.articlePath ?? "")}`;
  return readerLink(c);
}
