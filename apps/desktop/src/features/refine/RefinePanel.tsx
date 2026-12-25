import { Languages, MoreHorizontal, RotateCcw, Sparkles, SpellCheck } from "lucide-react";
import { useEffect, useRef, useState, type Ref } from "react";
import { useTranslation } from "react-i18next";
import { ToolMenu } from "@/components/Menu";
import { Segmented } from "@/components/tools";
import { Button } from "@/components/ui";
import { nameOf } from "@/features/create/document/printed";
import type { Suggested } from "@/features/create/document/useSuggestion";
import { PromptBox } from "@/features/create/PromptBox";
import { ChooseModel, ModelNotice, useModel } from "@/features/models/ChooseModel";
import type { Document } from "@/lib/document";
import { LANGUAGE_NAMES, LANGUAGES } from "@/lib/i18n";
import { ACTION_ICONS } from "./actions";
import { ControlsEditor } from "./ControlsEditor";
import { ProofreadPanel } from "./ProofreadPanel";
import { ReviewChanges } from "./ReviewChanges";
import type { RefineTarget } from "./target";
import { NO_CONTROLS, controlsActive, type Controls, type RefineRequest, type Suggestion } from "./types";
import { useQuickActions, type useProofread, type useRefine } from "./useRefine";

const action = "flex min-h-8 w-full items-center gap-2 rounded-tool px-2 py-1 text-start text-[0.8125rem] leading-[1.0625rem] text-text-2 hover:bg-fill hover:text-text disabled:pointer-events-none disabled:opacity-40 [&_svg]:size-4 [&_svg]:shrink-0";

/** Change what is chosen on the page: a quick action, or in the user's own words. The new text is shown on the page and
 *  here, and the document changes only when it is accepted. Spelling is checked in the whole document. */
