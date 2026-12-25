import { NodeViewWrapper, type NodeViewProps } from "@tiptap/react";
import { ImagePlus, Trash2 } from "lucide-react";
import { useEffect, useRef, useState, type FocusEvent, type KeyboardEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ToolButton } from "@/components/tools";
import { changeTable, type TableChange } from "@/features/create/slides/fields";
import { Bar, ChartTools, PICTURE_TYPES, PictureTools, TableTools } from "@/features/create/slides/SlideTools";
import { uploadAsset, useAssetUrl, useDocumentId } from "@/lib/assets";
import type { Block, ChartSpec } from "@/lib/document";
import { ChartFigure } from "./charts";
import { usePaper } from "./context";
import { Words } from "./Words";

/* Tables, charts, pictures, equations, diagrams and page breaks on the page. Each stands there as it is printed and is
   edited in its place; its tools appear right above it once it is chosen. Controls are div, span and button only: the
   export's own rules reach every other element on the paper. */

/** A block is in use while it is chosen, while the keyboard is in it, or in a menu that one of its tools opened. */
function useChosen({ selected, editor, getPos, node, deleteNode }: NodeViewProps) {
  const { editable } = usePaper();
  const box = useRef<HTMLDivElement>(null), [inside, setInside] = useState(false);
  useEffect(() => {
    if (!inside) return;
    const away = (e: Event) => { const el = e.target as Element; if (!box.current?.contains(el) && !el.closest?.("[role=menu], [data-radix-popper-content-wrapper]")) setInside(false); };
    for (const what of ["focusin", "pointerdown"]) document.addEventListener(what, away, true);
    return () => { for (const what of ["focusin", "pointerdown"]) document.removeEventListener(what, away, true); };
  }, [inside]);
  return {
    on: editable && (selected || inside), editable,
    /** Delete it, and go on in the text around it. */
    remove: () => { const at = getPos(); deleteNode(); editor.commands.focus(at); },
    frame: {
      ref: box, onFocus: () => { setInside(true); if (!selected && editable) editor.commands.setNodeSelection(getPos()); }, // the caret of the document is here now
      onKeyDown: (e: KeyboardEvent) => { if (e.key === "Escape" && !e.defaultPrevented) { e.preventDefault(); setInside(false); editor.commands.focus(getPos() + node.nodeSize); } },
    },
  };
}

/** The tools of a block stand above it, and stay in view while a long block is scrolled. They read the way the app does,
 *  not the way the document does. */
const Tools = ({ children }: { children: ReactNode }) => <div data-tools dir={document.documentElement.dir || undefined} className="sd-tools"><div className="sd-rise">{children}</div></div>;
const Remove = ({ label, onClick }: { label: string; onClick: () => void }) => { const { t } = useTranslation("create"); return <Tools><Bar label={label}><ToolButton icon={Trash2} label={t("outline.remove")} keys="Delete" showLabel onClick={onClick} /></Bar></Tools>; };

/** The words under a figure or above a table. Their line is there when they are, and while the block is chosen. */
function Caption({ of: { node, editor, updateAttributes }, on, editable, before }: { of: NodeViewProps; on: boolean; editable: boolean; before?: string }) {
  const { t } = useTranslation("create");
  const value = String(node.attrs.caption ?? "");
  if (!value && !on) return null;
  return <span className="sd-caption">{value && before && <span>{before.trim()}</span>}<Words editor={editor} label={t("block.caption")} hint={t("block.caption")} value={value} disabled={!editable} onChange={(v) => updateAttributes({ caption: v || null })} /></span>;
}

