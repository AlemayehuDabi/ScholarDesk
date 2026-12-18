import { Fragment, type ReactNode } from "react";
import { Chip } from "@/components/ui/chip";

type Render = (children: ReactNode) => ReactNode;

const TAGS: Record<string, Render> = {
  b: (children) => <b>{children}</b>,
  i: (children) => <i>{children}</i>,
  kbd: (children) => <kbd dir="ltr">{children}</kbd>,
  mark: (children) => <mark>{children}</mark>,
  del: (children) => <del>{children}</del>,
  ins: (children) => <ins>{children}</ins>,
  chip: (children) => <Chip>{children}</Chip>,
};

/**
 * Turns the few tags allowed in messages (`<b>`, `<chip>`, `<del>`…) into elements.
 * Anything else, such as a link, is supplied by the caller. Unknown tags throw, so a typo in a
 * translation fails the build instead of reaching a page.
 */
export function rich(text: string, extra: Record<string, Render> = {}): ReactNode {
  const pattern = /<(\w+)>([\s\S]*?)<\/\1>/g;
  const nodes: ReactNode[] = [];
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    const [whole, tag = "", inner = ""] = match;
    const render = extra[tag] ?? TAGS[tag];
    if (!render) throw new Error(`Unknown tag <${tag}> in message: ${text}`);
    if (match.index > last) nodes.push(text.slice(last, match.index));
    nodes.push(<Fragment key={match.index}>{render(rich(inner, extra))}</Fragment>);
    last = match.index + whole.length;
  }
  if (last === 0) return text;
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}
