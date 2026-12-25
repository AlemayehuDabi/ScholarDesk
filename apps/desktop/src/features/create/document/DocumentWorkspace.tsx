import type { Editor, JSONContent } from "@tiptap/core";
import { useQuery } from "@tanstack/react-query";
import { Check, Download, FileSpreadsheet, GitCompare, History, Redo2, RotateCcw, SlidersHorizontal, Sparkles, Undo2, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { SidePanel } from "@/components/page";
import { Notice, Segmented, ToolButton, ToolSeparator } from "@/components/tools";
import { Button } from "@/components/ui";
import { PaperContext, type PaperTools } from "@/editor/context";
import { contentToSections } from "@/editor/convert";
import { DocumentEditor } from "@/editor/DocumentEditor";
import type { Marks } from "@/editor/marks";
import { addSection, focusAt, reveal, setBlock } from "@/editor/moves";
import { CompareDialog } from "@/features/refine/CompareDialog";
import { ChooseModel, useModel } from "@/features/models/ChooseModel";
import { RefinePanel } from "@/features/refine/RefinePanel";
import { SelectionToolbar } from "@/features/refine/SelectionToolbar";
import { sectionTarget, targetFromSelection, type RefineTarget } from "@/features/refine/target";
import { api, unwrap } from "@/lib/api";
import { dropAssetUrls } from "@/lib/assets";
import { cn } from "@/lib/cn";
import { wordCount, type Block, type Document } from "@/lib/document";
import { useWidth } from "@/lib/width";
import { useUi } from "@/stores/ui";
import { DataDialog } from "../DataDialog";
import { ExportDialog } from "../ExportDialog";
import { fetchDocument } from "../hooks";
import { OutlineEditor, OutlinePlanning } from "../OutlineEditor";
import { PropertiesPanel } from "../PropertiesPanel";
import { ChartPanel } from "../slides/ChartPanel";
import { moment } from "../slides/history";
import { unwritten, withChanges } from "../slides/slide";
import { Bar, WritingTools } from "../slides/SlideTools";
import { TopBar } from "../slides/TopBar";
import { TitleField } from "../Studio";
import type { ThemeInfo } from "../ThemeThumb";
import type { DocumentSession } from "../useDocumentSession";
import { VersionsPanel } from "../VersionsPanel";
import { OutlineList, useHere } from "./OutlineList";
import { Paper } from "./Paper";
import { useDocumentPanel, type DocumentPanel } from "./panel";
import { citeLabels, sectionNumbers, useLook, usePrinted } from "./printed";
import { StatusLine } from "./StatusLine";
import { useSuggestion } from "./useSuggestion";
import { useUndo } from "./useUndo";

/** An open window or menu has the keys. Windows leave the page when they close; some menus stay in it, unseen. */
const covered = () => !!document.querySelector("[role=dialog], [role=menu][data-state=open]") || [...document.querySelectorAll("[role=menu]")].some((m) => m.getClientRects().length > 0);
/** The same object for as long as what is in it stays the same. */
function useSame<T>(value: T): T {
  const key = JSON.stringify(value), last = useRef({ key, value });
  if (last.current.key !== key) last.current = { key, value };
  return last.current.value;
}

/** Reports, essays, letters and notes: the outline on one side, the page in the middle, one side panel at a time. The
 *  sibling of the slide editor (slides/SlideEditor). */
export function DocumentWorkspace({ session, doc, sources, onSources, request, onRequestUsed }: {
  session: DocumentSession; doc: Document; sources: string[]; onSources: (ids: string[]) => void;
  /** What the document should be about, brought from the setup screen. */
  request: string | null; onRequestUsed: () => void;
}) {
  const { t, i18n } = useTranslation("create");
  const { server, localRef, resetKey, save, saveMsg, busy, failed, locked, refine, proof } = session;
  const { panel: stored, setPanel } = useDocumentPanel(), model = useModel();
  const width = useWidth(), tight = width < 1100, roomy = width >= 1600; // a wide bar has room for every name
  useUi((s) => s.theme); // the paper follows the app from light to dark
  const themes = useQuery({ queryKey: ["themes"], queryFn: async () => unwrap(await (await api()).GET("/api/v1/themes")) as unknown as ThemeInfo[] });
  useEffect(() => () => dropAssetUrls(doc.id), [doc.id]);
  const [editor, setEditor] = useState<Editor | null>(null);
  const desk = useRef<HTMLDivElement>(null);

  // -- what the page shows: the document, an older version of it, or a suggestion in its place -------------------------
  const [past, setPast] = useState<{ version: number; at: string } | null>(null);
  const older = useQuery({ queryKey: ["document-version", doc.id, `v:${past?.version}`], enabled: !!past, queryFn: () => fetchDocument(doc.id, { version: past!.version }) });
  // once an older version is asked for, nothing is typed into the text that it is about to replace
  const looking = past && !older.isError ? past : null;
  const old = looking ? older.data ?? null : null, waiting = !!looking && !old;
  const change = useSuggestion(session);
  const { proposal, kept, side } = change;
  const suggested = useMemo(() => (!old && proposal?.changes.length && side === "after" ? withChanges(doc.sections, { ...proposal, changes: kept }) : null), [old, proposal, side, kept, doc.sections]);
  const shown = old ?? (suggested ? { ...doc, sections: suggested } : doc);
  const undo = useUndo(session, editor);
  const editable = !locked && !looking && !suggested && !undo.walking;
  useEffect(() => { setPast(null); }, [resetKey]);

  // -- the outline a new document starts with ------------------------------------------------------------------------------
  const none = doc.sections.every((s) => s.status === "outline"), planned = none && doc.sections.some((s) => s.intent), rest = doc.sections.filter(unwritten);
  const [review, setReview] = useState<boolean | null>(null); // null: the plan shows itself when there is one
  const [planning, setPlanning] = useState<{ request: string; since: number } | null>(() => (request ? { request, since: Date.now() } : null));
  const [stopped, setStopped] = useState<string | null>(null); // a request whose plan was not finished
  const plan = async (text: string) => {
    setStopped(null); setPlanning({ request: text, since: Date.now() });
    const done = await session.startOutline(text, sources);
    setPlanning(null); setReview(null);
    if (done.status !== "done") setStopped(text);
  };
  const started = useRef(false);
  useEffect(() => { // a document from the setup screen is planned right away, once
    if (!request || started.current) return;
    started.current = true;
    onRequestUsed();
    void plan(request);
  });
  const reviewing = !busy && !looking && !planning && none && (review ?? planned);
  const write = () => session.startWrite(none ? undefined : rest.map((s) => s.id));
  const filled = useRef(resetKey);
  if (!undo.walking) filled.current = resetKey;
  // Typing changes `shown` too, but the page has that already: it is filled again only for these. The last one: while the
  // outline has the window, the sections change without the page, which must come back with them.
  const content = useMemo(() => ({ doc: shown }), [filled.current, old, suggested && kept, reviewing || !!planning]); // eslint-disable-line react-hooks/exhaustive-deps

  // -- where the reader and the caret are ------------------------------------------------------------------------------------
  const ids = shown.sections.map((s) => s.id).join();
  const { here, go } = useHere(desk, `${reviewing} ${!!planning} ${ids}`);
  const at = shown.sections.findIndex((s) => s.id === here);
  const [target, setTarget] = useState<RefineTarget | null>(null), [scope, setScope] = useState<"selection" | "section">("selection");
  useEffect(() => {
    if (!editor) return;
    const update = ({ transaction }: { transaction: { getMeta: (key: string) => unknown } }) => {
      const { from, to } = editor.state.selection, next = targetFromSelection(editor.state.doc, from, to, localRef.current?.sections ?? []);
      setTarget((before) => (transaction.getMeta("shown") && !before ? null : next)); // where the page puts the caret by itself is not a choice
    };
    editor.on("selectionUpdate", update).on("update", update);
    return () => { editor.off("selectionUpdate", update).off("update", update); };
  }, [editor, localRef]);
  const whole = doc.sections.find((s) => s.id === target?.sectionId), section = target && whole ? sectionTarget(whole) : null;
  const wider = !!section && section.blockIds.length > (target?.blockIds.length ?? 0);
  const on = (scope === "section" && wider ? section : target) ?? null;

  // -- panels -------------------------------------------------------------------------------------------------------------------
  const [chartId, setChartId] = useState<string | null>(null);
  const chart = editable && chartId ? doc.sections.flatMap((s) => s.blocks).find((b): b is Extract<Block, { type: "chart" }> => b.id === chartId && b.type === "chart") ?? null : null;
  const panel: DocumentPanel | "chart" | null = chart ? "chart" : none && stored === "refine" ? null : stored;
  const names = { refine: t("refine.button"), settings: t("editor.properties"), history: t("history.title"), chart: t("slide.chartData") };
  const row = useRef<HTMLDivElement>(null);
  const toggle = (p: DocumentPanel, keys: boolean) => {
    setChartId(null); setPanel(panel === p ? null : p);
    // the panel comes after the whole page in the tab order: opened from the keyboard, it takes the keyboard
    if (keys && panel !== p) requestAnimationFrame(() => { const aside = row.current?.querySelector("aside"); if (aside) { aside.tabIndex = -1; aside.focus(); } });
  };
  const close = () => {
    if (panel === "chart") { setChartId(null); return; }
    setPanel(null);
    document.getElementById(`open-${panel}`)?.focus(); // the keyboard goes back to where the panel was opened
  };
  const listShown = !(tight && panel) && !reviewing && !planning;

  // -- the paper -----------------------------------------------------------------------------------------------------------------
  const look = useLook(shown.themeId, shown.language), printed = usePrinted(old ?? server);
  const cites = useSame(citeLabels(shown, printed));
  const numbers = useMemo(() => (look?.numbered ? sectionNumbers(shown.sections) : shown.sections.map((_, i) => String(i + 1))), [look?.numbered, shown.sections]);
  const issues = proof.running || looking || suggested ? undefined : proof.result?.suggestions;
  const marks = useSame<Marks>({
    numbers: look?.numbered ? numbers : null, hints: { title: t("outline.sectionTitle"), text: t("editor.placeholder") },
    intents: Object.fromEntries(shown.sections.filter((s) => s.status === "outline" && s.intent).map((s) => [s.id, s.intent])),
    target: panel === "refine" && editable && on ? { blocks: on.blockIds, words: !!on.snippet } : null,
    issues: (issues ?? []).map((x) => ({ id: x.id, block: x.blockId, index: x.index, text: x.original })),
    writing: busy?.sectionId ?? null, changed: suggested ? kept.flatMap((c) => c.after.map((b) => b.id)) : [],
  });
  // the chart whose numbers are open stays in view although the page gets narrower
  useEffect(() => { if (chartId && editor) requestAnimationFrame(() => { if (!editor.isDestroyed) reveal(editor, chartId); }); }, [chartId]); // eslint-disable-line react-hooks/exhaustive-deps
  const theme = themes.data?.find((x) => x.id === shown.themeId), colours = theme?.colors.chart, dark = look?.light === false || document.documentElement.dataset.theme === "dark";
  const [problem, setProblem] = useState<string | null>(null);
  const tools = useMemo<PaperTools>(() => ({ editable, dark, colours: colours ?? [], tableWord: printed?.table ?? "", chart: chartId, onChart: setChartId, onProblem: setProblem }), [editable, dark, colours, printed?.table, chartId]);
  const typed = useRef<(c: JSONContent) => void>(() => undefined);
  typed.current = (c) => { const d = localRef.current; if (d) session.edit({ ...d, sections: contentToSections(c, d) }); };
  const onChange = useCallback((c: JSONContent) => typed.current(c), []);
  const blank = doc.sections.length === 0 && !request;
  const onEditor = useCallback((e: Editor) => { setEditor(e); if (blank) focusAt(e, "end"); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // the page follows the writing until the reader goes somewhere else
  const follow = useRef(true);
  useEffect(() => { if (!busy) follow.current = true; }, [busy]);
  const writingId = busy?.sectionId;
  useEffect(() => { if (writingId && follow.current) go(writingId); }, [writingId, go]);

  // -- the AI, windows, keys --------------------------------------------------------------------------------------------------------
  const askBox = useRef<HTMLTextAreaElement>(null);
  const rewrite = (action: string | null) => {
    setChartId(null); setPanel("refine"); setScope("selection");
    if (action && target) change.ask(target, { action }); else requestAnimationFrame(() => askBox.current?.focus());
  };
  const running = busy ? busy.step ?? t(planning ? "outline.planning" : "outline.writing") : refine.running ? t("refine.working") : proof.running ? t("proofread.running") : null;
  const stop = () => { if (busy) void session.stop(); else if (refine.running) void refine.cancel(); else void proof.cancel(); };
  const [since, setSince] = useState(0);
  const busyNow = running !== null;
  useEffect(() => { if (busyNow) setSince(Date.now()); }, [busyNow]);
  const [compare, setCompare] = useState<{ from?: number; to?: string } | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [data, setData] = useState<{ section: string | null; problem: string | null } | null>(null);
  const inserting = useRef(false); // a second click while the first is on its way would insert it twice
  const insertData = async (kind: "table" | "chart", text: string, chartType: "bar" | "line" | "pie" | "scatter") => {
    if (inserting.current) return;
    inserting.current = true;
    const to = data?.section ?? null, wrong = await session.insertData(to, kind, text, chartType).finally(() => { inserting.current = false; });
    if (wrong !== null) { setData({ section: to, problem: wrong }); return; }
    setData(null);
    const d = localRef.current, block = (d?.sections.find((s) => s.id === to) ?? d?.sections.at(-1))?.blocks.at(-1);
    if (block) requestAnimationFrame(() => { if (editor) reveal(editor, block.id); });
  };
  const history = (kind: "undo" | "redo") => { setPast(null); void undo.run(kind); };
  const keys = useRef<(e: KeyboardEvent) => void>(() => undefined);
  keys.current = (e) => {
    if (e.defaultPrevented || covered()) return;
    const el = e.target as HTMLElement | null, inField = !!el?.closest("input, textarea") && !el.closest(".tiptap");
    const key = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey;
    if (mod && key === "s") { e.preventDefault(); void session.flush(); }
    else if (mod && !inField && !locked && (key === "z" || key === "y")) { e.preventDefault(); history(key === "y" || e.shiftKey ? "redo" : "undo"); }
    else if (e.key === "Escape" && past) setPast(null);
    else if (e.key === "Escape" && panel && !inField && (el?.closest("aside") || el?.id === `open-${panel}`)) close();
  };
  useEffect(() => { const f = (e: KeyboardEvent) => keys.current(e); window.addEventListener("keydown", f); return () => window.removeEventListener("keydown", f); }, []);

  /** What floats above the page: a job at work, an older version, or a suggestion to decide on. */
  const bar = running ? <WritingTools key={busy ? "job" : "ask"} label={running} progress={busy && !planning ? busy.progress : null} since={planning?.since ?? (since || undefined)} onStop={stop} />
    : looking ? (
      <Bar label={t("history.looking")}>
        {waiting && <span className="sd-late flex shrink-0 items-center ps-2.5"><i aria-hidden className="size-3.5 animate-[sd-spin_0.9s_linear_infinite] rounded-full border-2 border-brass-rule border-t-brass" /><span role="status" className="sr-only">{t("history.opening")}</span></span>}
        <span className="whitespace-nowrap px-2.5 text-[0.8125rem]">{t("history.asOf", { when: moment(looking.at, i18n.language) })}</span><ToolSeparator />
        <ToolButton icon={GitCompare} label={t("compare.button")} showLabel="wide" onClick={() => setCompare({ from: looking.version })} />
        <ToolButton icon={RotateCcw} label={t("history.restore")} showLabel disabled={locked} onClick={() => void session.restore(looking.version)} /><ToolSeparator />
        <ToolButton icon={X} label={t("history.backToNow")} keys="Escape" onClick={() => setPast(null)} />
      </Bar>
    ) : proposal?.changes.length ? (
      <Bar label={t("suggest.title")}>
        <span className="whitespace-nowrap ps-2.5 pe-2 text-[0.8125rem]">{t("suggest.title")}</span>
        <Segmented label={t("suggest.view")} value={side} onChange={change.setSide} className="h-7 min-h-0 self-center" options={[{ value: "before", label: t("suggest.before") }, { value: "after", label: t("suggest.after") }]} />
        {panel !== "refine" && <><ToolSeparator /><ToolButton icon={Check} label={t("assistant.accept")} showLabel onClick={() => void change.accept()} /><ToolButton icon={X} label={t("refine.discard")} showLabel onClick={change.discard} /></>}
      </Bar>
    ) : null;
  // without a model, trying again would only fail again
  const again = model.none && !model.loading ? <ChooseModel model={model} /> : <Button size="sm" variant="secondary" disabled={locked} onClick={() => void (stopped ? plan(stopped) : write())}>{t("slide.tryAgain")}</Button>;
  const dismiss = (f: () => void) => <ToolButton icon={X} label={t("export.close")} onClick={f} />;

  return (
    <div className="flex h-full flex-col bg-surface">
      <TopBar>
        <TitleField fit value={doc.title} disabled={locked} placeholder={t("studio.untitledDoc")} onChange={(title) => session.edit({ ...(localRef.current ?? doc), title })} />
        <span role="status" aria-live="polite" className={cn("inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap ps-1 text-[0.78125rem]", save === "error" || save === "conflict" ? "font-medium text-danger" : "text-muted")}>
          {save === "saved" && <Check className="size-3.5 text-ok" aria-hidden />}
          {/* where the bar is narrow the tick is enough, and the title gets the room */}
          <span className={cn(save === "saved" && tight && "sr-only")}>{t(save === "saving" ? "editor.saving" : save === "saved" ? "slide.saved" : "slide.notSaved")}</span>
        </span>
        <span className="flex-1" />
        <ToolButton icon={Undo2} label={t("editor.undo")} keys="mod+z" disabled={locked} onClick={() => history("undo")} />
        <ToolButton icon={Redo2} label={t("editor.redo")} keys="mod+shift+z" disabled={locked} onClick={() => history("redo")} />
        <ToolSeparator />
        {([["refine", Sparkles], ["settings", SlidersHorizontal], ["history", History]] as const).map(([p, icon]) => (
          <ToolButton key={p} id={`open-${p}`} icon={icon} label={names[p]} showLabel={!tight} pressed={panel === p} aria-expanded={panel === p} disabled={p === "refine" && none} onClick={(e) => toggle(p, e.detail === 0)} />
        ))}
        <ToolSeparator />
        <ToolButton icon={FileSpreadsheet} label={t("editor.insertData")} showLabel={roomy} disabled={!editable || none} onClick={() => setData({ section: target?.sectionId ?? here, problem: null })} />
        <ToolButton icon={GitCompare} label={t("compare.title")} showLabel={roomy} disabled={busy !== null} onClick={() => setCompare({})} />
        <Button size="sm" className="ms-1.5 h-tool" disabled={locked || none} onClick={() => void session.flush().then((ok) => ok && setExportOpen(true))}><Download aria-hidden />{t("export.button")}</Button>
      </TopBar>
      {save === "error" && <Notice tone="danger" action={<Button size="sm" variant="secondary" onClick={() => void session.flush()}>{t("slide.tryAgain")}</Button>}>{t("slide.saveFailed")} {saveMsg}</Notice>}
      {save === "conflict" && <Notice tone="danger" action={<Button size="sm" onClick={() => void session.reload()}>{t("editor.reload")}</Button>}>{t("editor.conflict")}</Notice>}
      {session.trouble && <Notice tone="danger" action={<><Button size="sm" variant="secondary" onClick={session.trouble.again}>{t("slide.tryAgain")}</Button>{dismiss(session.clearTrouble)}</>}>{session.trouble.text}</Notice>}
      {past && older.isError && <Notice tone="danger" action={<><Button size="sm" variant="secondary" onClick={() => void older.refetch()}>{t("slide.tryAgain")}</Button>{dismiss(() => setPast(null))}</>}>{t("trouble.open")}</Notice>}
      {failed && !busy && <Notice tone="danger" action={<>{(stopped || rest.length > 0) && again}{dismiss(() => { session.clearFailed(); setStopped(null); })}</>}>{failed}</Notice>}
      {stopped && !failed && !busy && <Notice action={<>{again}{dismiss(() => setStopped(null))}</>}>{t("outline.stopped")}</Notice>}
      {problem && <Notice tone="danger" action={dismiss(() => setProblem(null))}>{problem}</Notice>}

      <div ref={row} className="flex min-h-0 flex-1">
        {listShown && <OutlineList sections={shown.sections} numbers={numbers} here={here} writing={writingId ?? null} editable={editable} onGo={(id) => { follow.current = false; go(id); }}
          onAdd={() => { if (editor) addSection(editor); }} plan={none ? { label: t(planned ? "studio.reviewOutline" : "outline.plan"), open: () => setReview(true) } : null} />}

        <section aria-label={t("editor.page")} className="@container/stage relative flex min-w-0 flex-1 flex-col bg-desk">
          {planning ? <OutlinePlanning request={planning.request} /> : reviewing ? (
            <OutlineEditor sections={doc.sections} numbers={numbers} locked={locked} sources={sources} onSources={onSources} onWrite={() => void write()} onByHand={() => setReview(false)}
              onType={(id, patch) => session.patchSection(id, patch, "level" in patch ? "step" : "type")} onChange={(sections) => session.step({ ...(localRef.current ?? doc), sections })} />
          ) : (
            <>
              <div ref={desk} aria-busy={waiting || undefined} className={cn("sd-doc-desk min-h-0 flex-1 overflow-y-auto transition-opacity", waiting && "opacity-50 delay-300")} onWheel={() => { follow.current = false; }} onTouchMove={() => { follow.current = false; }}>
                <PaperContext.Provider value={tools}>
                  <Paper doc={shown} look={look} printed={printed} editable={editable} onTitle={(title) => session.edit({ ...(localRef.current ?? doc), title })}
                    onText={() => { if (editor) focusAt(editor, "start"); }} onBlank={(p) => { if (editor && editable) focusAt(editor, p); }}>
                    <DocumentEditor content={content} editable={editable} cites={cites} marks={marks} onChange={onChange} onEditor={onEditor} />
                  </Paper>
                </PaperContext.Provider>
              </div>
              <SelectionToolbar editor={editor} desk={desk} disabled={!editable} onRewrite={rewrite} />
              <StatusLine words={wordCount(shown)} target={shown.settings.targetWords ?? null}>
                {busy ? t("editor.readOnlyWhileWriting") : suggested ? t("suggest.decide") : !looking && rest.length > 0 && !locked ? <>
                  <span className="truncate">{t("outline.unwritten", { count: rest.length })}</span>
                  {/* while nothing is written the outline list offers the plan; here only when the list has made room */}
                  {(!none || !listShown) && <ToolButton icon={Sparkles} label={t(none ? "studio.reviewOutline" : "studio.writeRest")} showLabel className="h-7" onClick={() => { if (none) setReview(true); else void write(); }} />}
                </> : at >= 0 && t("editor.sectionOf", { n: at + 1, total: shown.sections.length })}
              </StatusLine>
            </>
          )}
          {bar && <div className="pointer-events-none absolute inset-x-0 top-2.5 z-20 flex justify-center px-3"><div className="sd-rise pointer-events-auto min-w-0 rounded-lg shadow-float">{bar}</div></div>}
        </section>

        {panel && <SidePanel title={names[panel]} onClose={close} className="sd-doc-panel">
          {panel === "chart" && chart ? <ChartPanel key={chart.id} block={chart} disabled={!editable} onChange={(b) => { if (editor) setBlock(editor, b); }} />
            : panel === "refine" ? <RefinePanel box={askBox} doc={doc} target={looking ? null : on} wider={wider} scope={scope} onScope={setScope} change={change} rf={refine} pf={proof} locked={locked || !!looking} onShow={(x) => { setPast(null); if (editor) reveal(editor, x.blockId, x); }} />
            : panel === "settings" ? <PropertiesPanel key={doc.id} doc={doc} disabled={locked || !!looking} onChange={session.applySettings} />
            : <VersionsPanel docId={doc.id} current={server?.version ?? doc.version} stamp={server?.updatedAt ?? ""} viewing={looking?.version ?? null} disabled={locked} numbers={numbers}
              onView={(v) => { if (v && v.version === past?.version && older.isError) void older.refetch(); setPast(v && { version: v.version, at: v.created_at }); }} onRestore={(v) => void session.restore(v)} onCompareBranch={(b) => setCompare({ to: b })} onMerged={() => void session.reload()} />}
        </SidePanel>}
      </div>

      {data && <DataDialog error={data.problem} onClose={() => setData(null)} onInsert={(k, text, type) => void insertData(k, text, type)} />}
      {compare && <CompareDialog docId={doc.id} current={server?.version ?? doc.version} numbers={numbers} themes={themes.data ?? []} initialFrom={compare.from} initialTo={compare.to} onClose={() => setCompare(null)} />}
      {exportOpen && <ExportDialog doc={server ?? doc} onClose={() => setExportOpen(false)} />}
    </div>
  );
}
