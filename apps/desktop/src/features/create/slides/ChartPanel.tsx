import { Plus, X } from "lucide-react";
import { useEffect, useRef, useState, type ClipboardEvent, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { ToolButton } from "@/components/tools";
import type { Block, ChartSpec } from "@/lib/document";

type ChartBlock = Extract<Block, { type: "chart" }>;

/** "1,200.5", "12,5", "٤٢" or "45 %" as a number, or null when it is not one. */
export function toNumber(text: string): number | null {
  let s = text.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660)).replace(/[%\s\u00a0\u202f]/g, "").replace(/−/g, "-").replace(/٫/g, ".").replace(/٬/g, "");
  if (/^-?\d+,\d{1,2}$/.test(s)) s = s.replace(",", "."); // a decimal comma
  s = s.replace(/,(?=\d{3}(\D|$))/g, "");
  return s && Number.isFinite(Number(s)) ? Number(s) : null;
}

/** Put pasted cells (tab or comma separated rows) into the grid, starting at one cell. Row -1 holds the series names
 *  and column -1 the labels. The grid grows to take everything in. */
export function pasteCells(chart: ChartSpec, at: { row: number; col: number }, text: string, series: (n: number) => string): ChartSpec {
  const lines = text.replace(/\r/g, "").replace(/\n+$/, "").split("\n").map((l) => l.split(l.includes("\t") ? "\t" : ","));
  const categories = [...chart.categories], list = chart.series.map((s) => ({ ...s, values: [...s.values] }));
  const lastRow = at.row + lines.length - 1, lastCol = at.col + Math.max(...lines.map((l) => l.length)) - 1;
  while (categories.length <= lastRow) categories.push("");
  while (list.length <= lastCol) list.push({ name: series(list.length + 1), values: [] });
  for (const s of list) while (s.values.length < categories.length) s.values.push(0);
  lines.forEach((cells, i) => cells.forEach((cell, j) => {
    const row = at.row + i, col = at.col + j, v = cell.trim();
    if (row < 0 && col < 0) return;
    if (row < 0) list[col]!.name = v;
    else if (col < 0) categories[row] = v;
    else list[col]!.values[row] = toNumber(v) ?? 0;
  }));
  return { ...chart, categories, series: list };
}

/** A cell keeps what is typed ("1.", "-") and hands on the number once it is one. */
function NumberCell({ value, label, disabled, onChange, ...rest }: { value: number; label: string; disabled: boolean; onChange: (v: number) => void; "data-cell": string }) {
  const [text, setText] = useState(String(value));
  const typing = useRef(false);
  useEffect(() => { if (!typing.current) setText(String(value)); }, [value]);
  return (
    <input {...rest} aria-label={label} disabled={disabled} inputMode="decimal" dir="ltr" value={text} aria-invalid={toNumber(text) === null || undefined}
      onFocus={(e) => { typing.current = true; e.currentTarget.select(); }} onBlur={() => { typing.current = false; setText(String(value)); }}
      onChange={(e) => { setText(e.target.value); const n = toNumber(e.target.value); if (n !== null) onChange(n); }} className="sd-cell tabular-nums" />
  );
}

