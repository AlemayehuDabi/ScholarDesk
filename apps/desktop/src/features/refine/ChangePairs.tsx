import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import type { LinePair } from "./lines";
import type { InlinePart } from "./types";

/** Marked words. Colour is never the only sign: what went is struck through, what came is underlined. */
export function Marked({ parts }: { parts: InlinePart[] }) {
  return parts.map((p, i) => p.op === "equal" ? <span key={i}>{p.text}</span>
    : p.op === "delete" ? <del key={i} className="rounded-sm bg-danger-wash text-danger">{p.text}</del>
    : <ins key={i} className="rounded-sm bg-ok-wash text-ok decoration-ok/50 underline-offset-2">{p.text}</ins>);
}

/** Old and new lines under each other, so each can be read as a sentence. */
export function ChangePairs({ pairs, className }: { pairs: LinePair[]; className?: string }) {
  const { t } = useTranslation("create");
  const row = (name: string, parts: InlinePart[], old: boolean) => (
    <><dt className="pt-px text-[0.75rem] leading-5 text-muted">{name}</dt><dd dir="auto" className={cn("min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]", old && "text-muted")}><Marked parts={parts} /></dd></>
  );
  return (
    <ol className={cn("divide-y divide-border text-[0.84375rem] leading-5", className)}>
      {pairs.map((p, i) => (
        <li key={i} className="py-2.5 first:pt-0 last:pb-0">
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1">
            {p.before && row(t(p.after ? "suggest.before" : "refine.removed"), p.before, true)}
            {p.after && row(t(p.before ? "suggest.after" : "refine.added"), p.after, false)}
          </dl>
        </li>
      ))}
    </ol>
  );
}
