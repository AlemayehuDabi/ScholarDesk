import { ArrowRight, Check, RotateCcw, X } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ToolButton } from "@/components/tools";
import { Button } from "@/components/ui";
import type { Suggestion } from "./types";
import type { useProofread } from "./useRefine";

const plain = (s: string) => s.trim().replace(/[.…]+$/u, "").toLocaleLowerCase();

/** What the spelling check found: each suggestion is fixed or skipped by itself, or a whole list at once. */
export function ProofreadPanel({ pf, locked, onShow, choose }: {
  pf: ReturnType<typeof useProofread>; locked: boolean;
  /** Show the words on the page. */
  onShow: (s: Suggestion) => void;
  /** What to do instead of trying again when there is no model. */
  choose: ReactNode;
}) {
  const { t } = useTranslation("create");
  if (pf.running) return null;
  if (pf.problem) return (
    <div role="alert" className="space-y-2"><p className="text-[0.875rem] leading-[1.3125rem] text-danger [overflow-wrap:anywhere]">{pf.problem.kind === "conflict" ? t("proofread.stale") : t("proofread.failed", { error: pf.problem.message })}</p>
      <div className="flex gap-2">{choose ?? <Button size="sm" variant="secondary" disabled={locked} onClick={() => void pf.run()}><RotateCcw aria-hidden />{t("suggest.checkAgain")}</Button>}<Button size="sm" variant="ghost" onClick={pf.discard}>{t("export.close")}</Button></div></div>
  );
  if (!pf.result) return null;
  const found = pf.result.suggestions, errors = found.filter((s) => s.kind === "spelling" || s.kind === "grammar"), ideas = found.filter((s) => !errors.includes(s));
  const issue = (s: Suggestion) => {
    const kind = t(`proofread.kind.${s.kind}`);
    return (
      <li key={s.id} className="relative flex items-start gap-1 px-2 py-2 hover:bg-fill">
        <button type="button" onClick={() => onShow(s)} aria-label={t("proofread.show", { text: s.original })} className="min-w-0 flex-1 text-start after:absolute after:inset-0">
          <span dir="auto" className="flex flex-wrap items-center gap-x-1.5 text-[0.84375rem] leading-5 [overflow-wrap:anywhere]">
            <del className="rounded-sm bg-danger-wash text-danger"><span className="sr-only">{t("refine.removed")}: </span>{s.original}</del><ArrowRight aria-hidden className="size-3 shrink-0 text-muted rtl:-scale-x-100" /><ins className="rounded-sm bg-ok-wash text-ok no-underline"><span className="sr-only">{t("refine.added")}: </span>{s.suggestion}</ins>
          </span>
          <span dir="auto" className="block text-[0.78125rem] leading-[1.125rem] text-muted">{plain(s.reason) === plain(kind) || !s.reason ? kind : s.reason}</span>
        </button>
        <span className="relative z-[1] flex"><ToolButton icon={Check} label={t("assistant.fix")} className="size-7 text-ok hover:text-ok" disabled={locked} onClick={() => void pf.accept([s.id])} /><ToolButton icon={X} label={t("assistant.skip")} className="size-7" onClick={() => pf.skip(s.id)} /></span>
      </li>
    );
  };
  const issues = (title: string, list: Suggestion[]) => list.length > 0 && (
    <section aria-label={title}>
      <div className="flex min-h-9 items-center gap-2"><h3 className="font-sans text-[0.8125rem] font-semibold">{title}</h3>
        {list.length > 1 && <Button size="sm" variant="ghost" className="-me-2 ms-auto px-2" disabled={locked} onClick={() => void pf.accept(list.map((s) => s.id))}>{t("assistant.fixAll", { count: list.length })}</Button>}</div>
      <ul className="-mx-2 divide-y divide-border border-y border-border">{list.map(issue)}</ul>
    </section>
  );
  return (
    <section aria-label={t("assistant.checkSpelling")} className="space-y-3">
      <p role="status" className="text-[0.875rem] leading-[1.3125rem]">{found.length ? t("assistant.proofFound", { count: found.length }) : t("proofread.none")}</p>
      {issues(t("suggest.errors"), errors)}
      {issues(t("suggest.ideas"), ideas)}
      {[pf.skipped > 0 && t("proofread.skipped", { count: pf.skipped }), pf.result.failed > 0 && t("proofread.failedParts", { count: pf.result.failed }), pf.result.truncated && t("proofread.truncated")].filter(Boolean).map((x) => <p key={String(x)} className="text-[0.78125rem] leading-[1.125rem] text-muted">{x}</p>)}
      <Button size="sm" variant="secondary" onClick={pf.discard}>{t("export.close")}</Button>
    </section>
  );
}
