import { Sparkles } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button, ProgressBar } from "@/components/ui";
import { ControlsEditor } from "./ControlsEditor";
import { ReviewChanges } from "./ReviewChanges";
import { NO_CONTROLS, controlsActive, type Controls, type RefineRequest } from "./types";
import type { RefineTarget } from "./target";
import { useQuickActions, type useRefine } from "./useRefine";

const LANGS = ["en", "fr", "ar"] as const;

/** Refine what is selected: quick actions, a free instruction, and tone/length/level controls. The result is
 *  a diff to review; the document only changes when the user accepts. */
export function RefinePanel({ target, sectionTarget, rf, disabled }: {
  target: RefineTarget | null;
  /** The whole section/slide containing the selection, offered as a wider scope. */
  sectionTarget: RefineTarget | null;
  rf: ReturnType<typeof useRefine>;
  disabled: boolean;
}) {
  const { t } = useTranslation("create");
  const actions = useQuickActions();
  const [instruction, setInstruction] = useState("");
  const [controls, setControls] = useState<Controls>(NO_CONTROLS);
  const [language, setLanguage] = useState<string>("fr");
  const [scope, setScope] = useState<"selection" | "section">("selection");
  const wide = scope === "section" && sectionTarget ? sectionTarget : target;
  const busy = disabled || rf.running;
  const can = wide !== null && !busy;
  const go = (req: RefineRequest) => { if (wide) void rf.run({ sectionId: wide.sectionId, blockIds: wide.blockIds, snippet: wide.snippet }, { ...req, controls }); };
  const count = wide?.blockIds.length ?? 0;
  const hasText = instruction.trim().length > 0;

  return (
    <div className="space-y-5 p-[18px]">
      <section aria-label={t("refine.title")} className="space-y-3">
        <h3 className="text-[15px] font-semibold">{t("refine.title")}</h3>
        <p role="note" className="text-[13px] leading-snug text-muted">{t("refine.smallModel")}</p>
        <p role="status" className="rounded-lg border border-border bg-bg px-3 py-2.5 text-[13px] text-text-2">
          {wide === null ? t("refine.noTarget")
            : wide.snippet ? t("refine.targetSnippet", { section: wide.sectionTitle || t("refine.untitled") })
            : t("refine.target", { count, section: wide.sectionTitle || t("refine.untitled") })}
        </p>
        {target && sectionTarget && target.blockIds.length < sectionTarget.blockIds.length && (
          <div role="radiogroup" aria-label={t("refine.scope")} className="flex gap-2">
            <Button role="radio" aria-checked={scope === "selection"} size="sm" variant={scope === "selection" ? "primary" : "secondary"} onClick={() => setScope("selection")}>{t("refine.scopeSelection")}</Button>
            <Button role="radio" aria-checked={scope === "section"} size="sm" variant={scope === "section" ? "primary" : "secondary"} onClick={() => setScope("section")}>{t("refine.scopeSection")}</Button>
          </div>
        )}
        <div role="group" aria-label={t("refine.quick")} className="grid grid-cols-2 gap-2">
          {(actions.data ?? []).map((a) => (
            <span key={a.key} className={a.needs.includes("language") ? "col-span-2 flex items-center gap-2" : "contents"}>
              {a.needs.includes("language") && (
                <select aria-label={t("refine.language")} value={language} disabled={busy} onChange={(e) => setLanguage(e.target.value)} className="h-7 rounded-lg border border-border-strong bg-surface px-2 text-[13px]">
                  {LANGS.map((l) => <option key={l} value={l}>{t(`refine.lang.${l}`)}</option>)}
                </select>
              )}
              <Button size="sm" variant="secondary" className={a.needs.includes("language") ? "flex-1 justify-start" : "justify-start"} disabled={!can} onClick={() => go({ action: a.key, params: a.needs.includes("language") ? { language } : {}, instruction: instruction || undefined })}>{t(`refine.actions.${a.key}`, { defaultValue: a.label })}</Button>
            </span>
          ))}
        </div>
        <label className="block text-sm"><span className="mb-1.5 block font-medium text-text-2">{t("refine.instruction")}</span>
          <textarea rows={3} value={instruction} disabled={busy} onChange={(e) => setInstruction(e.target.value)} placeholder={t("refine.placeholder")} className="w-full rounded-lg border border-border-strong bg-surface p-3 text-sm" />
        </label>
        <ControlsEditor value={controls} onChange={setControls} disabled={busy} />
        <Button size="lg" className="w-full" disabled={!can || (!hasText && !controlsActive(controls))} onClick={() => go({ instruction })}><Sparkles aria-hidden />{t("refine.run")}</Button>
      </section>

      {rf.running && (
        <div role="status" aria-live="polite" className="space-y-2 rounded-lg border border-brass-rule bg-brass-wash p-3 text-sm">
          <p>{rf.job.message || t("refine.working")}</p><ProgressBar value={rf.job.progress} label={t("refine.working")} />
          <Button size="sm" variant="secondary" onClick={() => void rf.cancel()}>{t("outline.stop")}</Button>
        </div>
      )}
      {!rf.proposal && rf.problem?.kind === "error" && <p role="alert" className="text-sm text-danger">{t("refine.failed", { error: rf.problem.message })}</p>}
      {rf.branch && <p role="status" className="text-sm text-ok">{t("refine.branchSaved", { name: rf.branch })}</p>}
      {rf.proposal && (
        <ReviewChanges proposal={rf.proposal} problem={rf.problem} onApply={(ids, br) => void rf.accept(ids, br)} onDiscard={rf.discard}
          onRetry={() => { const p = rf.proposal; rf.discard(); if (p) void rf.run(p.selection, { instruction: p.instruction, controls }); }} />
      )}
    </div>
  );
}
