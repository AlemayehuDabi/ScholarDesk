import type { Editor } from "@tiptap/core";
import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type CSSProperties, type Ref } from "react";
import { useTranslation } from "react-i18next";
import type { Block, Document, Section } from "@/lib/document";
import { addItem, isRich, nextCell, readBlocks, readLine, refsOf, removeItem, sameField, writeBlocks, writeLine, changeTable, tidy, type Field, type LineField, type Written } from "./fields";
import { LiveBlocks, LiveLine, type Start } from "./LiveText";
import { findMarks, findParts, lookOf, rectIn, type Look, type Mark, type Part, type Rect } from "./parts";
import { blankText } from "./slide";
import { SlideFrame } from "./SlideFrame";
import type { InsertKind } from "./SlideSlashMenu";
import type { TextKind } from "./text";
import "./slides.css";

/** The text being edited. `id` changes when editing moves somewhere else, not when the text changes. */
export interface Editing { id: number; field: Field; start: Start }

export interface CanvasHandle {
  /** A new line of this kind on the slide, with the caret in it. */
  addText: (kind: TextKind) => void;
  /** Put the caret in this block (or in a table's first cell) as soon as it is drawn. */
  openWhenDrawn: (block: string) => void;
}

type Place =
  | { of: "line"; id: number; rect: Rect; look: Look; cell: boolean; ready: boolean; citations: string[] }
  | { of: "blocks"; id: number; box: { slide: string; vars: string; className: string; style: string; rtl: boolean }; ready: boolean; citations: string[] };

const NOWHERE: Rect = { x: 10, y: 40, w: 80, h: 10 };
const PLAIN: Look = { size: 2, line: 1.3, color: "inherit", align: "start", family: "sans-serif", weight: "400", italic: false, caps: false };
const clean = (s: string) => s.replace(/\u200b/g, "");

/** The open slide, drawn exactly as it is exported. A click on any text edits it where it stands; a click on a chart,
 *  table or picture chooses it. Every part is also a button, so the slide can be edited with the keyboard alone. */
