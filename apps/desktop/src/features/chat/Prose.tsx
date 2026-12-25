import { Fragment, memo, type ReactNode } from "react";
import { splitCitations } from "@/lib/citations";
import { cn } from "@/lib/cn";

/* An answer set as text. Models write lists, headings, bold words, tables and code with marks (Markdown); printed as they
   are, those marks get in the way of reading. Anything that is not clearly a mark stays exactly as it was written. */

export interface Entry { text: string; lists: ListBlock[] }
export interface ListBlock { kind: "list"; /** The number of the first item, or null for bullets. */ start: number | null; items: Entry[] }
export type Block = ListBlock | { kind: "text" | "head" | "quote" | "code"; text: string } | { kind: "table"; rows: string[][] } | { kind: "rule" };

const ITEM = /^(\s*)(?:[-*•+]|(\d{1,3})[.)])\s+(\S.*)$/;
const HEAD = /^\s{0,3}#{1,6}\s+(.+?)\s*#*\s*$/;
const FENCE = /^\s*(```|~~~)/;
const RULE = /^\s*([-*_])(\s*\1){2,}\s*$/;
const QUOTE = /^\s*>\s?/;
const TABLE = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;
const cells = (line: string) => line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());

export function toBlocks(source: string): Block[] {
  const lines = source.replace(/\r/g, "").replace(/\t/g, "    ").split("\n"), out: Block[] = [];
  let i = 0;
  const isTable = () => lines[i]!.includes("|") && (lines[i + 1] ?? "").includes("|") && TABLE.test(lines[i + 1]!);
  const list = (indent: number): ListBlock => {
    const start = ITEM.exec(lines[i]!)![2], made: ListBlock = { kind: "list", start: start ? Number(start) : null, items: [] };
    while (i < lines.length) {
      const line = lines[i]!, m = ITEM.exec(line), last = made.items.at(-1);
      if (m && !RULE.test(line)) {
        const at = m[1]!.length;
        if (last && at > indent + 1) { last.lists.push(list(at)); continue; }
        if (at < indent || !!m[2] !== (made.start !== null)) break;
        made.items.push({ text: m[3]!, lists: [] });
      } else if (!line.trim()) { // an empty line between two items does not end the list
        let next = i;
        while (next < lines.length && !lines[next]!.trim()) next++;
        const more = ITEM.exec(lines[next] ?? "");
        if (!more || more[1]!.length < indent || (more[1]!.length <= indent + 1 && !!more[2] !== (made.start !== null))) break;
        i = next;
        continue;
      } else if (last && line.startsWith("  ") && !last.lists.length) last.text += `\n${line.trim()}`;
      else break;
      i++;
    }
    return made;
  };
  while (i < lines.length) {
    const line = lines[i]!, fence = FENCE.exec(line), head = HEAD.exec(line), item = ITEM.exec(line);
    if (!line.trim()) i++;
    else if (fence) {
      const end = lines.findIndex((l, n) => n > i && l.trim().startsWith(fence[1]!)), stop = end < 0 ? lines.length : end;
      out.push({ kind: "code", text: lines.slice(i + 1, stop).join("\n") });
      i = stop + 1;
    } else if (head) { out.push({ kind: "head", text: head[1]! }); i++; }
    else if (RULE.test(line)) { out.push({ kind: "rule" }); i++; }
    else if (isTable()) {
      const rows = [cells(line)];
      for (i += 2; i < lines.length && lines[i]!.includes("|"); i++) rows.push(cells(lines[i]!));
      out.push({ kind: "table", rows });
    } else if (item) out.push(list(item[1]!.length));
    else {
      const quote = QUOTE.test(line), text = [];
      for (; i < lines.length && lines[i]!.trim() && QUOTE.test(lines[i]!) === quote && (quote || !text.length || !(ITEM.test(lines[i]!) || HEAD.test(lines[i]!) || FENCE.test(lines[i]!) || RULE.test(lines[i]!) || isTable())); i++) text.push(quote ? lines[i]!.replace(QUOTE, "") : lines[i]!);
      out.push({ kind: quote ? "quote" : "text", text: text.join("\n") });
    }
  }
  return out;
}

/** `code`, **strong** and *emphasis*. A single mark counts only at the edge of a word, so 2*3*4 and file_name_1 stay. */
const MARK = /`([^`\n]+)`|(\*\*|__)(?=\S)([\s\S]*?\S)\2|(^|[\s([{"'“‘«])([*_])(?=[^\s*_])([^*_\n]*[^\s*_])\5(?=$|[\s.,;:!?)\]}"'”’»…])/;

/** One line of text with its marks and its numbers. `cite` draws the number of a source. */
function inline(text: string, numbers: ReadonlySet<number>, cite: (n: number) => ReactNode): ReactNode[] {
  const out: ReactNode[] = [], put = (x: ReactNode) => out.push(<Fragment key={out.length}>{x}</Fragment>);
  const plain = (s: string) => {
    const parts = splitCitations(s, numbers);
    // a number belongs to the word before it, without a gap
    parts.forEach((p, i) => put(p.kind === "cite" ? cite(p.n) : parts[i + 1]?.kind === "cite" ? p.text.trimEnd() : p.text));
  };
  let rest = text;
  for (let m = MARK.exec(rest); m; m = MARK.exec(rest)) {
    plain(rest.slice(0, m.index) + (m[4] ?? ""));
    put(m[1] !== undefined ? <code dir="ltr" className="rounded-[4px] bg-fill px-1 py-px font-mono text-[0.86em]">{m[1]}</code>
      : m[3] !== undefined ? <strong className="font-semibold">{inline(m[3], numbers, cite)}</strong> : <em>{inline(m[6]!, numbers, cite)}</em>);
    rest = rest.slice(m.index + m[0].length);
  }
  plain(rest);
  return out;
}

/** The whole text. `tail` stands right after its last word. */
export const Prose = memo(function Prose({ text, numbers, cite, tail }: { text: string; numbers: ReadonlySet<number>; cite: (n: number) => ReactNode; tail?: ReactNode }) {
  const all = toBlocks(text), line = (s: string) => inline(s, numbers, cite);
  const list = (l: ListBlock, end: ReactNode): ReactNode => {
    const items = l.items.map((x, i) => {
      const last = i === l.items.length - 1;
      return <li key={i} className="ps-1 [&+li]:mt-[0.3em]">{line(x.text)}{last && !x.lists.length && end}{x.lists.map((y, n) => <Fragment key={n}>{list(y, last && n === x.lists.length - 1 && end)}</Fragment>)}</li>;
    });
    const look = "ps-[1.35em] marker:text-muted [li>&]:mt-[0.3em]";
    return l.start === null ? <ul dir="auto" className={cn("list-disc", look)}>{items}</ul> : <ol dir="auto" start={l.start} className={cn("list-decimal marker:tabular-nums", look)}>{items}</ol>;
  };
  return (
    // the style reset sets every <p> in the interface face
    <div className="read space-y-[0.75em] text-[1.0625rem] [overflow-wrap:anywhere] [&_p]:text-inherit [&_p]:[font:inherit]">
      {all.map((b, i) => {
        const end = i === all.length - 1 && tail;
        switch (b.kind) {
          case "list": return <Fragment key={i}>{list(b, end)}</Fragment>;
          case "head": return <h3 key={i} dir="auto" className="pt-[0.35em] font-semibold first:pt-0">{line(b.text)}{end}</h3>;
          case "quote": return <blockquote key={i} dir="auto" className="whitespace-pre-line border-s-2 border-border-strong ps-4 text-text-2">{line(b.text)}{end}</blockquote>;
          case "code": return <pre key={i} dir="ltr" className="overflow-x-auto rounded-tool bg-fill p-3 font-mono text-[0.8125rem] leading-[1.55] [overflow-wrap:normal]">{b.text}{end}</pre>;
          case "rule": return <hr key={i} className="border-border" />;
          case "table": return (
            <div key={i} data-scroll-x className="overflow-x-auto">
              <table className="w-full border-collapse text-[0.9375rem] leading-[1.45] [&_td]:border-t [&_td]:border-border [&_td]:py-1.5 [&_td]:align-top [&_th]:py-1.5 [&_th]:text-start [&_th]:align-bottom [&_th]:font-semibold [&_:is(td,th)+:is(td,th)]:ps-4">
                <thead><tr>{b.rows[0]!.map((c, n) => <th key={n} dir="auto">{line(c)}</th>)}</tr></thead>
                <tbody>{b.rows.slice(1).map((r, n) => <tr key={n}>{r.map((c, k) => <td key={k} dir="auto">{line(c)}</td>)}</tr>)}</tbody>
              </table>
              {end}
            </div>
          );
          default: return <p key={i} dir="auto" className="whitespace-pre-line">{line(b.text)}{end}</p>;
        }
      })}
      {all.length === 0 && tail}
    </div>
  );
});
