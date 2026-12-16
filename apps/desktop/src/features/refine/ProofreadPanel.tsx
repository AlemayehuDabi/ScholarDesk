import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Badge, Button, ProgressBar } from "@/components/ui";
import type { useProofread } from "./useRefine";

/** Grammar, spelling, clarity and repetition suggestions, accepted or rejected one by one. */
export function ProofreadPanel({ pf, disabled }: { pf: ReturnType<typeof useProofread>; disabled: boolean }) {
  const { t } = useTranslation("create");
  const [rejected, setRejected] = useState<Set<string>>(new Set());
  const list = pf.result?.suggestions ?? [];
  const chosen = list.filter((s) => !rejected.has(s.id));
  const toggle = (id: string) => setRejected((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  return (
    <section aria-label={t("proofread.title")} className="space-y-3">
      <h3 className="text-[15px] font-semibold">{t("proofread.title")}</h3>
      <p className="text-[13px] leading-snug text-muted">{t("proofread.hint")}</p>
      <Button size="sm" variant="secondary" disabled={disabled || pf.running} onClick={() => { setRejected(new Set()); void pf.run(); }}>{t("proofread.run")}</Button>
      {pf.running && (
        <div role="status" aria-live="polite" className="space-y-1 text-sm">
          <p>{pf.job.message || t("proofread.running")}</p><ProgressBar value={pf.job.progress} label={t("proofread.running")} />
          <Button size="sm" variant="secondary" onClick={() => void pf.cancel()}>{t("outline.stop")}</Button>
        </div>
      )}
      {pf.problem?.kind === "error" && <p role="alert" className="text-sm text-danger">{t("refine.failed", { error: pf.problem.message })}</p>}
      {pf.problem?.kind === "conflict" && <p role="alert" className="text-sm text-danger">{t("refine.conflict")}</p>}
      {pf.result && (
        <div className="space-y-2">
          <p role="status" className="text-xs text-muted">{list.length === 0 ? t("proofread.none") : t("proofread.found", { count: list.length })}{pf.result.truncated ? ` ${t("proofread.truncated")}` : ""}{pf.result.failed ? ` ${t("proofread.failedParts", { count: pf.result.failed })}` : ""}</p>
          {pf.skipped > 0 && <p role="status" className="text-xs text-muted">{t("proofread.skipped", { count: pf.skipped })}</p>}
          <ul className="space-y-2">
            {list.map((s) => (
              <li key={s.id} className="rounded-xl border border-border bg-bg p-3 text-sm">
                <label className="flex items-start gap-2">
                  <input type="checkbox" className="mt-1 accent-accent" checked={!rejected.has(s.id)} onChange={() => toggle(s.id)} aria-label={t("proofread.accept", { original: s.original })} />
                  <span className="min-w-0 flex-1">
                    <span className="block"><del className="rounded-sm bg-danger-wash px-0.5 text-danger"><span className="sr-only">{t("refine.removed")}: </span>{s.original}</del>{" → "}<ins className="rounded-sm bg-ok-wash px-0.5 no-underline"><span className="sr-only">{t("refine.added")}: </span>{s.suggestion}</ins></span>
                    <span className="mt-0.5 flex items-center gap-2 text-xs text-muted"><Badge tone="outline">{t(`proofread.kind.${s.kind}`)}</Badge>{s.reason}</span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
          {list.length > 0 && <Button size="sm" disabled={disabled || chosen.length === 0} onClick={() => void pf.accept(chosen.map((s) => s.id))}>{t("proofread.apply", { count: chosen.length })}</Button>}
        </div>
      )}
    </section>
  );
}