/** The numbers behind a chart, as a small spreadsheet. The chart on the slide follows while you type. */
export function ChartPanel({ block, disabled, onChange }: { block: ChartBlock; disabled: boolean; onChange: (next: ChartBlock) => void }) {
  const { t } = useTranslation("create");
  const grid = useRef<HTMLTableElement>(null);
  const { chart } = block;
  const set = (c: Partial<ChartSpec>) => onChange({ ...block, chart: { ...chart, ...c } });
  const setValue = (i: number, j: number, v: number) => set({ series: chart.series.map((s, k) => (k === j ? { ...s, values: chart.categories.map((_, r) => (r === i ? v : s.values[r] ?? 0)) } : s)) });
  const name = (n: number) => t("slide.series", { n });
  const focus = (row: number, col: number) => requestAnimationFrame(() => grid.current?.querySelector<HTMLInputElement>(`[data-cell="${row}.${col}"]`)?.focus());
  const addRow = () => { set({ categories: [...chart.categories, ""], series: chart.series.map((s) => ({ ...s, values: [...chart.categories.map((_, i) => s.values[i] ?? 0), 0] })) }); focus(chart.categories.length, -1); };
  const addColumn = () => { set({ series: [...chart.series, { name: name(chart.series.length + 1), values: chart.categories.map(() => 0) }] }); focus(-1, chart.series.length); };
  const at = (el: EventTarget) => { const [row = 0, col = 0] = ((el as HTMLElement).dataset?.cell ?? "").split(".").map(Number); return { row, col }; };
  const keys = (e: KeyboardEvent<HTMLTableElement>) => {
    const { row, col } = at(e.target);
    const down = e.key === "Enter" || e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (!down || !(e.target as HTMLElement).dataset.cell) return;
    e.preventDefault();
    if (e.key === "Enter" && row === chart.categories.length - 1) { addRow(); return; }
    grid.current?.querySelector<HTMLInputElement>(`[data-cell="${row + down}.${col}"]`)?.focus();
  };
  const paste = (e: ClipboardEvent<HTMLTableElement>) => {
    const text = e.clipboardData.getData("text/plain");
    if (disabled || !/[\t\n]/.test(text.trim())) return; // one value: the cell takes it
    e.preventDefault();
    onChange({ ...block, chart: pasteCells(chart, at(e.target), text, name) });
    (e.target as HTMLElement).blur();
  };
  const pie = chart.type === "pie";
  return (
    <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 pb-4 pt-1 text-[0.8125rem]">
      <div>
        <div className="overflow-x-auto rounded-tool ring-1 ring-border-strong">
          <table ref={grid} aria-label={t("slide.chartData")} onKeyDown={keys} onPaste={paste} className="w-full border-collapse">
            <thead><tr className="bg-desk">
              <th className="w-[38%] min-w-[84px] border-b border-e border-border p-0" aria-label={t("slide.labels")} />
              {chart.series.map((s, j) => (
                <th key={j} className="group relative min-w-[72px] border-b border-e border-border p-0 last:border-e-0">
                  <input data-cell={`-1.${j}`} aria-label={t("slide.seriesName", { n: j + 1 })} disabled={disabled} dir="auto" value={s.name} onChange={(e) => set({ series: chart.series.map((x, k) => (k === j ? { ...x, name: e.target.value } : x)) })} className="sd-cell font-semibold" />
                  {chart.series.length > 1 && <button type="button" disabled={disabled} aria-label={`${t("slide.table.deleteColumn")}: ${s.name}`} onClick={() => set({ series: chart.series.filter((_, k) => k !== j) })} className="sd-cut"><X aria-hidden /></button>}
                </th>
              ))}
            </tr></thead>
            <tbody>{chart.categories.map((c, i) => (
              <tr key={i} className="border-b border-border last:border-b-0">
                <th scope="row" className="group relative border-e border-border p-0 font-normal">
                  <input data-cell={`${i}.-1`} aria-label={t("slide.labelOf", { n: i + 1 })} disabled={disabled} dir="auto" value={c} onChange={(e) => set({ categories: chart.categories.map((x, k) => (k === i ? e.target.value : x)) })} className="sd-cell" />
                  {chart.categories.length > 1 && <button type="button" disabled={disabled} aria-label={`${t("slide.table.deleteRow")}: ${c || i + 1}`} onClick={() => set({ categories: chart.categories.filter((_, k) => k !== i), series: chart.series.map((s) => ({ ...s, values: s.values.filter((_, k) => k !== i) })) })} className="sd-cut"><X aria-hidden /></button>}
                </th>
                {chart.series.map((s, j) => <td key={j} className="border-e border-border p-0 last:border-e-0"><NumberCell data-cell={`${i}.${j}`} label={`${c || i + 1}, ${s.name}`} disabled={disabled} value={s.values[i] ?? 0} onChange={(v) => setValue(i, j, v)} /></td>)}
              </tr>
            ))}</tbody>
          </table>
        </div>
        <div className="mt-2 flex items-center gap-2">
          <ToolButton icon={Plus} label={t("slide.table.row")} showLabel disabled={disabled} onClick={addRow} />
          {!pie && <ToolButton icon={Plus} label={t("slide.table.column")} showLabel disabled={disabled} onClick={addColumn} />}
        </div>
        <p className="mt-1 text-[0.78125rem] leading-[1.125rem] text-muted">{t(pie && chart.series.length > 1 ? "slide.pieHint" : "slide.pasteHint")}</p>
      </div>
      <label className="block"><span className="mb-1 block font-medium">{t("block.chartTitle")}</span>
        <input disabled={disabled} dir="auto" value={chart.title ?? ""} onChange={(e) => set({ title: e.target.value || null })} className="h-9 w-full rounded-tool border px-2.5" /></label>
      {!pie && <div className="grid grid-cols-2 gap-2">{(["xLabel", "yLabel"] as const).map((k) => (
        <label key={k} className="block"><span className="mb-1 block font-medium">{t(`slide.${k}`)}</span>
          <input disabled={disabled} dir="auto" value={chart[k] ?? ""} onChange={(e) => set({ [k]: e.target.value || null })} className="h-9 w-full rounded-tool border px-2.5" /></label>
      ))}</div>}
      <label className="block"><span className="mb-1 block font-medium">{t("block.caption")}</span>
        <textarea rows={2} disabled={disabled} dir="auto" value={block.caption ?? ""} onChange={(e) => onChange({ ...block, caption: e.target.value || null })} className="w-full resize-none rounded-tool border px-2.5 py-1.5" />
        <span className="mt-1 block text-[0.78125rem] leading-[1.125rem] text-muted">{t("slide.captionHint")}</span></label>
    </div>
  );
}
