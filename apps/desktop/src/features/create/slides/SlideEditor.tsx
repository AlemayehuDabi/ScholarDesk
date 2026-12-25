import type { Editor } from "@tiptap/core";
import { useQuery } from "@tanstack/react-query";
import { Check, ChevronDown, ChevronUp, Download, GitCompare, History, ListChecks, MessageSquareText, Palette, PenLine, Plus, Redo2, RotateCcw, Undo2, X } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Notice, PanelHead, Segmented, ToolButton, ToolSeparator } from "@/components/tools";
import { Button } from "@/components/ui";
import { sectionTarget } from "@/features/refine/target";
import { api, unwrap } from "@/lib/api";
import { dropAssetUrls, uploadAsset } from "@/lib/assets";
import { cn } from "@/lib/cn";
import { useWidth } from "@/lib/width";
import { newId, wordCount, type Block, type Document, type Section, type SlideLayout } from "@/lib/document";
import { useUi, type SlidePanel } from "@/stores/ui";
import { AssistantChat, type Ask, type AssistantHandle, type JobOutcome } from "../AssistantChat";
import { DataDialog } from "../DataDialog";
import { ExportDialog } from "../ExportDialog";
import { fetchDocument } from "../hooks";
import { requestedSlides } from "../slideCount";
import { ThemeGallery, TitleField } from "../Studio";
import type { ThemeInfo } from "../ThemeThumb";
import type { DocumentSession } from "../useDocumentSession";
import { Canvas, type CanvasHandle, type Editing } from "./Canvas";
import { ChartPanel } from "./ChartPanel";
import { CompareSlides } from "./CompareSlides";
import { useDrawnSlides } from "./drawing";
import { blockOf, changeTable, isRich, tidy, type Field, type TableChange } from "./fields";
import { moment } from "./history";
import { HistoryPanel } from "./HistoryPanel";
import { LayoutPicker } from "./LayoutPicker";
import type { Start } from "./LiveText";
import { Notes } from "./Notes";
import { OutlinePage, OutlinePlanning } from "./OutlinePage";
import type { Mark } from "./parts";
import { copySlide, newChart, newSlide, newTable, typed, unwritten, withChanges } from "./slide";
import { SlideList, type ListView } from "./SlideList";
import type { InsertKind } from "./SlideSlashMenu";
import { Bar, ChartTools, InsertTools, PICTURE_TYPES, PictureTools, TableTools, TextTools, WritingTools } from "./SlideTools";
import { selectedBlocks } from "./text";
import { TopBar } from "./TopBar";

/** An open window or menu has the keys. Windows leave the page when they close; some menus stay in it, unseen. */
const covered = () => !!document.querySelector("[role=dialog], [role=menu][data-state=open]") || [...document.querySelectorAll("[role=menu]")].some((m) => m.getClientRects().length > 0);

/** The slide on its desk: as large as the space allows, never larger. */
const Desk = ({ children, onBlank }: { children: ReactNode; onBlank?: () => void }) => (
  <div className="grid min-h-0 flex-1 place-items-center overflow-hidden [container-type:size]" onMouseDown={(e) => { if (e.target === e.currentTarget) onBlank?.(); }}>
    <div className="sd-sheet w-[min(100cqw-48px,(100cqh-24px)*16/9)] rounded-[3px] shadow-float">{children}</div>
  </div>
);

/** A presentation while it is being opened: its shape, or why it did not open. */
export function OpeningDeck({ failed, onRetry }: { failed: string | null; onRetry: () => void }) {
  const { t } = useTranslation("create");
  return (
    <div className="flex h-full flex-col">
      <TopBar />
      {failed ? (
        <div role="alert" className="grid min-h-0 flex-1 place-items-center bg-desk p-6 pb-20 text-center">
          <div><h1 className="title-serif text-[1.5rem] leading-tight">{t("slide.notOpened")}</h1><Button className="mt-5" onClick={onRetry}>{t("slide.tryAgain")}</Button></div>
        </div>
      ) : <div className="flex min-h-0 flex-1">
        <div aria-hidden className="w-list shrink-0 space-y-3 border-e border-border bg-surface py-4 pe-2.5 ps-7">{[1, 2, 3, 4].map((n) => <i key={n} className="block aspect-video rounded bg-desk" />)}</div>
        <div className="flex min-w-0 flex-1 flex-col bg-desk">
          <p role="status" className="sr-only">{t("slide.opening")}</p>
          <div className="h-[52px] shrink-0" /><Desk><div className="relative aspect-video bg-surface text-text [container-type:inline-size]"><span className="sd-lines" aria-hidden><i style={{ width: "72%" }} /><i style={{ width: "58%" }} /><i style={{ width: "64%" }} /></span></div></Desk><div className="h-status shrink-0" />
        </div>
      </div>}
    </div>
  );
}

