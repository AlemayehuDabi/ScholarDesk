import { Select } from "@/components/Select";
import { NodeViewWrapper, type NodeViewProps } from "@tiptap/react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import type { ChartSpec } from "@/lib/document";
import { ChartPreview, chartToCsv, csvToChart } from "./charts";

const field = "rounded-md border border-border-strong bg-surface px-2 py-1 font-sans text-sm";

export function TableView({ node, updateAttributes, editor }: NodeViewProps) {
  const { t } = useTranslation("create");
  const header: string[] = node.attrs.header ?? [];
  const rows: string[][] = node.attrs.rows ?? [];
  const set = (h: string[], r: string[][]) => updateAttributes({ header: h, rows: r });
  const editable = editor.isEditable;
  return (
    <NodeViewWrapper className="my-4 rounded-lg border border-border bg-surface p-2 font-sans" data-block="table">
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-sm">
          <thead><tr>{header.map((h, j) => (
            <th key={j} className="border border-border bg-surface-2 p-0 text-start">
              <input aria-label={t("block.headerCell", { n: j + 1 })} disabled={!editable} value={h} onChange={(e) => set(header.map((x, k) => (k === j ? e.target.value : x)), rows)} className="w-full bg-transparent px-2 py-1 font-semibold" />
            </th>))}</tr></thead>
          <tbody>{rows.map((r, i) => (
            <tr key={i}>{header.map((_, j) => (
              <td key={j} className="border border-border p-0">
                <input aria-label={t("block.cell", { row: i + 1, col: j + 1 })} disabled={!editable} value={r[j] ?? ""} onChange={(e) => set(header, rows.map((rr, k) => (k === i ? header.map((__, c) => (c === j ? e.target.value : (rr[c] ?? ""))) : rr)))} className="w-full bg-transparent px-2 py-1" />
              </td>))}</tr>))}</tbody>
        </table>
      </div>
      {editable && (
        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
          <button type="button" className="underline" onClick={() => set(header, [...rows, header.map(() => "")])}>{t("block.addRow")}</button>
          <button type="button" className="underline" onClick={() => set([...header, `${t("block.column")} ${header.length + 1}`], rows.map((r) => [...r, ""]))}>{t("block.addColumn")}</button>
          {rows.length > 1 && <button type="button" className="underline" onClick={() => set(header, rows.slice(0, -1))}>{t("block.removeRow")}</button>}
          <input aria-label={t("block.caption")} placeholder={t("block.caption")} value={node.attrs.caption ?? ""} onChange={(e) => updateAttributes({ caption: e.target.value || null })} className={cn(field, "ms-auto w-48")} />
        </div>
      )}
    </NodeViewWrapper>
  );
}

export function ChartView({ node, updateAttributes, editor }: NodeViewProps) {
  const { t } = useTranslation("create");
  const chart = node.attrs.chart as ChartSpec;
  const [csv, setCsv] = useState(() => chartToCsv(chart));
  const lastChart = useRef(chart);
  useEffect(() => { if (lastChart.current !== chart && JSON.stringify(lastChart.current) !== JSON.stringify(chart)) setCsv(chartToCsv(chart)); lastChart.current = chart; }, [chart]);
  const editable = editor.isEditable;
  return (
    <NodeViewWrapper className="my-4 rounded-lg border border-border bg-surface p-3 font-sans" data-block="chart">
      <div className="flex flex-wrap gap-4">
        <div className="text-text"><ChartPreview chart={chart} /></div>
        {editable && (
          <div className="min-w-48 flex-1 space-y-2">
            <label className="block text-xs"><span className="mb-0.5 block text-muted">{t("block.chartType")}</span>
              <Select
                size="sm" className="w-full" value={chart.type as string} onChange={(type) => updateAttributes({ chart: { ...chart, type } })}
                options={(["bar", "line", "pie", "scatter"] as const).map((x) => ({ value: x as string, label: t(`block.chart_${x}`) }))}
              />
            </label>
            <input aria-label={t("block.chartTitle")} placeholder={t("block.chartTitle")} value={chart.title ?? ""} onChange={(e) => updateAttributes({ chart: { ...chart, title: e.target.value || null } })} className={cn(field, "w-full")} />
            <label className="block text-xs"><span className="mb-0.5 block text-muted">{t("block.chartData")}</span>
              <textarea aria-label={t("block.chartData")} rows={4} value={csv} onChange={(e) => { setCsv(e.target.value); updateAttributes({ chart: csvToChart(e.target.value, chart) }); }} className={cn(field, "w-full font-mono text-xs")} />
            </label>
          </div>
        )}
      </div>
    </NodeViewWrapper>
  );
}

