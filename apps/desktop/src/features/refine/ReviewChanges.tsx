import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui";
import type { ApplyProblem } from "./useRefine";
import type { InlinePart, Proposal } from "./types";

export function DiffText({ parts }: { parts: InlinePart[] }) {
  const { t } = useTranslation("create");
  return (
    <p className="read whitespace-pre-wrap text-[15px]">
      {parts.map((p, i) => p.op === "equal" ? <span key={i}>{p.text} </span>
        : p.op === "delete" ? <del key={i} className="rounded-sm bg-danger-wash px-0.5 text-danger"><span className="sr-only">{t("refine.removed")}: </span>{p.text} </del>
        : <ins key={i} className="rounded-sm bg-ok-wash px-0.5 no-underline"><span className="sr-only">{t("refine.added")}: </span><span className="underline decoration-ok">{p.text}</span> </ins>)}
    </p>
  );
}

/** The AI's proposal as a diff: nothing is changed until the user accepts, and each change can be refused. */
export function ReviewChanges({ proposal, problem, onApply, onDiscard, onRetry }: {
  proposal: Proposal;
  problem: ApplyProblem | null;
  onApply: (blockIds: string[], toBranch?: string) => void;
  onDiscard: () => void;
  onRetry: () => void;
}) {
  const { t } = useTranslation("create");
  const [picked, setPicked] = useState<Set<string>>(() => new Set(proposal.changes.map((c) => c.blockId)));
  const toggle = (id: string) => setPicked((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const none = proposal.changes.length === 0;
  return (
    <section aria-label={t("refine.review")} className="space-y-3 border-t border-border pt-5">
      <h3 className="text-[15px] font-semibold">{t("refine.review")}</h3>
      {none && <p role="status" className="text-sm text-muted">{t("refine.nothingChanged")}</p>}
      <ol className="space-y-2">
        {proposal.changes.map((c, i) => (
          <li key={c.blockId} className="rounded-xl border border-border bg-bg p-3">
            <label className="mb-2 flex items-center gap-2 text-[13px] font-medium text-text-2">
              <input type="checkbox" className="accent-accent" checked={picked.has(c.blockId)} onChange={() => toggle(c.blockId)} aria-label={t("refine.acceptChange", { n: i + 1 })} />
              {t("refine.change", { n: i + 1 })} · {t(`refine.blockType.${c.before.type}`, { defaultValue: c.before.type })}
              {c.after.length > 1 && <span className="text-muted">({t("refine.splitInto", { count: c.after.length })})</span>}
            </label>
            <DiffText parts={c.inline} />
            {c.droppedCitations.length > 0 && <p role="note" className="mt-1 text-xs text-danger">{t("refine.droppedCitations", { count: c.droppedCitations.length })}</p>}
            {c.drift && <p role="note" className="mt-1 text-xs text-danger">{t("refine.drift")}</p>}
            {c.snippetFallback && <p role="note" className="mt-1 text-xs text-muted">{t("refine.snippetFallback")}</p>}
          </li>
        ))}
      </ol>
      {proposal.skipped.length > 0 && (
        <ul className="space-y-0.5 text-xs text-muted" aria-label={t("refine.skipped")}>
          {proposal.skipped.map((s) => <li key={s.blockId}>{t(`refine.skipReason.${s.reason}`)}</li>)}
        </ul>
      )}
      {problem?.kind === "conflict" && <div role="alert" className="space-y-2 text-sm text-danger"><p>{t("refine.conflict")}</p><Button size="sm" onClick={onRetry}>{t("refine.again")}</Button></div>}
      {problem?.kind === "error" && <p role="alert" className="text-sm text-danger">{t("refine.failed", { error: problem.message })}</p>}
      <div className="flex flex-wrap gap-2">
        <Button disabled={picked.size === 0 || none || problem?.kind === "conflict"} onClick={() => onApply([...picked])}>{t("refine.apply", { count: picked.size })}</Button>
        <Button variant="secondary" disabled={picked.size === 0 || none || problem?.kind === "conflict"} onClick={() => onApply([...picked], `try-${new Date().toISOString().slice(5, 16).replace(/[:T]/g, "-")}`)}>{t("refine.tryBranch")}</Button>
        <Button variant="ghost" onClick={onDiscard}>{none ? t("refine.close") : t("refine.discard")}</Button>
      </div>
    </section>
  );
}