/** The slide editor (D-028): the slides on one side, the open slide in the middle, one side panel at a time, and notes
 *  below. What can be done with the thing that is chosen is in the bar right above the slide. */
export function SlideEditor({ session, doc, sources, onSources, request, onRequestUsed }: {
  session: DocumentSession; doc: Document; sources: string[]; onSources: (ids: string[]) => void;
  /** What the deck should be about, brought from the setup screen. */
  request: string | null; onRequestUsed: () => void;
}) {
  const { t, i18n } = useTranslation("create");
  const { server, localRef, resetKey, save, saveMsg, busy, failed, locked, refine, proof } = session;
  const { slidePanel, setSlidePanel } = useUi();
  const width = useWidth();
  const themes = useQuery({ queryKey: ["themes"], queryFn: async () => unwrap(await (await api()).GET("/api/v1/themes")) as unknown as ThemeInfo[] });
  useEffect(() => () => dropAssetUrls(doc.id), [doc.id]);

  // -- what the canvas shows: the deck, an older version of it, or a suggestion on its slide -----------------------
  const [past, setPast] = useState<{ version: number; at: string } | null>(null);
  const older = useQuery({ queryKey: ["document-version", doc.id, `v:${past?.version}`, server?.version], enabled: !!past, queryFn: () => fetchDocument(doc.id, { version: past!.version }) });
  const old = past ? older.data ?? null : null;
  const proposal = refine.running ? null : refine.proposal;
  const suggested = useMemo(() => (proposal?.changes.length ? withChanges(doc.sections, proposal) : null), [proposal, doc.sections]);
  const [side, setSide] = useState<"before" | "after">("after");
  useEffect(() => setSide("after"), [proposal]);
  const sections = old?.sections ?? (suggested && side === "after" ? suggested : doc.sections);
  const shown = useRef(sections);
  shown.current = sections;
  const frozen = locked || !!old;

  // -- which slide is open: by id, so it stays open when others move, and its place if it is gone ------------------
  const [at, setAt] = useState<{ id: string | null; pos: number }>({ id: null, pos: 0 });
  const found = sections.findIndex((s) => s.id === at.id);
  const pos = found >= 0 ? found : Math.max(0, Math.min(at.pos, sections.length - 1));
  const open = sections[pos];
  const openId = useRef<string | undefined>(undefined);
  openId.current = open?.id;
  const [view, setView] = useState<ListView>("slides");
  const [editing, setEditing] = useState<Editing | null>(null);
  const editingRef = useRef(editing);
  editingRef.current = editing;
  const [editor, setEditor] = useState<Editor | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [dataFor, setDataFor] = useState<string | null>(null); // the chart whose numbers are open
  const canvas = useRef<CanvasHandle>(null);
  const count = useRef(0);

  /** Stop editing text. Empty lines that typing left behind go away. */
  const leave = useCallback(() => {
    if (!editingRef.current) return;
    editingRef.current = null;
    setEditing(null);
    const s = localRef.current?.sections.find((x) => x.id === openId.current), next = s && tidy(s);
    if (s && next && next !== s) session.patchSection(s.id, { blocks: next.blocks });
  }, [localRef, session.patchSection]); // eslint-disable-line react-hooks/exhaustive-deps
  const edit = useCallback((field: Field, start: Start) => { count.current += 1; setChosen(null); setEditing({ id: count.current, field, start }); }, []);
  const follow = useRef(true); // the slide being written is shown until the user picks another
  const select = useCallback((i: number) => {
    const s = shown.current[i];
    if (s?.id !== openId.current) { leave(); setChosen(null); }
    follow.current = false;
    setAt({ id: s?.id ?? null, pos: i });
    setReview(false);
  }, [leave]);
  useEffect(() => { editingRef.current = null; setEditing(null); setPast(null); }, [resetKey]); // the text under the caret was replaced
  useEffect(() => { if (!busy) follow.current = true; }, [busy]);
  const writingId = busy?.sectionId;
  useEffect(() => { if (writingId && follow.current) setAt({ id: writingId, pos: 0 }); }, [writingId]);
  const still = frozen || (!!suggested && openId.current === proposal?.selection.sectionId); // the open slide is only to look at
  useEffect(() => { if (still) { leave(); setChosen(null); } }, [still, leave]);

  // -- the outline a new deck starts with ---------------------------------------------------------------------------
  const work = doc.sections;
  const planned = work.length > 0 && work.every((s) => s.status === "outline") && work.some((s) => s.intent);
  const [review, setReview] = useState(true);
  const [planning, setPlanning] = useState<{ request: string; since: number } | null>(() => (request ? { request, since: Date.now() } : null));
  const rest = work.filter(unwritten);
  const none = work.length === 0 || work.every((s) => s.status === "outline");

  // -- panels ---------------------------------------------------------------------------------------------------------
  const opened = useRef(false);
  useLayoutEffect(() => { // a deck with nothing in it starts with the assistant; one that is planned has its own page
    if (opened.current) return;
    opened.current = true;
    if (!request && work.length === 0) setSlidePanel("assistant");
  }, [request, work.length, setSlidePanel]);
  const picked = open?.blocks.find((b) => b.id === chosen);
  const chart = picked?.type === "chart" && dataFor === picked.id ? picked : null;
  const panel: SlidePanel | "chart" | null = chart ? "chart" : slidePanel;
  const toggle = (p: SlidePanel) => { setDataFor(null); setSlidePanel(panel === p ? null : p); };
  const tight = width < 1100;

  // -- changing slides ------------------------------------------------------------------------------------------------
  const deck = () => localRef.current ?? doc;
  const change = (next: Section, how: "type" | "step" = "type") => {
    const d = deck(), before = d.sections.find((s) => s.id === next.id);
    if (before) session[how === "step" ? "step" : "edit"]({ ...d, sections: d.sections.map((s) => (s.id === next.id ? typed(before, next) : s)) });
  };
  const current = () => deck().sections.find((s) => s.id === openId.current);
  const addSlide = (after: number) => {
    leave();
    const s = newSlide(), d = deck();
    session.step({ ...d, sections: d.sections.toSpliced(after + 1, 0, s) });
    setReview(false); setView("slides"); setAt({ id: s.id, pos: after + 1 });
    edit({ kind: "title" }, "end");
  };
  const duplicate = (indexes: number[]) => {
    leave();
    const d = deck(), copies = indexes.flatMap((i) => (d.sections[i] ? [copySlide(d.sections[i])] : [])), to = Math.max(...indexes) + 1;
    if (!copies.length) return;
    session.step({ ...d, sections: d.sections.toSpliced(to, 0, ...copies) });
    setAt({ id: copies[0]!.id, pos: to });
  };
  const [removed, setRemoved] = useState<{ slides: { at: number; section: Section }[] } | null>(null);
  const remove = (indexes: number[]) => {
    leave(); setChosen(null);
    const d = deck(), gone = new Set(indexes), first = Math.min(...indexes);
    const left = d.sections.filter((_, i) => !gone.has(i));
    setRemoved({ slides: indexes.flatMap((i) => (d.sections[i] ? [{ at: i, section: d.sections[i] }] : [])) });
    session.step({ ...d, sections: left });
    const next = Math.min(first, left.length - 1);
    setAt({ id: left[next]?.id ?? null, pos: Math.max(0, next) });
  };
  const putBack = () => {
    if (!removed) return;
    const d = deck(), all = [...d.sections];
    for (const x of removed.slides) if (!all.some((s) => s.id === x.section.id)) all.splice(Math.min(x.at, all.length), 0, x.section);
    session.step({ ...d, sections: all });
    setAt({ id: removed.slides[0]?.section.id ?? null, pos: removed.slides[0]?.at ?? 0 });
    setRemoved(null);
  };
  useEffect(() => { if (!removed) return; const id = setTimeout(() => setRemoved(null), 8000); return () => clearTimeout(id); }, [removed]);
  useEffect(() => { setRemoved(null); }, [resetKey]); // undo already brought them back

  // -- things on the slide ----------------------------------------------------------------------------------------------
  const setBlock = (b: Block, how: "type" | "step" = "type") => { const s = current(); if (s) change({ ...s, blocks: s.blocks.map((x) => (x.id === b.id ? b : x)) }, how); };
  const put = (b: Block) => { leave(); const s = current(); if (s) change({ ...s, blocks: [...s.blocks, b] }, "step"); };
  const removeBlock = (id: string) => { const s = current(); editingRef.current = null; setEditing(null); setChosen(null); if (s) change({ ...s, blocks: s.blocks.filter((b) => b.id !== id) }, "step"); };
  const [dataOpen, setDataOpen] = useState(false);
  const [dataProblem, setDataProblem] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null), replace = useRef<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const pickPicture = (block: string | null) => { replace.current = block; file.current?.click(); };
  const addPicture = async (f: File | undefined) => {
    if (!f) return;
    const old = replace.current, slide = openId.current;
    setUploading(true); setProblem(null);
    try {
      const a = await uploadAsset(doc.id, f);
      if (slide !== openId.current) setAt({ id: slide ?? null, pos }); // the picture belongs to the slide it was chosen for
      const s = deck().sections.find((x) => x.id === slide), alt = f.name.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ");
      if (!s) return;
      const was = s.blocks.find((b) => b.id === old);
      const b: Block = was?.type === "image" ? { ...was, assetId: a.id, alt: was.alt || alt } : { id: newId(), type: "image", assetId: a.id, alt, caption: null };
      change({ ...s, blocks: was ? s.blocks.map((x) => (x.id === was.id ? b : x)) : [...s.blocks, b] }, "step");
      setChosen(b.id);
    } catch (e) {
      setProblem(t("slide.pictureFailed", { error: e instanceof Error ? e.message : String(e) }));
    } finally { setUploading(false); }
  };
  const insert = (kind: InsertKind) => {
    if (kind === "data") { leave(); setDataOpen(true); return; }
    if (kind === "picture") { leave(); pickPicture(null); return; }
    const b = kind === "table" ? newTable() : newChart(t);
    put(b);
    if (kind === "table") canvas.current?.openWhenDrawn(b.id); else { setChosen(b.id); setDataFor(b.id); }
  };

  // -- the AI -------------------------------------------------------------------------------------------------------------
  const chat = useRef<AssistantHandle>(null);
  const [inChat, setInChat] = useState(false); // the last job was asked for in the conversation, which tells how it ended
  const writeRest = () => session.startWrite(planned ? undefined : rest.map((s) => s.id));
  const fromBar = (ids?: string[]) => { setInChat(false); void (ids ? session.startWrite(ids) : writeRest()); };
  /** "Make 6 slides about…" typed here sets the deck's slide count. A request from the setup screen already has it. */
  const plan = async (text: string): Promise<JobOutcome> => {
    const n = text === request ? null : requestedSlides(text);
    setInChat(true);
    if (n !== null && n !== doc.settings.slideCount && !(await session.applySettings({ slideCount: n }))) return { status: "error", error: t("trouble.settings"), failedParts: 0, doc: null };
    setPlanning({ request: text, since: Date.now() });
    const done = await session.startOutline(text, sources);
    setPlanning(null);
    if (done.status === "done") { setReview(true); setAt({ id: null, pos: 0 }); }
    else setSlidePanel("assistant"); // which says why there is no plan, and has the request to try again
    return done;
  };
  const [ask, setAsk] = useState<Ask | null>(null);
  const rewrite = (action: string | null) => {
    const s = current(), field = editing?.field;
    if (!s || !field) return;
    const ids = field.kind === "blocks" ? (editor ? selectedBlocks(editor) : field.ids).map((id) => field.cuts.find((c) => c.as === id)?.id ?? id) : [blockOf(field, s)?.id ?? ""];
    setDataFor(null); setSlidePanel("assistant");
    count.current += 1;
    setAsk({ n: count.current, action, target: { sectionId: s.id, blockIds: ids.filter((id) => s.blocks.some((b) => b.id === id)), snippet: null, sectionTitle: s.title } });
  };
  const running = busy ? busy.step ?? t(planning ? "outline.planning" : "outline.writing") : refine.running ? t("refine.working") : proof.running ? t("proofread.running") : null;
  const stop = () => { if (busy) void session.stop(); else if (refine.running) void refine.cancel(); else void proof.cancel(); };

  // -- dialogs, keys --------------------------------------------------------------------------------------------------------
  const [exportOpen, setExportOpen] = useState(false);
  const [compare, setCompare] = useState<{ from?: number; to?: string } | null>(null);
  const history = (kind: "undo" | "redo") => { leave(); setPast(null); void session.history(kind); };
  const show = (id: string) => { setPast(null); if (id !== openId.current) { leave(); setChosen(null); setAt({ id, pos: 0 }); } setReview(false); };
  const keys = useRef<(e: KeyboardEvent) => void>(() => undefined);
  keys.current = (e) => {
    if (e.defaultPrevented || covered()) return;
    const el = e.target as HTMLElement | null, inField = !!el?.closest("input, textarea");
    const key = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey;
    if (mod && key === "s") { e.preventDefault(); void session.flush(); return; }
    if (mod && !inField && !locked && (key === "z" || key === "y")) { e.preventDefault(); history(key === "y" || e.shiftKey ? "redo" : "undo"); return; }
    if (mod || e.altKey || inField) return;
    if ((e.key === "PageDown" || e.key === "PageUp") && !reviewing && !planning) { e.preventDefault(); const i = pos + (e.key === "PageDown" ? 1 : -1); if (sections[i]) select(i); }
    else if (e.key === "Escape" && (chosen || past)) { if (chosen) setChosen(null); else setPast(null); }
    else if ((e.key === "Delete" || e.key === "Backspace") && chosen && !frozen && (el === document.body || el === null)) { e.preventDefault(); removeBlock(chosen); }
  };
  useEffect(() => { const on = (e: KeyboardEvent) => keys.current(e); window.addEventListener("keydown", on); return () => window.removeEventListener("keydown", on); }, []);

  const drawn = useDrawnSlides(old ?? doc, sections, pos);
  const drawing = open ? drawn.slide(pos) : undefined;
  const theme = (themes.data ?? []).find((x) => x.id === (old ?? doc).themeId);
  const sheet = { background: theme?.slides.bg ?? "#fff", color: theme?.slides.text ?? "#5d6863" };
  const reviewing = planned && review && !busy && !old;
  const listShown = !(tight && panel) && !reviewing && !planning; // the outline has a page of its own
  const onSuggestion = !!suggested && !old && open?.id === proposal?.selection.sectionId;
  const issues = proof.running || old ? undefined : proof.result?.suggestions;
  const marks = useMemo<Mark[]>(() => (issues ?? []).filter((x) => x.sectionId === open?.id).map((x) => ({ block: x.blockId, index: x.index, text: x.original })), [issues, open?.id]);

  // -- the bar above the slide: it follows what is chosen -------------------------------------------------------------------
  const cell = editing?.field.kind === "cell" ? editing.field : null;
  const table = cell && open?.blocks.find((b) => b.id === cell.id);
  const onTable = (what: TableChange) => {
    if (!cell || table?.type !== "table") return;
    const next = changeTable(table, cell, what);
    setBlock(next.table, "step");
    edit({ ...cell, row: next.row, col: next.col }, "end");
  };
  // a title is plain text: while it is edited the bar keeps offering what can be put under it
  const canRewrite = !!editing && !!open && open.status !== "outline" && !["title", "authors", "number"].includes(editing.field.kind);
  const tools = running ? <WritingTools label={running} progress={busy && !planning ? busy.progress : null} since={planning?.since} onStop={stop} key={busy ? "job" : "ask"} />
    : past && old ? (
      <Bar label={t("history.looking")}>
        <span className="whitespace-nowrap px-2.5 text-[0.8125rem]">{t("history.asOf", { when: moment(past.at, i18n.language) })}</span><ToolSeparator />
        <ToolButton icon={GitCompare} label={t("compare.button")} showLabel="wide" onClick={() => setCompare({ from: past.version })} />
        <ToolButton icon={RotateCcw} label={t("history.restore")} showLabel disabled={locked} onClick={() => void session.restore(past.version)} /><ToolSeparator />
        <ToolButton icon={X} label={t("history.backToNow")} keys="Escape" onClick={() => setPast(null)} />
      </Bar>
    ) : reviewing || !open ? null
    : onSuggestion ? (
      <Bar label={t("suggest.title")}>
        <span className="whitespace-nowrap ps-2.5 pe-2 text-[0.8125rem]">{t("suggest.title")}</span>
        <Segmented label={t("suggest.view")} value={side} onChange={setSide} className="h-7 min-h-0 self-center" options={[{ value: "before", label: t("suggest.before") }, { value: "after", label: t("suggest.after") }]} />
        {panel !== "assistant" && <><ToolSeparator /><ToolButton icon={Check} label={t("assistant.accept")} showLabel onClick={() => chat.current?.accept()} /><ToolButton icon={X} label={t("refine.discard")} showLabel onClick={() => chat.current?.discard()} /></>}
      </Bar>
    )
    : table?.type === "table" ? <TableTools rows={table.rows.length} columns={Math.max(table.header.length, ...table.rows.map((r) => r.length))} header={!!cell && cell.row < 0} onChange={onTable} onDelete={() => removeBlock(table.id)} />
    : editing && editor && !editor.isDestroyed && (editing.field.kind === "blocks" || isRich(editing.field) || canRewrite) ? <TextTools editor={editor} blocks={editing.field.kind === "blocks"} rich={editing.field.kind === "blocks" || isRich(editing.field)} onRewrite={canRewrite ? rewrite : null} />
    : picked?.type === "chart" ? <ChartTools chart={picked.chart} dataOpen={!!chart} onType={(type) => setBlock({ ...picked, chart: { ...picked.chart, type } }, "step")} onData={() => setDataFor(chart ? null : picked.id)} onDelete={() => removeBlock(picked.id)} />
    : picked?.type === "image" ? <PictureTools picture={picked} busy={uploading} onReplace={() => pickPicture(picked.id)} onChange={(p) => setBlock({ ...picked, ...p })} onDelete={() => removeBlock(picked.id)} />
    : (
      <div className="flex max-w-full items-center gap-2">
        {rest.length > 0 && !locked && (
          <Bar label={t("slide.writeTools")}>
            {planned && <ToolButton icon={ListChecks} label={t("studio.reviewOutline")} showLabel="wide" onClick={() => { leave(); setReview(true); }} />}
            {unwritten(open) && open.blocks.length === 0 && <ToolButton icon={PenLine} label={t("slide.writeThis")} showLabel="wide" onClick={() => fromBar([open.id])} />}
            {(rest.length > 1 || !unwritten(open)) && <ToolButton icon={PenLine} label={planned ? t("studio.writeSlides") : t("studio.writeRest")} showLabel onClick={() => fromBar()} />}
          </Bar>
        )}
        {!locked && <InsertTools layout={open.layout ?? "title_bullets"} onLayout={(layout) => session.patchSection(open.id, { layout }, "step")} onText={(k) => canvas.current?.addText(k)} onInsert={insert} onPicture={() => insert("picture")} />}
      </div>
    );

  const start = (icon: typeof Plus, title: string, body: string, go: () => void) => {
    const Icon = icon;
    return (
      <button type="button" onClick={go} className="flex w-full items-center gap-3 rounded-[10px] bg-surface px-4 py-3 text-start shadow-[0_0_0_1px_var(--border)] hover:shadow-[0_0_0_1.5px_var(--brass)]">
        <Icon aria-hidden className="size-5 shrink-0 text-brass-ink" /><span><b className="block text-[0.875rem] font-semibold">{title}</b><span className="block text-[0.8125rem] text-muted">{body}</span></span>
      </button>
    );
  };
  const title: Record<SlidePanel | "chart", string> = { assistant: t("studio.assistant"), design: t("studio.design"), history: t("history.title"), chart: t("slide.chartData") };
  const close = () => { if (panel === "chart") setDataFor(null); else setSlidePanel(null); };

  return (
    <div className="flex h-full flex-col bg-surface">
      <TopBar>
        <TitleField fit value={doc.title} disabled={locked} placeholder={t("studio.untitledDeck")} onChange={(x) => session.edit({ ...deck(), title: x })} />
        <span role="status" aria-live="polite" className={cn("inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap ps-1 text-[0.78125rem]", save === "error" || save === "conflict" ? "font-medium text-danger" : "text-muted")}>
          {save === "saved" && <Check className="size-3.5 text-ok" aria-hidden />}{t(save === "saving" ? "editor.saving" : save === "saved" ? "slide.saved" : "slide.notSaved")}
        </span>
        <span className="flex-1" />
        <ToolButton icon={Undo2} label={t("editor.undo")} keys="mod+z" disabled={locked} onClick={() => history("undo")} />
        <ToolButton icon={Redo2} label={t("editor.redo")} keys="mod+shift+z" disabled={locked} onClick={() => history("redo")} />
        <ToolSeparator />
        {([["assistant", MessageSquareText], ["design", Palette], ["history", History]] as const).map(([p, icon]) => (
          <ToolButton key={p} icon={icon} label={title[p]} showLabel={!tight} pressed={panel === p} aria-expanded={panel === p} onClick={() => toggle(p)} />
        ))}
        <Button size="sm" className="ms-1.5 h-tool" disabled={locked || none} onClick={() => { leave(); void session.flush().then((ok) => ok && setExportOpen(true)); }}><Download aria-hidden />{t("export.button")}</Button>
      </TopBar>
      {save === "error" && <Notice tone="danger" action={<Button size="sm" variant="secondary" onClick={() => void session.flush()}>{t("slide.tryAgain")}</Button>}>{t("slide.saveFailed")} {saveMsg}</Notice>}
      {save === "conflict" && <Notice tone="danger" action={<Button size="sm" onClick={() => void session.reload()}>{t("editor.reload")}</Button>}>{t("editor.conflict")}</Notice>}
      {session.trouble && <Notice tone="danger" action={<><Button size="sm" variant="secondary" onClick={session.trouble.again}>{t("slide.tryAgain")}</Button><ToolButton icon={X} label={t("export.close")} onClick={session.clearTrouble} /></>}>{session.trouble.text}</Notice>}
      {past && older.isError && <Notice tone="danger" action={<><Button size="sm" variant="secondary" onClick={() => void older.refetch()}>{t("slide.tryAgain")}</Button><ToolButton icon={X} label={t("export.close")} onClick={() => setPast(null)} /></>}>{t("trouble.open")}</Notice>}
      {failed && !busy && !(inChat && panel === "assistant") && <Notice tone="danger" action={<>
        {rest.length > 0 && <Button size="sm" variant="secondary" disabled={locked} onClick={() => fromBar()}>{t("slide.tryAgain")}</Button>}
        <ToolButton icon={X} label={t("export.close")} onClick={session.clearFailed} /></>}>{failed}</Notice>}
      {drawn.failed && <Notice tone="danger" action={<Button size="sm" variant="secondary" onClick={drawn.retry}>{t("slide.tryAgain")}</Button>}>{t("slide.notDrawn")}</Notice>}
      {problem && <Notice tone="danger" action={<ToolButton icon={X} label={t("export.close")} onClick={() => setProblem(null)} />}>{problem}</Notice>}

      <div className="flex min-h-0 flex-1">
        {listShown && <SlideList
          docId={doc.id} sections={sections} current={pos} view={view} onView={setView} drawn={drawn} editable={!frozen} narrow={!!panel && width < 1500}
          writing={busy ? busy.sectionId ?? "" : null}
          onSelect={select} onAdd={addSlide} onDuplicate={duplicate} onDelete={remove}
          onReorder={(next, i) => { session.step({ ...deck(), sections: next }); setAt({ id: next[i]?.id ?? null, pos: i }); }}
          onRename={(id, x) => { const s = deck().sections.find((y) => y.id === id); if (s) change({ ...s, title: x }); }}
        />}

        <section aria-label={t("studio.canvas")} className="@container/stage flex min-w-0 flex-1 flex-col bg-desk">
          {reviewing ? (
            <OutlinePage
              doc={doc} drawn={drawn} locked={locked} onOpen={select} onRemove={(i) => remove([i])} onWrite={() => fromBar()}
              onType={(id, p) => session.patchSection(id, p, "layout" in p ? "step" : "type")} onReorder={(next) => session.step({ ...deck(), sections: next })}
              onAdd={(after) => { const s = newSlide(), d = deck(); session.step({ ...d, sections: d.sections.toSpliced(after + 1, 0, s) }); return s.id; }}
            />
          ) : (
            <>
              <div className={cn("flex h-[52px] shrink-0 items-center justify-center px-3", planning && "bg-surface")}>{tools}</div>
              {planning ? <OutlinePlanning request={planning.request} count={work.length || (doc.settings.slideCount ?? 10)} /> : open ? (
                <Desk onBlank={() => { leave(); setChosen(null); }}>
                  <Canvas
                    key={open.id} ref={canvas} doc={old ?? doc} section={open} label={t("editor.slide", { n: pos + 1 })} sheet={sheet} busy={busy?.sectionId === open.id}
                    drawing={drawing && drawn.css ? { html: drawing.html, css: drawn.css, rtl: drawn.rtl } : null} editable={!frozen && !onSuggestion} marks={marks}
                    editing={editing} chosen={chosen} onOpen={edit} onField={(field) => setEditing((e) => (e ? { ...e, field } : e))} onLeave={leave}
                    onChoose={(id) => { leave(); setChosen(id); }} onChange={(s) => change(s)} onAuthors={(authors) => session.edit({ ...deck(), authors })}
                    onDelete={removeBlock} onPicture={() => insert("picture")} onInsert={insert} onEditor={setEditor}
                  />
                </Desk>
              ) : busy ? (
                <Desk><div className="relative aspect-video [container-type:inline-size]" style={sheet}><span className="sd-lines" aria-hidden><i style={{ width: "72%" }} /><i style={{ width: "58%" }} /><i style={{ width: "64%" }} /></span></div></Desk>
              ) : old ? (
                <p className="grid min-h-0 flex-1 place-items-center px-6 pb-10 text-[0.875rem] text-muted">{t("history.noSlides")}</p>
              ) : (
                <div className="grid min-h-0 flex-1 place-items-center overflow-y-auto px-6 pb-10">
                  <div className="w-full max-w-[420px]">
                    <h2 className="title-serif mb-4 text-center text-[1.625rem] leading-tight">{t("slide.emptyTitle")}</h2>
                    <div className="space-y-2.5">
                      {start(MessageSquareText, t("slide.startAsk"), t("slide.startAskBody"), () => { setSlidePanel("assistant"); requestAnimationFrame(() => document.querySelector<HTMLElement>("#slide-panel [contenteditable=true], #slide-panel textarea")?.focus()); })}
                      {start(Plus, t("slide.startAdd"), t("slide.startAddBody"), () => addSlide(-1))}
                      {start(Palette, t("slide.startLook"), t("slide.startLookBody"), () => setSlidePanel("design"))}
                    </div>
                  </div>
                </div>
              )}
              {open && !planning && <Notes key={open.id} value={open.notes ?? ""} editable={!frozen} crowded={!!drawing?.crowded} position={t("editor.slideOf", { n: pos + 1, total: sections.length })} words={t("editor.words", { count: wordCount(doc) })}
                onChange={(notes) => { const s = current(); if (s) change({ ...s, notes: notes || null }); }}>
                {!listShown && <>
                  <ToolButton icon={ChevronUp} label={t("slide.previous")} keys="PageUp" side="top" className="size-7" disabled={pos === 0} onClick={() => select(pos - 1)} />
                  <ToolButton icon={ChevronDown} label={t("slide.next")} keys="PageDown" side="top" className="size-7" disabled={pos === sections.length - 1} onClick={() => select(pos + 1)} />
                </>}
              </Notes>}
            </>
          )}
        </section>

        <aside id="slide-panel" aria-label={panel ? title[panel] : undefined} className={cn("min-h-0 w-panel shrink-0 flex-col border-s border-border bg-surface", panel ? "flex" : "hidden")}>
          {panel && <PanelHead title={title[panel]}>
            {panel === "history" && <ToolButton icon={GitCompare} label={t("compare.button")} showLabel onClick={() => setCompare({})} />}
            <ToolButton icon={X} label={t("slide.closePanel")} onClick={close} />
          </PanelHead>}
          {/* Kept mounted so the conversation survives a visit to another panel. */}
          <div className={panel === "assistant" ? "flex min-h-0 flex-1 flex-col" : "hidden"}>
            <AssistantChat
              ref={chat} doc={doc} target={!old && open ? sectionTarget(work.find((s) => s.id === open.id) ?? open) : null} slideNumber={pos + 1} ask={ask} reviewing={reviewing}
              activity={busy ? running : null} locked={frozen} sources={sources} onSources={onSources} rf={refine} pf={proof} autoRequest={request} onAutoRequestUsed={onRequestUsed}
              onOutline={plan} onWrite={() => { setInChat(true); return writeRest(); }} onStop={() => void session.stop()} onRestore={session.restore} onReviewOutline={() => { leave(); setReview(true); }}
              onSettings={(p) => void session.applySettings(p)} onShow={show}
            />
          </div>
          {panel === "design" && (
            <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-4 pb-4 pt-1">
              {open && <section><h3 className="mb-2.5 font-sans text-[0.8125rem] font-semibold">{t("slide.layoutOf", { n: pos + 1 })}</h3>
                <LayoutPicker value={(open.layout ?? "title_bullets") as SlideLayout} disabled={frozen} onPick={(layout) => session.patchSection(open.id, { layout }, "step")} /></section>}
              <section><h3 className="mb-1 font-sans text-[0.8125rem] font-semibold">{t("slide.themeOfAll")}</h3><p className="mb-2.5 text-[0.78125rem] leading-[1.125rem] text-muted">{t("export.themeNote")}</p>
                <ThemeGallery themes={themes.data ?? []} value={doc.themeId} onPick={(id) => void session.applyTheme(id)} slides disabled={frozen} /></section>
            </div>
          )}
          {panel === "history" && <div className="min-h-0 flex-1 overflow-y-auto"><HistoryPanel
            docId={doc.id} current={server?.version ?? doc.version} stamp={server?.updatedAt ?? ""} viewing={past?.version ?? null} disabled={locked}
            onView={(v) => { leave(); setPast(v && { version: v.version, at: v.created_at }); }} onRestore={(v) => void session.restore(v)} onCompareBranch={(b) => setCompare({ to: b })} onMerged={() => void session.reload()} /></div>}
          {chart && <ChartPanel key={chart.id} block={chart} disabled={locked} onChange={(b) => setBlock(b)} />}
        </aside>
      </div>

      {removed && (
        <div role="status" className="sd-rise fixed bottom-14 left-1/2 z-40 flex -translate-x-1/2 items-center gap-2 rounded-[10px] bg-text py-1.5 pe-1.5 ps-4 text-[0.84375rem] text-bg shadow-float">
          {removed.slides.length === 1 ? t("slide.deleted") : t("slide.deletedMany", { count: removed.slides.length })}
          <button type="button" onClick={putBack} className="rounded-tool px-2.5 py-1 font-semibold hover:bg-bg/15">{t("editor.undo")}</button>
        </div>
      )}
      <input ref={file} type="file" accept={PICTURE_TYPES} hidden aria-label={t("block.chooseImage")} onChange={(e) => { void addPicture(e.target.files?.[0]); e.target.value = ""; }} />
      {dataOpen && <DataDialog
        error={dataProblem} onClose={() => { setDataOpen(false); setDataProblem(null); }}
        slide={open && { index: pos, doc, sheet, attempt: (k, text, type) => session.tryData(open.id, k, text, type) }}
        onInsert={(k, text, type) => void session.insertData(open?.id ?? null, k, text, type).then((x) => { if (x === null) setDataOpen(false); setDataProblem(x); })} />}
      {compare && <CompareSlides docId={doc.id} current={server?.version ?? doc.version} themes={themes.data ?? []} initialFrom={compare.from} initialTo={compare.to} onClose={() => setCompare(null)} />}
      {exportOpen && <ExportDialog doc={server ?? doc} onClose={() => setExportOpen(false)} />}
    </div>
  );
}
