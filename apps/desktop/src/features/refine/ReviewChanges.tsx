import { TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import type { Block } from "@/lib/document";
import { ChangePairs } from "./ChangePairs";
import { blockLines, blockPairs } from "./lines";
import type { InlinePart, Proposal, RefineChange } from "./types";

const Warn = ({ children }: { children: ReactNode }) => <p role="note" className="mt-2 flex gap-2 text-[0.78125rem] leading-[1.125rem] text-brass-ink"><TriangleAlert aria-hidden className="mt-px size-3.5 shrink-0" /><span>{children}</span></p>;
/** The words are the same (only their formatting changed): both versions, with nothing marked. */
const same = (blocks: Block[]): InlinePart[] => [{ op: "equal", text: blocks.flatMap(blockLines).join("\n") }];

/** What a suggestion changes, old and new under each other. With several changes each has a tick, and what is not ticked
 *  stays as it was; the page shows the same choice. */
export function ReviewChanges({ proposal, kept, onToggle }: { proposal: Proposal; kept: RefineChange[]; onToggle: (blockId: string) => void }) {
  const { t } = useTranslation("create");
  const several = proposal.changes.length > 1;
  return (
    <>
      <ol aria-label={t("refine.review")} className="divide-y divide-border border-y border-border">
        {proposal.changes.map((c, i) => {
          const pairs = blockPairs([c.before], c.after), on = kept.includes(c);
          return (
            <li key={c.blockId} className="py-3">
              {several && (
                <label className="mb-2 flex cursor-pointer items-center gap-2 text-[0.8125rem] font-medium">
                  <input type="checkbox" checked={on} onChange={() => onToggle(c.blockId)} aria-label={t("refine.acceptChange", { n: i + 1 })} className="size-4 accent-accent" />{t(`refine.blockType.${c.before.type}`)}
                </label>
              )}
              <ChangePairs className={cn(!on && "opacity-50")} pairs={pairs.length ? pairs : [{ before: same([c.before]), after: same(c.after) }]} />
              {c.droppedCitations.length > 0 && <Warn>{t("refine.droppedCitations", { count: c.droppedCitations.length })}</Warn>}
              {c.drift && <Warn>{t("refine.drift")}</Warn>}
              {c.snippetFallback && <p role="note" className="mt-2 text-[0.78125rem] leading-[1.125rem] text-muted">{t("refine.snippetFallback")}</p>}
            </li>
          );
        })}
      </ol>
      {proposal.skipped.filter((s) => s.reason !== "unchanged").map((s) => <p key={s.blockId} className="text-[0.78125rem] leading-[1.125rem] text-muted">{t(`refine.skipReason.${s.reason}`)}</p>)}
    </>
  );
}