export function Canvas({ ref, doc, section, label, drawing, editable, editing, chosen, busy, sheet, marks, onOpen, onField, onLeave, onChoose, onChange, onAuthors, onDelete, onPicture, onInsert, onEditor }: {
  ref?: Ref<CanvasHandle>;
  doc: Document;
  section: Section;
  label: string;
  drawing: { html: string; css: string; rtl: boolean } | null;
  editable: boolean;
  editing: Editing | null;
  /** The chart, table or picture that is chosen. */
  chosen: string | null;
  /** The AI is writing this slide now. */
  busy: boolean;
  /** The theme's sheet, shown until the slide is drawn. */
  sheet: { background: string; color: string };
  /** Words to point at, such as spelling mistakes. */
  marks: Mark[];
  onOpen: (field: Field, start: Start) => void;
  /** The same text, whose place in the document changed (a list was made, a paragraph was split). */
  onField: (field: Field) => void;
  onLeave: () => void;
  onChoose: (block: string) => void;
  onChange: (next: Section) => void;
  onAuthors: (authors: string[]) => void;
  onDelete: (block: string) => void;
  onPicture: () => void;
  onInsert: (kind: InsertKind) => void;
  onEditor: (editor: Editor | null) => void;
}) {
  const { t } = useTranslation("create");
  const root = useRef<ShadowRoot | null>(null);
  const hidden = useRef<HTMLElement[]>([]);
  const area = useRef<HTMLDivElement>(null);
  const [parts, setParts] = useState<Part[]>([]);
  const [place, setPlace] = useState<Place | null>(null);
  const [marked, setMarked] = useState<Rect[]>([]);
  const now = useRef({ section, editing, parts, marks, rtl: false });
  now.current = { section, editing, parts, marks, rtl: drawing?.rtl ?? false };
  const waiting = useRef<string | null>(null);
  const ahead = useRef(""); // typed between asking for a new line and its place being known
  const openNow = useRef(onOpen);
  openNow.current = onOpen;

  /** Find every part again, and put the text being edited exactly over the text it replaces, which is hidden. */
  const measure = useCallback(() => {
    const box = root.current, { section: s, editing: e, rtl } = now.current;
    const slide = box?.querySelector<HTMLElement>(".slide");
    if (!box || !slide) return;
    const list = findParts(box, s), wait = waiting.current;
    setParts(list);
    setMarked((old) => { const next = findMarks(box, now.current.marks); return old.length || next.length ? next : old; });
    const part = wait ? list.find((p) => p.field && (p.field.kind === "blocks" ? p.field.ids.includes(wait) : p.block === wait)) : undefined;
    if (part?.field) { waiting.current = null; openNow.current(part.field, "end"); }
    const show = () => { for (const el of hidden.current) { el.style.visibility = ""; el.style.webkitTextFillColor = ""; } hidden.current = []; };
    if (!e) { show(); setPlace(null); return; }
    const marks = [...box.querySelectorAll<HTMLElement>("[data-ref]")], refs = refsOf(e.field, s);
    const found = e.field.kind === "blocks" ? marks.filter((m) => refs.some((r) => m.dataset.ref === r || m.dataset.ref?.startsWith(`${r}.`)) && !m.matches("table, td, th, .pic, .chart") && !/\.(caption|source)$/.test(m.dataset.ref ?? "")) : marks.filter((m) => refs.includes(m.dataset.ref ?? ""));
    const text = found[0] ?? (e.field.kind === "blocks" && refs.length === 0 ? box.querySelector<HTMLElement>('.tx[data-ref="body"]') : null);
    if (text) {
      show();
      hidden.current = found;
    }
    const citations = found.flatMap((m) => [...m.querySelectorAll(".cite")].map((c) => c.textContent ?? ""));
    if (e.field.kind === "blocks") {
      const tx = text?.closest<HTMLElement>(".tx");
      setPlace((old) => {
        if (tx) return { of: "blocks", id: e.id, ready: true, citations, box: { slide: slide.className, vars: slide.getAttribute("style") ?? "", className: tx.className, style: tx.getAttribute("style") ?? "", rtl } };
        return old?.of === "blocks" && old.id === e.id ? old : { of: "blocks", id: e.id, ready: false, citations, box: { slide: slide.className, vars: slide.getAttribute("style") ?? "", className: "el tx r-body", style: "left:10%;top:40%;width:80%;height:40%", rtl } };
      });
    } else {
      const frame = slide.getBoundingClientRect(), first = text;
      const cell = !!first?.matches("td, th");
      const next: Place | null = first ? { of: "line", id: e.id, rect: rectIn(frame, first.getBoundingClientRect()), look: lookOf(first, frame.width), cell, ready: true, citations } : null;
      // a line that is not drawn yet (a new card) already takes the keys, unseen, until its place is known
      setPlace((old) => next ?? (old?.of === "line" && old.id === e.id ? old : { of: "line", id: e.id, rect: NOWHERE, look: PLAIN, cell: false, ready: false, citations }));
    }
    for (const el of hidden.current) { if (el.matches("td, th")) el.style.webkitTextFillColor = "transparent"; else el.style.visibility = "hidden"; }
  }, []);

  const painted = useCallback((r: ShadowRoot) => { root.current = r; hidden.current = []; measure(); }, [measure]);
  useLayoutEffect(measure, [measure, editing, section.layout, marks]);
  useEffect(() => { // the slide's fonts arrive after its first drawing and can move every line
    const fonts = document.fonts as FontFaceSet | undefined;
    fonts?.addEventListener?.("loadingdone", measure);
    return () => fonts?.removeEventListener?.("loadingdone", measure);
  }, [measure]);

  useEffect(() => {
    const hold = (e: KeyboardEvent) => {
      if (!waiting.current || e.key.length !== 1 || e.ctrlKey || e.metaKey || e.altKey || (e.target as HTMLElement).closest?.("input, textarea, [contenteditable=true]")) return;
      e.preventDefault(); e.stopPropagation();
      ahead.current += e.key;
    };
    window.addEventListener("keydown", hold, true);
    return () => window.removeEventListener("keydown", hold, true);
  }, []);
  const mounted = (e: Editor | null) => {
    const text = ahead.current;
    ahead.current = "";
    if (e && text) e.commands.insertContent({ type: "text", text });
    onEditor(e);
  };

  // -- editing ---------------------------------------------------------------------------------------------------
  const write = (w: Written) => {
    now.current.section = w.section;
    onChange(w.section);
    if (editing && !sameField(w.field, editing.field)) onField(w.field);
  };
  const writeText = (field: LineField, text: string) => {
    if (field.kind === "authors") onAuthors(text.split(/[,،、]/).map((x) => x.trim()).filter(Boolean));
    else write(writeLine(now.current.section, field, text));
    // the hidden line grows with the text, so what is under it moves at once instead of after the next drawing
    if (hidden.current.length === 1 && hidden.current[0]) { hidden.current[0].textContent = text || "\u200b"; measure(); }
  };
  const editingPart = (p: Part) => !!editing && (sameField(p.field, editing.field) || (p.field?.kind === "blocks" && editing.field.kind === "blocks" && p.field.ids.some((id) => editing.field.kind === "blocks" && editing.field.ids.includes(id))));
  const leaveTo = (field: Field) => {
    const p = now.current.parts.find((x) => sameField(x.field, field));
    onLeave();
    requestAnimationFrame(() => area.current?.querySelector<HTMLElement>(`[data-part="${CSS.escape(p?.key ?? "")}"]`)?.focus());
  };
  const step = (by: 1 | -1): boolean => {
    const list = now.current.parts.filter((p) => p.field && p.kind === "text"), i = list.findIndex(editingPart);
    const next = i < 0 ? undefined : list[i + by];
    if (!next?.field) return false;
    onOpen(next.field, next.empty ? "end" : by > 0 ? "all" : "end");
    return true;
  };
  const keys = (e: KeyboardEvent, editor: Editor): boolean => {
    const field = now.current.editing?.field;
    if (!field || e.isComposing) return false;
    const s = now.current.section;
    if (e.key === "Escape") { leaveTo(field); return true; }
    if (field.kind === "cell") {
      const table = s.blocks.find((b) => b.id === field.id);
      if (table?.type !== "table") return false;
      const go = (at: { row: number; col: number }) => { onOpen({ kind: "cell", id: field.id, ...at }, "all"); return true; };
      if (e.key === "Tab") {
        const next = nextCell(table, field, e.shiftKey ? -1 : 1);
        if (next) return go(next);
        if (e.shiftKey) { leaveTo(field); return true; }
        const more = changeTable(table, { row: table.rows.length - 1, col: 0 }, "rowBelow"); // Tab in the last cell starts a new row
        write({ section: { ...s, blocks: s.blocks.map((b) => (b.id === table.id ? more.table : b)) }, field });
        return go({ row: more.row, col: 0 });
      }
      if (e.key === "Enter") { if (field.row + 1 < table.rows.length) go({ row: field.row + 1, col: field.col }); else leaveTo(field); return true; }
      return false;
    }
    if (e.key === "Tab") return step(e.shiftKey ? -1 : 1);
    if (field.kind === "item") {
      if (e.key === "Enter") {
        const body = field.part === "head" ? now.current.parts.find((p) => p.field?.kind === "item" && p.field.id === field.id && p.field.index === field.index && p.field.part === "body") : undefined;
        if (body?.field && !body.empty) { onOpen(body.field, "start"); return true; }
        if (!readLine(s, field, doc)) { leaveTo(field); return true; }
        const more = addItem(s, field);
        now.current.section = more.section;
        onChange(more.section);
        onOpen(more.field, "end");
        return true;
      }
      if (e.key === "Backspace" && editor.isEmpty) {
        const less = field.part === "body" ? null : removeItem(s, field);
        if (!less) return false;
        now.current.section = less.section;
        onChange(less.section);
        onOpen(less.field, "end");
        return true;
      }
      return false;
    }
    if (field.kind !== "blocks" && e.key === "Enter") { if (field.kind !== "title" || !step(1)) leaveTo(field); return true; }
    return false;
  };

  const addText = (kind: TextKind) => {
    const s = tidy(now.current.section), at = now.current.parts;
    const list = kind === "bullets" || kind === "numbered";
    const item = at.filter((p) => p.field?.kind === "item").at(-1)?.field;
    if (list && item?.kind === "item" && s.blocks.some((b) => b.id === item.id)) { // cards, steps…: one more of them
      const all = s.blocks.find((b) => b.id === item.id);
      const more = addItem(s, { ...item, index: all?.type === "bullets" ? all.items.length - 1 : item.index });
      onChange(more.section);
      onOpen(more.field, "end");
      return;
    }
    const body = at.filter((p) => p.field?.kind === "blocks").at(-1)?.field;
    const ids = body?.kind === "blocks" ? body.ids.map((id) => body.cuts.find((c) => c.as === id)?.id ?? id) : [];
    const i = s.blocks.findLastIndex((b) => ids.includes(b.id)), last = s.blocks[i];
    if (list && last?.type === "bullets" && last.ordered === (kind === "numbered")) { // go on with the list that is there
      waiting.current = last.id;
      onChange({ ...s, blocks: s.blocks.map((b) => (b === last ? { ...last, items: [...last.items, ""] } : b)) });
      return;
    }
    const block = blankText(kind);
    waiting.current = block.id;
    onChange({ ...s, blocks: i < 0 ? [...s.blocks, block] : s.blocks.toSpliced(i + 1, 0, block) });
  };
  useImperativeHandle(ref, () => ({ addText, openWhenDrawn: (block) => { waiting.current = block; } }));

  // -- the parts as buttons -----------------------------------------------------------------------------------------
  const open = (p: Part, start: Start) => {
    if (p.kind === "noPicture") onPicture();
    else if (p.field) onOpen(p.field, start);
    else if (p.kind === "table" && p.block) onOpen({ kind: "cell", id: p.block, row: -1, col: 0 }, "end");
    else if (p.block) onChoose(p.block);
  };
  const nameOf = (p: Part): string => {
    const what = p.kind === "text" ? (p.field?.kind === "title" ? "title" : p.field?.kind === "number" ? "number" : p.field?.kind === "caption" ? "caption" : "text") : p.kind;
    const name = t(`slide.part.${what}`), text = clean(p.text);
    return text && p.kind !== "table" && p.kind !== "noPicture" ? `${name}: ${text.length > 60 ? `${text.slice(0, 60)}…` : text}` : name;
  };
  const hint = (f: Field | null): string => t(f?.kind === "title" ? "slide.addTitle" : f?.kind === "number" ? "slide.addNumber" : "slide.addText");
  const setIn = (l: Look): CSSProperties => ({ fontSize: `${l.size}cqw`, lineHeight: l.line, color: l.color, textAlign: l.align as CSSProperties["textAlign"], fontFamily: l.family, fontWeight: l.weight, fontStyle: l.italic ? "italic" : "normal", textTransform: l.caps ? "uppercase" : "none" });
  const pct = (r: Rect): CSSProperties => ({ left: `${r.x}%`, top: `${r.y}%`, width: `${r.w}%`, height: `${r.h}%` });

  // Layouts that show no text box while they are empty (a title slide, a quote) still say where text goes. It is not in
  // the drawing, which stays exactly the exported slide; it shows while the pointer or the keyboard is on the slide.
  const head = parts.find((p) => p.field?.kind === "title");
  const bare = head && !editing && section.blocks.length === 0 && !["gallery", "image_full"].includes(section.layout ?? "") && !parts.some((p) => p !== head && p.field);
  const under = head ? head.hull.y + head.hull.h + 3 : 0;

  const live = editing && place?.id === editing.id ? place : null;
  const shared = editing && {
    label: `${t(editing.field.kind === "title" ? "slide.part.title" : editing.field.kind === "cell" ? "slide.part.cell" : editing.field.kind === "caption" ? "slide.part.caption" : "slide.part.text")}`,
    start: editing.start, onKey: keys, onEditor: mounted,
  };
  return (
    <div ref={area} role="group" aria-label={label} className="sd-canvas group/slide relative aspect-video w-full select-none [container-type:inline-size]" style={sheet}>
      {drawing && <div aria-hidden={editable && parts.length > 0}><SlideFrame html={drawing.html} css={drawing.css} rtl={drawing.rtl} docId={doc.id} onPaint={painted} /></div>}
      {(!drawing || (busy && section.blocks.length === 0)) && <span className="sd-lines" aria-hidden><i style={{ width: "72%" }} /><i style={{ width: "58%" }} /><i style={{ width: "64%" }} /></span>}
      {!editing && marked.map((r, i) => <i key={i} aria-hidden className="sd-mark" style={pct(r)} />)}
      {editable && parts.map((p) => {
        if (editingPart(p)) return null;
        const place = { left: `${p.box.w ? ((p.hull.x - p.box.x) / p.box.w) * 100 : 0}%`, top: `${p.box.h ? ((p.hull.y - p.box.y) / p.box.h) * 100 : 0}%`, width: `${p.box.w ? (p.hull.w / p.box.w) * 100 : 100}%`, height: `${p.box.h ? (p.hull.h / p.box.h) * 100 : 100}%` };
        return (
          <button
            key={p.key} type="button" data-part={p.key} data-text={p.field ? "" : undefined} className="sd-part" style={pct(p.box)}
            tabIndex={p.kind === "cell" ? -1 : 0} aria-label={nameOf(p)} aria-pressed={p.kind === "chart" || p.kind === "picture" ? chosen === p.block : undefined}
            onMouseDown={(e) => { if (e.button !== 0) return; e.preventDefault(); e.stopPropagation(); open(p, { x: e.clientX, y: e.clientY }); if (!p.field) e.currentTarget.focus(); }}
            onClick={(e) => { if (e.detail === 0) open(p, "end"); }}
            onKeyDown={(e) => { if ((e.key === "Delete" || e.key === "Backspace") && p.block && !p.field) { e.preventDefault(); onDelete(p.block); } }}
          >
            <i style={place} />
            {p.empty && p.field && p.kind === "text" && <span aria-hidden className="block opacity-45" style={setIn(p.look)}>{hint(p.field)}</span>}
          </button>
        );
      })}
      {editable && bare && (
        <button type="button" onClick={() => addText(section.layout === "quote" ? "quote" : section.layout === "two_column" ? "bullets" : "paragraph")} aria-label={t("slide.addText")}
          className="sd-part opacity-0 focus-visible:opacity-100 group-focus-within/slide:opacity-100 group-hover/slide:opacity-100" data-text=""
          style={{ left: `${head.box.x}%`, width: `${head.box.w}%`, top: `${under > 88 ? head.hull.y - 11 : under}%`, height: "8%" }}>
          <i className="inset-0" /><span aria-hidden className="block opacity-60" style={{ ...setIn(head.look), fontSize: "2.2cqw", fontWeight: 400 }}>{t("slide.addText")}</span>
        </button>
      )}
      {editing && live && shared && (live.of === "line" && editing.field.kind !== "blocks" ? (
        <LiveLine
          key={editing.id} {...shared} placeholder={editing.field.kind === "cell" ? "" : hint(editing.field)} citations={live.citations}
          text={readLine(section, editing.field, doc)} rich={isRich(editing.field)} onText={(x) => writeText(editing.field as LineField, x)}
          style={{ ...setIn(live.look), left: `${live.rect.x}%`, top: `${live.rect.y}%`, width: `${live.rect.w}%`, minHeight: `${live.rect.h}%`, direction: drawing?.rtl ? "rtl" : "ltr", opacity: live.ready ? 1 : 0, borderRadius: 3, boxShadow: "0 0 0 2px var(--brass)",
            ...(live.cell ? { display: "grid", alignContent: "center", paddingInline: "1.2cqw", boxSizing: "border-box" } : {}), ...(editing.field.kind === "source" ? { ["--prefix" as string]: '"— "' } : {}) }}
        />
      ) : live.of === "blocks" && editing.field.kind === "blocks" ? (
        <div style={{ opacity: live.ready ? 1 : 0 }}>
          <LiveBlocks
            key={editing.id} {...shared} placeholder={t("slide.typeHere")} citations={live.citations} blocks={readBlocks(section, editing.field)} css={drawing?.css ?? ""} box={live.box}
            onBlocks={(next: Block[]) => { const f = now.current.editing?.field; if (f?.kind === "blocks") write(writeBlocks(now.current.section, f, next)); }}
            onInsert={onInsert}
          />
        </div>
      ) : null)}
    </div>
  );
}
