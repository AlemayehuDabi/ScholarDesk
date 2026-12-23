import type { Editor } from "@tiptap/core";
import { ArrowLeft, BarChart3, Check, Download, GitCompare, Redo2, Sparkles, Undo2, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { RightPanel } from "@/components/RightPanel";
import { Notice, ToolButton } from "@/components/tools";
import { Button, ProgressBar } from "@/components/ui";
import { DocumentEditor } from "@/editor/DocumentEditor";
import { DocumentIdContext } from "@/lib/assets";
import { wordCount, type Document } from "@/lib/document";
import { useUi, useWide } from "@/stores/ui";
import { DataDialog } from "./DataDialog";
import { ExportDialog } from "./ExportDialog";
import { CompareDialog } from "@/features/refine/CompareDialog";
import { ProofreadPanel } from "@/features/refine/ProofreadPanel";
import { RefinePanel } from "@/features/refine/RefinePanel";
import { SelectionToolbar } from "@/features/refine/SelectionToolbar";
import { sectionTarget, targetFromSelection, type RefineTarget } from "@/features/refine/target";
import { useDocuments } from "./hooks";
import { OutlineEditor } from "./OutlineEditor";
import { PropertiesPanel } from "./PropertiesPanel";
import { OpeningDeck, SlideEditor } from "./slides/SlideEditor";
import { useDocumentSession, type DocumentSession } from "./useDocumentSession";
import { VersionsPanel } from "./VersionsPanel";

/** An open piece of work: slides in the slide editor, everything else as a page of text. */
export function EditorPage() {
  const { docId = "" } = useParams();
  return <OpenWork docId={docId} key={docId} />;
}

function OpenWork({ docId }: { docId: string }) {
  const { t } = useTranslation("create");
  const [params, setParams] = useSearchParams();
  const src = params.get("src") ?? "", request = params.get("request");
  const sources = useMemo(() => src.split(",").filter(Boolean), [src]);
  const session = useDocumentSession(docId, sources);
  const { local, failed } = session;
  // The kind is known from the list before the document itself arrives, so the page opens in its final frame.
  const known = useDocuments().data?.find((d) => d.id === docId)?.kind;
  const slides = (local?.kind ?? known) === "slides";
  useWide(slides);

  const { startOutline } = session;
  const used = useCallback(() => { const next = new URLSearchParams(params); next.delete("request"); setParams(next, { replace: true }); }, [params, setParams]);
  const pickSources = useCallback((ids: string[]) => { const next = new URLSearchParams(params); if (ids.length) next.set("src", ids.join(",")); else next.delete("src"); setParams(next, { replace: true }); }, [params, setParams]);
  // Documents created from the gallery arrive with ?request=… : plan them right away, once. (The slide editor's
  // assistant plans a deck, so that the request shows in the conversation.)
  const started = useRef(false);
  useEffect(() => {
    if (!request || !local || started.current || local.kind === "slides") return;
    started.current = true;
    used();
    void startOutline(request, sources);
  }, [local, request, used, startOutline, sources]);

  if (!local && slides) return <OpeningDeck failed={failed} onRetry={() => void session.reload()} />;
  if (failed && !local) return <div className="flex items-center gap-4 p-8" role="alert">{failed}<Button size="sm" variant="secondary" onClick={() => void session.reload()}>{t("slide.tryAgain")}</Button></div>;
  if (!local) return <div className="p-8 text-muted" role="status">…</div>;
  return (
    <DocumentIdContext.Provider value={docId}>
      {slides ? <SlideEditor session={session} doc={local} sources={sources} onSources={pickSources} request={request} onRequestUsed={used} /> : <DocumentWorkspace session={session} local={local} />}
    </DocumentIdContext.Provider>
  );
}

/** Reports, essays and other documents: the text on a page, with refine, properties and history beside it. */
function DocumentWorkspace({ session, local }: { session: DocumentSession; local: Document }) {
  const { t } = useTranslation("create");
  const docId = local.id;
  const { server, localRef, resetKey, save, saveMsg, busy, failed, locked, reload, flush, edit, startWrite, stop, history: historyCall, restore, refine, proof, applySettings } = session;
  const [panel, setPanel] = useState<"history" | "properties" | "refine">("history");
  const [editor, setEditor] = useState<Editor | null>(null);
  const [selTarget, setSelTarget] = useState<RefineTarget | null>(null);
  const [compare, setCompare] = useState<{ from?: number; to?: string } | null>(null);
  const [dataOpen, setDataOpen] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);

  const openRefine = useCallback(() => { useUi.getState().openRightPanel(); setPanel("refine"); }, []);
  useEffect(() => {
    if (!editor) return;
    const update = () => {
      const d = localRef.current;
      if (!d) return;
      const { from, to } = editor.state.selection;
      setSelTarget(targetFromSelection(editor.state.doc, from, to, d.sections));
    };
    setSelTarget(null); // nothing is selected until the user selects (the editor's initial cursor is not a choice)
    editor.on("selectionUpdate", update);
    return () => { editor.off("selectionUpdate", update); };
  }, [editor, resetKey, localRef]);

  const insertData = async (kind: "table" | "chart", text: string, chartType: "bar" | "line" | "pie" | "scatter") => {
    const problem = await session.insertData(null, kind, text, chartType);
    if (problem === null) setDataOpen(false);
    setDataError(problem);
  };

  const planned = local.sections.length === 0 || local.sections.every((s) => s.status === "outline");
  const target = selTarget;
  const wholeSection = target ? (() => { const sec = local.sections.find((x) => x.id === target.sectionId); return sec ? sectionTarget(sec) : null; })() : null;
  const written = local.sections.filter((s) => s.status === "done").length;
  const exportButton = <Button size="sm" disabled={locked || planned} onClick={() => void flush().then((ok) => ok && setExportOpen(true))}><Download aria-hidden />{t("export.button")}</Button>;
  const mainActions = (
    <span className="flex items-center gap-1.5">
      {!planned && written < local.sections.length && <Button size="sm" variant="secondary" disabled={locked} onClick={() => void startWrite()}>{t("outline.write")}</Button>}
      {exportButton}
    </span>
  );
  const target_words = local.settings.targetWords ?? null;
  const total_words = wordCount(local);
  const banners = (
    <>
      {busy && (
        <div role="status" aria-live="polite" className="flex items-center gap-3 border-b border-brass-rule bg-brass-wash px-5 py-2 text-sm">
          <span className="size-3.5 shrink-0 animate-[sd-spin_0.9s_linear_infinite] rounded-full border-2 border-brass-rule border-t-brass" aria-hidden />
          <span className="min-w-0 flex-1 truncate">{busy.label}</span>
          <div className="w-48"><ProgressBar value={busy.progress} label={busy.label} /></div>
          <Button size="sm" variant="secondary" onClick={() => void stop()}>{t("outline.stop")}</Button>
        </div>
      )}
      {failed && <div role="alert" className="border-b border-danger/30 bg-danger-wash px-5 py-2 text-sm text-danger">{failed}</div>}
      {session.trouble && <Notice tone="danger" action={<><Button size="sm" variant="secondary" onClick={session.trouble.again}>{t("slide.tryAgain")}</Button><ToolButton icon={X} label={t("export.close")} onClick={session.clearTrouble} /></>}>{session.trouble.text}</Notice>}
    </>
  );
  const saveStatus = (
    <>
      <span role="status" aria-live="polite" className={`inline-flex shrink-0 items-center gap-1.5 text-[13px] ${save === "error" || save === "conflict" ? "text-danger" : "text-muted"}`}>
        {save === "saved" && <Check className="size-3.5 text-ok" aria-hidden />}
        {save === "saving" ? t("editor.saving") : save === "saved" ? t("editor.saved") : save === "error" ? `${t("editor.saveError")} ${saveMsg}` : t("editor.conflict")}
      </span>
      {save === "conflict" && <Button size="sm" onClick={() => void reload()}>{t("editor.reload")}</Button>}
    </>
  );
  const dialogs = (
    <>
      {dataOpen && <DataDialog error={dataError} onClose={() => { setDataOpen(false); setDataError(null); }} onInsert={(k, text, ct) => void insertData(k, text, ct)} />}
      {compare && <CompareDialog docId={docId} current={server?.version ?? local.version} initialFrom={compare.from} initialTo={compare.to} onClose={() => setCompare(null)} />}
      {exportOpen && <ExportDialog doc={server ?? local} onClose={() => setExportOpen(false)} />}
    </>
  );

  return (
    <div className="flex h-full flex-col">
      <header className="space-y-2 border-b border-border bg-bg px-5 pb-2.5 pt-3">
        <div className="flex items-center gap-3">
          <Link to="/create" className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2 text-sm text-muted hover:bg-surface-2 hover:text-text"><ArrowLeft className="size-4 rtl:scale-x-[-1]" aria-hidden />{t("editor.back")}</Link>
          <input aria-label={t("editor.title")} disabled={locked} value={local.title} onChange={(e) => edit({ ...local, title: e.target.value })} dir="auto" className="title-serif min-w-0 flex-1 rounded-md border-transparent bg-transparent px-2 py-1 text-[1.3rem] outline-none hover:bg-surface-2 focus:bg-surface" />
          {saveStatus}
          <span className="inline-flex shrink-0 items-center gap-2 text-[13px] tabular-nums text-muted">
            {t("editor.words", { count: total_words })}
            {target_words ? <span aria-hidden className="h-1 w-14 overflow-hidden rounded-full bg-surface-2"><span className="block h-full rounded-full bg-brass" style={{ width: `${Math.min(100, Math.round((total_words / target_words) * 100))}%` }} /></span> : null}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Button size="icon" variant="ghost" className="size-8" aria-label={t("editor.undo")} disabled={locked} onClick={() => void historyCall("undo")}><Undo2 /></Button>
          <Button size="icon" variant="ghost" className="size-8" aria-label={t("editor.redo")} disabled={locked} onClick={() => void historyCall("redo")}><Redo2 /></Button>
          <span className="mx-1 h-5 w-px bg-border" aria-hidden />
          <Button size="sm" variant="secondary" disabled={locked || planned} onClick={() => setDataOpen(true)}><BarChart3 aria-hidden />{t("editor.insertData")}</Button>
          <Button size="sm" variant="secondary" disabled={locked || planned} onClick={openRefine}><Sparkles aria-hidden />{t("refine.button")}</Button>
          <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => setCompare({})}><GitCompare aria-hidden />{t("compare.button")}</Button>
          <Button size="sm" variant="ghost" onClick={() => { useUi.getState().openRightPanel(); setPanel(panel === "history" ? "properties" : "history"); }}>{panel === "history" ? t("editor.properties") : t("history.title")}</Button>
          <span className="ms-auto">{mainActions}</span>
        </div>
      </header>

      {banners}
      {busy && <p className="px-5 pt-2 text-xs text-muted">{t("editor.readOnlyWhileWriting")}</p>}

      <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto">
        {planned ? (
          <div className="mx-auto max-w-3xl space-y-5 px-6 py-8">
            <div><h2 className="title-serif text-[1.5rem]">{t("outline.title")}</h2><p className="mt-1 text-[15px] text-muted">{t("outline.hint")}</p></div>
            <OutlineEditor sections={local.sections} editable={!locked} onChange={(sections) => edit({ ...local, sections })} />
            <Button size="lg" disabled={locked || local.sections.length === 0 || local.sections.some((s) => !s.title.trim())} onClick={() => void startWrite()}>{busy ? t("outline.writing") : t("outline.write")}</Button>
          </div>
        ) : (
          <div className="mx-auto flex max-w-[1060px] items-start gap-8 px-6 py-8">
            <nav aria-label={t("outline.title")} className="sticky top-8 hidden w-48 shrink-0 lg:block">
              <h2 className="mb-2 px-2 text-xs font-medium text-muted">{t("outline.title")}</h2>
              <ol className="space-y-0.5">
                {local.sections.map((s, i) => (
                  <li key={s.id}>
                    <button type="button" onClick={() => scroller.current?.querySelector(`[data-section-title="${s.id}"]`)?.scrollIntoView({ behavior: "smooth", block: "start" })}
                      className="flex w-full items-baseline gap-2 rounded-md px-2 py-1.5 text-start text-sm text-text-2 hover:bg-surface-2 hover:text-text">
                      <span className="w-4 shrink-0 text-xs tabular-nums text-muted" aria-hidden>{i + 1}</span>
                      <span className="min-w-0 flex-1 truncate" dir="auto">{s.title || t("refine.untitled")}</span>
                    </button>
                  </li>
                ))}
              </ol>
            </nav>
            <div className="min-w-0 max-w-[820px] flex-1 rounded-md border border-border bg-surface px-14 pb-16 pt-10 shadow-raised">
              <DocumentEditor doc={local} editable={!locked} resetKey={resetKey} onChange={edit} onReady={setEditor} />
            </div>
            <SelectionToolbar editor={editor} disabled={locked} onAsk={openRefine} onQuick={(a) => { if (selTarget) { openRefine(); void refine.run({ sectionId: selTarget.sectionId, blockIds: selTarget.blockIds, snippet: selTarget.snippet }, { action: a }); } }} />
          </div>
        )}
      </div>

      {dialogs}
      <RightPanel>
        <div className="flex gap-5 border-b border-border px-[18px]" role="tablist">
          {(["history", "properties", "refine"] as const).map((p) => (
            <button key={p} type="button" role="tab" aria-selected={panel === p} onClick={() => setPanel(p)} className={`relative py-3 text-[15px] ${panel === p ? "font-medium text-text after:absolute after:inset-x-0 after:-bottom-px after:h-0.5 after:bg-brass" : "text-muted hover:text-text"}`}>{p === "history" ? t("history.title") : p === "properties" ? t("editor.properties") : t("refine.tab")}</button>
          ))}
        </div>
        {panel === "history" ? <VersionsPanel docId={docId} current={server?.version ?? local.version} disabled={locked} onRestore={(v) => void restore(v)} onCompare={(v) => setCompare({ from: v })} onCompareBranch={(b) => setCompare({ to: b })} onMerged={() => void reload()} />
          : panel === "properties" ? <PropertiesPanel doc={local} disabled={locked} onChange={(p) => void applySettings(p)} />
          : <><RefinePanel target={target} sectionTarget={wholeSection} rf={refine} disabled={locked && !refine.running} /><div className="border-t border-border p-[18px]"><ProofreadPanel pf={proof} disabled={locked && !proof.running} /></div></>}
      </RightPanel>
    </div>
  );
}