export function EquationView({ node, updateAttributes, editor }: NodeViewProps) {
  const { t } = useTranslation("create");
  return (
    <NodeViewWrapper className="my-4 rounded-lg border border-border bg-surface p-3" data-block="equation">
      <pre className="mb-2 overflow-x-auto text-center font-serif text-lg" dir="ltr" aria-label={t("block.equation")}>{node.attrs.latex}</pre>
      {editor.isEditable && <input aria-label="LaTeX" dir="ltr" value={node.attrs.latex ?? ""} onChange={(e) => updateAttributes({ latex: e.target.value })} className={cn(field, "w-full font-mono")} />}
    </NodeViewWrapper>
  );
}

export function DiagramView({ node, updateAttributes, editor }: NodeViewProps) {
  const { t } = useTranslation("create");
  const [svg, setSvg] = useState<string | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let cancelled = false;
    const id = setTimeout(() => {
      void (async () => {
        try {
          const mermaid = (await import("mermaid")).default;
          mermaid.initialize({ startOnLoad: false, securityLevel: "strict" });
          const { svg: out } = await mermaid.render(`m${Math.random().toString(36).slice(2)}`, String(node.attrs.mermaid ?? ""));
          if (!cancelled) { setSvg(out); setError(false); }
        } catch { if (!cancelled) setError(true); }
      })();
    }, 400);
    return () => { cancelled = true; clearTimeout(id); };
  }, [node.attrs.mermaid]);
  return (
    <NodeViewWrapper className="my-4 rounded-lg border border-border bg-surface p-3 font-sans" data-block="diagram">
      {svg && !error ? <div className="overflow-x-auto" dangerouslySetInnerHTML={{ __html: svg }} /> : <p className="text-xs text-muted">{error ? t("block.diagramError") : t("block.diagramRendering")}</p>}
      {editor.isEditable && <textarea aria-label={t("block.diagram")} rows={4} dir="ltr" value={node.attrs.mermaid ?? ""} onChange={(e) => updateAttributes({ mermaid: e.target.value })} className={cn(field, "mt-2 w-full font-mono text-xs")} />}
    </NodeViewWrapper>
  );
}

export function ImageView({ node, updateAttributes, editor }: NodeViewProps) {
  const { t } = useTranslation("create");
  return (
    <NodeViewWrapper className="my-3 rounded-lg border border-dashed border-border p-3 text-sm" data-block="image">
      <div className="mb-2 text-muted">{node.attrs.alt || t("block.image")}</div>
      {editor.isEditable && (
        <div className="grid gap-2 sm:grid-cols-2">
          <input aria-label={t("block.alt")} placeholder={t("block.alt")} value={node.attrs.alt ?? ""} onChange={(e) => updateAttributes({ alt: e.target.value })} className={field} />
          <input aria-label={t("block.caption")} placeholder={t("block.caption")} value={node.attrs.caption ?? ""} onChange={(e) => updateAttributes({ caption: e.target.value || null })} className={field} />
        </div>
      )}
    </NodeViewWrapper>
  );
}

export function PageBreakView() {
  const { t } = useTranslation("create");
  return <NodeViewWrapper className="my-4 flex items-center gap-3 text-xs text-muted" data-block="page_break"><hr className="flex-1 border-dashed border-border" />{t("block.pageBreak")}<hr className="flex-1 border-dashed border-border" /></NodeViewWrapper>;
}