export function RefinePanel({ box, doc, target, wider, scope, onScope, change, rf, pf, locked, onShow }: {
  /** The message box, for the page to put the caret in. */
  box: Ref<HTMLTextAreaElement>;
  doc: Document;
  /** The text that the next change is about. */
  target: RefineTarget | null;
  /** The section around it has more text, so the change can also be about all of it. */
  wider: boolean; scope: "selection" | "section"; onScope: (s: "selection" | "section") => void;
  change: Suggested; rf: ReturnType<typeof useRefine>; pf: ReturnType<typeof useProofread>;
  locked: boolean;
  onShow: (s: Suggestion) => void;
}) {
  const { t } = useTranslation("create");
  const actions = useQuickActions(), model = useModel();
  const [draft, setDraft] = useState(""), [controls, setControls] = useState<Controls>(NO_CONTROLS);
  const [applied, setApplied] = useState(false);
  const { proposal, kept } = change, busy = rf.running || pf.running, found = !pf.running && (pf.result || pf.problem);
  const composer = !proposal && !found, noModel = !busy && model.none; // what the foot of the panel holds
  const can = !!target?.blockIds.length && !busy && !locked && !model.none;
  const ask = (req: RefineRequest) => { if (target) { setApplied(false); change.ask(target, { ...req, controls }); } };
  const quick = (key: string, params: Record<string, string> = {}) => ask({ action: key, params, instruction: draft.trim() || undefined });
  const send = () => { if (!can || !draft.trim()) return; ask({ instruction: draft.trim() }); setDraft(""); };
  const accept = async (branch?: string) => { if (await change.accept(branch)) setApplied(!branch); };
  const choose = model.none && !model.loading ? <ChooseModel model={model} /> : null;
  const name = t("refine.untitled"), section = target ? nameOf({ title: target.sectionTitle }) || name : "";
  const count = target?.blockIds.length ?? 0, only = count === 1 ? doc.sections.flatMap((s) => s.blocks).find((b) => b.id === target?.blockIds[0]) : undefined;
  const about = !target ? t("refine.noTarget") : target.snippet ? t("refine.targetSnippet", { section }) : (wider ? scope === "section" : count > 1) ? t("refine.targetSection", { section })
    : only ? t("refine.targetPart", { part: t(`refine.blockType.${only.type}`), section }) : t("refine.targetParts", { count, section });
  const translate = (actions.data ?? []).find((a) => a.needs.includes("language"));

  // what was asked for is what the reader looks at next
  const top = useRef<HTMLDivElement>(null), answer = !!proposal || !!found;
  useEffect(() => { if (answer) top.current?.scrollTo?.({ top: 0 }); }, [answer]);

  return (
    <div className="flex h-full flex-col">
      <div ref={top} className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 pb-4 pt-1">
        {rf.branch && <p role="status" className="text-[0.8125rem] leading-[1.1875rem] text-ok">{t("refine.branchSaved", { name: rf.branch })}</p>}
        {applied && !proposal && !busy && <p role="status" className="text-[0.8125rem] leading-[1.1875rem] text-ok">{t("assistant.applied")}</p>}
        {busy ? (
          <div className="space-y-3"><p role="status" className="text-[0.875rem] leading-[1.3125rem]">{t(rf.running ? "refine.working" : "proofread.running")}</p>
            <div aria-hidden className="sd-wait space-y-2.5">{[92, 100, 64].map((w) => <i key={w} className="block h-2.5 rounded-full bg-fill-strong" style={{ width: `${w}%` }} />)}</div></div>
        ) : proposal ? (
          <>
            <p role="status" className="text-[0.875rem] leading-[1.3125rem]">{t(proposal.changes.length ? "assistant.proposal" : "refine.nothingChanged")}</p>
            {(proposal.changes.length > 0 || proposal.skipped.length > 0) && <ReviewChanges proposal={proposal} kept={kept} onToggle={change.toggle} />}
            {proposal.changes.length > 0 && <p className="text-[0.78125rem] leading-[1.125rem] text-muted">{t("refine.smallModel")}</p>}
          </>
        ) : rf.problem?.kind === "error" ? (
          <div role="alert" className="space-y-2"><p className="text-[0.875rem] leading-[1.3125rem] text-danger [overflow-wrap:anywhere]">{t("refine.failed", { error: rf.problem.message })}</p>
            <div className="flex gap-2">{choose ?? <Button size="sm" variant="secondary" disabled={locked} onClick={change.again}><RotateCcw aria-hidden />{t("slide.tryAgain")}</Button>}<Button size="sm" variant="ghost" onClick={change.discard}>{t("export.close")}</Button></div></div>
        ) : found ? <ProofreadPanel pf={pf} locked={locked} onShow={onShow} choose={choose} /> : (
          <>
            <section aria-label={t("refine.quick")}>
              {/* a short window keeps its room for the actions */}
              <h3 className="title-serif text-[1.375rem] leading-[1.6875rem] [@media(max-height:650px)]:sr-only">{t("assistant.helloWritten")}</h3>
              <div className="-mx-2 mt-2.5 grid grid-cols-2 gap-x-1 [@media(max-height:650px)]:mt-0">
                {(actions.data ?? []).filter((a) => a !== translate).map((a) => { const Icon = ACTION_ICONS[a.key] ?? Sparkles; return <button key={a.key} type="button" disabled={!can} onClick={() => quick(a.key)} className={action}><Icon aria-hidden />{t(`refine.actions.${a.key}`, { defaultValue: a.label })}</button>; })}
                {translate && <ToolMenu label={t(`refine.actions.${translate.key}`, { defaultValue: translate.label })} value={t(`refine.actions.${translate.key}`, { defaultValue: translate.label })} icon={Languages} disabled={!can}
                  className="h-auto min-h-8 w-full justify-start gap-2 whitespace-normal px-2 py-1 text-start leading-[1.0625rem] [&_svg]:shrink-0" items={LANGUAGES.filter((l) => l !== doc.language).map((l) => ({ key: l, label: LANGUAGE_NAMES[l] ?? l, onSelect: () => quick(translate.key, { language: l }) }))} />}
              </div>
            </section>
            <section aria-label={t("refine.wholeDocument")} className="border-t border-border pt-3">
              <h3 className="font-sans text-[0.8125rem] font-semibold">{t("refine.wholeDocument")}</h3>
              <button type="button" disabled={busy || locked || model.none} onClick={() => { setApplied(false); rf.discard(); void pf.run(); }} className={`${action} -mx-2 mt-1`}><SpellCheck aria-hidden />{t("assistant.checkSpelling")}</button>
            </section>
          </>
        )}
      </div>

      {(proposal || composer || noModel) && <div className="shrink-0 space-y-2 border-t border-border px-3 pb-3 pt-2.5">
        {proposal && (
          <div className="space-y-2 px-1">
            {rf.problem && <p role="alert" className="text-[0.8125rem] leading-[1.125rem] text-danger">{rf.problem.kind === "conflict" ? t("refine.conflict") : `${t("trouble.accept")} ${rf.problem.message}`}</p>}
            <div className="flex flex-wrap items-center gap-2">
              {rf.problem?.kind === "conflict" ? <Button onClick={change.again}>{t("refine.again")}</Button>
                : proposal.changes.length > 0 && <Button disabled={kept.length === 0} onClick={() => void accept()}>{kept.length === proposal.changes.length ? t("assistant.accept") : t("refine.acceptSome", { count: kept.length })}</Button>}
              <Button variant="secondary" onClick={change.discard}>{t(proposal.changes.length ? "refine.discard" : "refine.close")}</Button>
              {rf.problem?.kind !== "conflict" && <span className="ms-auto"><ToolMenu label={t("common:actions.more")} icon={MoreHorizontal} align="end" items={[
                { key: "again", label: t("slide.tryAgain"), icon: RotateCcw, disabled: locked || model.none, onSelect: change.again },
                ...(kept.length ? [{ key: "branch", label: t("refine.tryBranch"), onSelect: () => void accept(`try-${new Date().toISOString().slice(5, 16).replace(/[:T]/g, "-")}`) }] : []),
              ]} /></span>}
            </div>
          </div>
        )}
        {noModel && <ModelNotice model={model} text={t("refine.noModel")}><ChooseModel model={model} /></ModelNotice>}
        {composer && (
          <>
            {wider && <Segmented label={t("refine.scope")} value={scope} onChange={onScope} disabled={busy} className="w-full" options={[{ value: "selection", label: t("refine.scopeSelection") }, { value: "section", label: t("refine.scopeSection") }]} />}
            <PromptBox ref={box} value={draft} onChange={setDraft} onSend={send} onStop={() => void (rf.running ? rf.cancel() : pf.cancel())} busy={busy} disabled={!can}
              label={t("slide.sayWhat")} sendLabel={t("assistant.send")} stopLabel={t("outline.stop")} about={<span role="status" dir="auto" className={target ? "truncate" : ""}>{about}</span>}
              tools={<ControlsEditor value={controls} onChange={setControls} onApply={can && controlsActive(controls) ? () => ask({}) : null} />} />
          </>
        )}
      </div>}
    </div>
  );
}
