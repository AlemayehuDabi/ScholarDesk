import type { CSSProperties, ReactNode } from "react";
import type { ChartSpec } from "@/lib/document";

/* A chart as the export prints it on a page (render/charts.py): 6 × 3.3 inches, 10 point text, the theme's colours. The
   numbers behind it are always one click away, and every mark says its value under the pointer. */

const W = 432, H = 237.6, EDGE = 10.8; // points
const wide = (text: string) => [...text].reduce((n, c) => n + (c > "\u2e80" ? 10 : 5.5), 0); // about the length of a line of text
const PLAIN = ["#4c78a8", "#f58518", "#54a24b", "#b279a2", "#e45756", "#72b7b2"];

/** The scale beside a chart, as the export draws it: a little room around the values, bars from zero, at most nine lines. */
export function valueAxis(values: number[], fromZero: boolean): { lo: number; hi: number; ticks: string[] } {
  const all = fromZero ? [0, ...values] : values, min = Math.min(...all), max = Math.max(...all), span = max - min || Math.abs(max) || 1;
  const lo = fromZero && min === 0 ? 0 : min - span * 0.05, hi = fromZero && max === 0 && min < 0 ? 0 : max + span * 0.05;
  const raw = (hi - lo) / 8, base = 10 ** Math.floor(Math.log10(raw)), step = ([1, 2, 2.5, 5].find((m) => m * base >= raw * 0.999) ?? 10) * base;
  const digits = Math.max(0, step / base === 2.5 ? 1 - Math.log10(base) : -Math.floor(Math.log10(step) + 1e-9));
  const first = Math.ceil(lo / step - 1e-9);
  return { lo, hi, ticks: Array.from({ length: Math.floor(hi / step + 1e-9) - first + 1 }, (_, i) => ((first + i) * step).toFixed(Math.round(digits)).replace(/^-(0(\.0+)?)$/, "$1")) };
}

export function ChartFigure({ chart, colours, label }: { chart: ChartSpec; colours: string[]; label: string }) {
  const palette = colours.length ? colours : PLAIN;
  const colour = (i: number) => ({ "--c": `color-mix(in oklab, ${palette[i % palette.length]} var(--p-keep, 100%), white)` }) as CSSProperties;
  const cats = chart.categories, series = chart.series, title = chart.title ?? "";
  const frame = (children: ReactNode) => (
    <svg role="img" aria-label={label} viewBox={`0 0 ${W} ${H}`} className="sd-chart">{title && <text x={W / 2} y={21} className="t">{title}</text>}{children}</svg>
  );
  const top = title ? 30 : EDGE;

  if (chart.type === "pie") {
    const values = cats.map((_, i) => Math.max(0, series[0]?.values[i] ?? 0)), sum = values.reduce((a, b) => a + b, 0);
    const r = (H - top - EDGE) * 0.42, cx = W / 2, cy = top + (H - top - EDGE) / 2;
    const at = (a: number, d: number) => [cx + d * Math.cos(a), cy - d * Math.sin(a)] as const; // counted against the clock from the top, as the export does
    let turn = Math.PI / 2;
    return frame(sum > 0 && values.map((v, i) => {
      const from = turn, to = (turn += (v / sum) * Math.PI * 2), [x1, y1] = at(from, r), [x2, y2] = at(to, r), mid = (from + to) / 2, [lx, ly] = at(mid, r * 1.12);
      if (!v) return null;
      return (
        <g key={i} style={colour(i)}>
          {v === sum ? <circle cx={cx} cy={cy} r={r} className="f" /> : <path d={`M${cx} ${cy}L${x1} ${y1}A${r} ${r} 0 ${to - from > Math.PI ? 1 : 0} 0 ${x2} ${y2}Z`} className="f p" />}
          <text x={lx} y={ly + 3.5} textAnchor={Math.cos(mid) < -0.05 ? "end" : Math.cos(mid) > 0.05 ? "start" : "middle"}>{cats[i]}</text>
          <title>{`${cats[i]}: ${v}`}</title>
        </g>
      );
    }));
  }

  const all = series.flatMap((s) => cats.map((_, i) => s.values[i] ?? 0)), axis = valueAxis(all.length ? all : [0, 1], chart.type === "bar");
  const many = cats.length >= 8, longest = Math.max(0, ...cats.map(wide)), named = series.length > 1;
  const l = EDGE + 8 + Math.max(...axis.ticks.map(wide)) + (chart.yLabel ? 15 : 0), y0 = top + (named ? 16 : 0);
  const b = H - EDGE - (many ? Math.min(60, longest * 0.58 + 14) : 17) - (chart.xLabel ? 15 : 0), w = W - EDGE - l;
  const y = (v: number) => b - ((v - axis.lo) / (axis.hi - axis.lo)) * (b - y0);
  const slot = w / Math.max(cats.length, 1), x = (i: number) => l + slot * (i + 0.5), bar = (slot * 0.8) / Math.max(series.length, 1), zero = y(Math.max(axis.lo, Math.min(0, axis.hi)));
  const legend = series.map((s) => wide(s.name) + 22), start = W - EDGE - legend.reduce((a, n) => a + n, 0);
  return frame(
    <>
      {axis.ticks.map((v) => <g key={v}><line x1={l} x2={W - EDGE} y1={y(Number(v))} y2={y(Number(v))} className="g" /><text x={l - 6} y={y(Number(v)) + 3.5} textAnchor="end" className="q">{v}</text></g>)}
      <path d={`M${l} ${y0}V${b}H${W - EDGE}`} className="a" />
      {cats.map((c, i) => <text key={i} className="q" {...(many ? { textAnchor: "end", transform: `translate(${x(i) + 4} ${b + 12}) rotate(-35)` } : { textAnchor: "middle", x: x(i), y: b + 14 })}>{c}</text>)}
      {chart.xLabel && <text x={l + w / 2} y={H - 9} textAnchor="middle">{chart.xLabel}</text>}
      {chart.yLabel && <text textAnchor="middle" transform={`translate(${EDGE + 5} ${(y0 + b) / 2}) rotate(-90)`}>{chart.yLabel}</text>}
      {named && series.map((s, i) => { const at = start + legend.slice(0, i).reduce((a, n) => a + n, 0); return <g key={i} style={colour(i)}><rect x={at} y={top + 1} width={10} height={7} className="f" /><text x={at + 14} y={top + 8}>{s.name}</text></g>; })}
      {series.map((s, i) => {
        const values = cats.map((_, k) => s.values[k] ?? 0);
        return (
          <g key={i} style={colour(i)}>
            {chart.type === "line" && <polyline points={values.map((v, k) => `${x(k)},${y(v)}`).join(" ")} className="l" />}
            {values.map((v, k) => (
              <g key={k}>{chart.type === "bar" ? <rect x={x(k) - (bar * series.length) / 2 + bar * i + bar * 0.04} width={bar * 0.92} y={Math.min(y(v), zero)} height={Math.abs(y(v) - zero)} className="f" /> : <circle cx={x(k)} cy={y(v)} r={3} className="f" />}
                <title>{`${cats[k]}${named ? `, ${s.name}` : ""}: ${v}`}</title></g>
            ))}
          </g>
        );
      })}
    </>,
  );
}