type TableBlock = Extract<Block, { type: "table" }>;
export function TableView(props: NodeViewProps) {
  const { node, updateAttributes, editor } = props;
  const { t } = useTranslation("create"), { tableWord } = usePaper(), { on, editable, frame, remove } = useChosen(props);
  const header = (node.attrs.header ?? []) as string[], rows = (node.attrs.rows ?? []) as string[][];
  const wide = Math.max(1, header.length, ...rows.map((r) => r.length)), columns = Array.from({ length: wide }, (_, j) => j);
  const [at, setAt] = useState({ row: 0, col: 0 });
  const go = (row: number, col: number) => requestAnimationFrame(() => frame.ref.current?.querySelector<HTMLElement>(`[data-cell="${row}.${col}"]`)?.focus());
  const set = (row: number, col: number, v: string) => {
    const change = (r: string[]) => columns.map((j) => (j === col ? v : r[j] ?? ""));
    updateAttributes(row < 0 ? { header: change(header) } : { rows: rows.map((r, i) => (i === row ? change(r) : r)) });
  };
  const change = (what: TableChange) => {
    const { table, row, col } = changeTable({ id: "", type: "table", caption: null, header, rows } satisfies TableBlock, at, what);
    updateAttributes({ header: table.header, rows: table.rows });
    setAt({ row, col });
    go(row, col);
  };
  const cell = (value: string, row: number, col: number) => (
    <Words editor={editor} data-cell={`${row}.${col}`} disabled={!editable} value={value} onChange={(v) => set(row, col, v)} onEnter={() => { if (row + 1 < rows.length) go(row + 1, col); }}
      label={row < 0 ? t("block.headerCell", { n: col + 1 }) : t("block.cell", { row: row + 1, col: col + 1 })} hint={row < 0 ? t("block.headerCell", { n: col + 1 }) : ""} />
  );
  return (
    <NodeViewWrapper {...frame} className="sd-block" data-block="table" data-on={on || undefined}
      onFocus={(e: FocusEvent<HTMLElement>) => { frame.onFocus(); const [row, col] = (e.target.dataset.cell ?? "").split("."); if (col) setAt({ row: Number(row), col: Number(col) }); }}>
      {on && <Tools><TableTools rows={rows.length} columns={wide} header={at.row < 0} onChange={change} onDelete={remove} /></Tools>}
      <div data-scroll-x className="sd-table">
        <table>
          {(on || node.attrs.caption) && <caption><Caption of={props} on={on} editable={editable} before={tableWord} /></caption>}
          <thead><tr>{columns.map((j) => <th key={j} scope="col">{cell(header[j] ?? "", -1, j)}</th>)}</tr></thead>
          <tbody>{rows.map((r, i) => <tr key={i}>{columns.map((j) => <td key={j}>{cell(r[j] ?? "", i, j)}</td>)}</tr>)}</tbody>
        </table>
      </div>
    </NodeViewWrapper>
  );
}

export function ChartView(props: NodeViewProps) {
  const { node, updateAttributes } = props;
  const { t } = useTranslation("create"), paper = usePaper(), { on, editable, frame, remove } = useChosen(props);
  const chart = node.attrs.chart as ChartSpec, id = String(node.attrs.blockId ?? ""), open = paper.chart === id, use = editable && (on || open);
  return (
    <NodeViewWrapper {...frame} className="sd-block" data-block="chart" data-on={use || undefined}>
      {use && <Tools><ChartTools chart={chart} dataOpen={open} onType={(type) => updateAttributes({ chart: { ...chart, type } })} onData={() => paper.onChart(open ? null : id)} onDelete={() => { if (open) paper.onChart(null); remove(); }} /></Tools>}
      <figure>
        <ChartFigure chart={chart} colours={paper.colours} label={String(node.attrs.caption || chart.title || t("slash.chart"))} />
        {(use || node.attrs.caption) && <figcaption><Caption of={props} on={use} editable={editable} /></figcaption>}
      </figure>
    </NodeViewWrapper>
  );
}

export function EquationView(props: NodeViewProps) {
  const { node, updateAttributes, editor } = props;
  const { t } = useTranslation("create"), { on, editable, frame, remove } = useChosen(props);
  return (
    <NodeViewWrapper {...frame} className="sd-block" data-block="equation" data-on={on || undefined}>
      {on && <Remove label={t("block.equation")} onClick={remove} />}
      <pre className="equation"><Words code editor={editor} label={t("block.equation")} hint="E = mc^2" value={String(node.attrs.latex ?? "")} disabled={!editable} onChange={(latex) => updateAttributes({ latex })} /></pre>
    </NodeViewWrapper>
  );
}

export function DiagramView(props: NodeViewProps) {
  const { node, updateAttributes, editor } = props;
  const { t } = useTranslation("create"), { dark } = usePaper(), { on, editable, frame, remove } = useChosen(props);
  const code = String(node.attrs.mermaid ?? "");
  const [svg, setSvg] = useState<string | null>(null), [bad, setBad] = useState(false);
  const drawn = useRef(false);
  useEffect(() => {
    let here = true;
    const id = setTimeout(() => void (async () => {
      try {
        const mermaid = (await import("mermaid")).default;
        // labels as SVG text: HTML labels are measured outside the page and set inside it, where the paper's rules cut them off
        mermaid.initialize({ startOnLoad: false, securityLevel: "strict", theme: dark ? "dark" : "neutral", suppressErrorRendering: true, htmlLabels: false, flowchart: { htmlLabels: false } });
        const { svg: out } = await mermaid.render(`m${Math.random().toString(36).slice(2)}`, code);
        if (here) { drawn.current = true; setSvg(out); setBad(false); }
      } catch { if (here) setBad(true); }
    })(), drawn.current ? 400 : 0); // the drawing follows a pause in the typing
    return () => { here = false; clearTimeout(id); };
  }, [code, dark]);
  const edit = on || (editable && bad);
  return (
    <NodeViewWrapper {...frame} className="sd-block" data-block="diagram" data-on={on || undefined}>
      {on && <Remove label={t("slash.diagram")} onClick={remove} />}
      <figure>
        {svg && !bad ? <div role="img" aria-label={String(node.attrs.caption || t("slash.diagram"))} className="sd-diagram" dangerouslySetInnerHTML={{ __html: svg }} />
          : <div role="status" className="sd-note">{t(bad ? "block.diagramError" : "block.diagramRendering")}</div>}
        {edit && <pre className="mermaid"><Words code editor={editor} label={t("block.diagram")} value={code} onChange={(mermaid) => updateAttributes({ mermaid })} /></pre>}
        {edit && <div className="sd-note">{t("block.diagramPrinted")}</div>}
        {(on || node.attrs.caption) && <figcaption><Caption of={props} on={on} editable={editable} /></figcaption>}
      </figure>
    </NodeViewWrapper>
  );
}

type Picture = Extract<Block, { type: "image" }>;
export function ImageView(props: NodeViewProps) {
  const { node, updateAttributes } = props;
  const { t } = useTranslation("create"), docId = useDocumentId(), paper = usePaper(), { on, editable, frame, remove } = useChosen(props);
  const picture: Picture = { id: "", type: "image", assetId: String(node.attrs.assetId ?? ""), alt: String(node.attrs.alt ?? ""), caption: (node.attrs.caption as string | null) ?? null };
  const url = useAssetUrl(docId, picture.assetId), file = useRef<HTMLInputElement>(null), [busy, setBusy] = useState(false);
  const pick = async (f: File | undefined) => {
    if (!f || !docId) return;
    setBusy(true); paper.onProblem(null);
    try {
      const a = await uploadAsset(docId, f);
      updateAttributes({ assetId: a.id, alt: picture.alt || f.name.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ") });
    } catch (e) { paper.onProblem(t("slide.pictureFailed", { error: e instanceof Error ? e.message : String(e) })); } finally { setBusy(false); }
  };
  return (
    <NodeViewWrapper {...frame} className="sd-block" data-block="image" data-on={on || undefined}>
      {on && url && <Tools><PictureTools picture={picture} busy={busy} onReplace={() => file.current?.click()} onChange={(p) => updateAttributes(p)} onDelete={remove} /></Tools>}
      {on && !url && <Remove label={t("block.image")} onClick={remove} />}
      <figure>
        {url ? <img src={url} alt={picture.alt} draggable={false} /> : (
          <div className="sd-no-picture">
            {picture.alt && <div dir="auto">{picture.alt}</div>}
            {editable && docId ? <button type="button" disabled={busy} onClick={() => file.current?.click()} className="inline-flex h-tool items-center gap-2 rounded-control border border-border-strong bg-surface px-3 text-[0.8125rem] font-medium text-text hover:bg-fill disabled:opacity-60"><ImagePlus aria-hidden className="size-4" />{t(busy ? "block.uploading" : "block.chooseImage")}</button>
              : !picture.alt && t("block.image")}
          </div>
        )}
        {(on || picture.caption) && <figcaption><Caption of={props} on={on} editable={editable} /></figcaption>}
      </figure>
      <input ref={file} type="file" accept={PICTURE_TYPES} hidden aria-label={t(picture.assetId ? "block.replaceImage" : "block.chooseImage")} onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ""; }} />
    </NodeViewWrapper>
  );
}

/** The next page starts here: the desk shows between the two sheets. */
export function PageBreakView(props: NodeViewProps) {
  const { t } = useTranslation("create"), { on, frame, remove } = useChosen(props);
  return (
    <NodeViewWrapper {...frame} className="sd-block sd-page-break" data-block="page_break" data-on={on || undefined}>
      {on && <Remove label={t("block.pageBreak")} onClick={remove} />}
      <span>{t("block.pageBreak")}</span>
    </NodeViewWrapper>
  );
}
