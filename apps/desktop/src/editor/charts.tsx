import type { ChartSpec } from "@/lib/document";

const COLORS = ["#3b5bdb", "#e8590c", "#2b8a3e", "#ae3ec9", "#c92a2a", "#0c8599"];

/** A small, dependency-free SVG preview of a chart block (the exported chart is rendered by the backend). */
export function ChartPreview({ chart, width = 360, height = 200 }: { chart: ChartSpec; width?: number; height?: number }) {
  const series = chart.series.filter((s) => s.values.length > 0);
  if (series.length === 0 || chart.categories.length === 0) return <div className="text-xs text-muted">—</div>;
  const pad = { l: 36, r: 8, t: 16, b: 28 };
  const w = width - pad.l - pad.r;
  const h = height - pad.t - pad.b;

  if (chart.type === "pie") {
    const vals = series[0]!.values.map((v) => Math.max(0, v));
    const total = vals.reduce((a, b) => a + b, 0) || 1;
    let angle = -Math.PI / 2;
    const r = Math.min(w, h) / 2;
    const cx = pad.l + w / 2, cy = pad.t + h / 2;
    return (
      <svg role="img" aria-label={chart.title ?? "pie chart"} viewBox={`0 0 ${width} ${height}`} className="max-w-full">
        {vals.map((v, i) => {
          const a2 = angle + (v / total) * Math.PI * 2;
          const large = a2 - angle > Math.PI ? 1 : 0;
          const d = `M ${cx} ${cy} L ${cx + r * Math.cos(angle)} ${cy + r * Math.sin(angle)} A ${r} ${r} 0 ${large} 1 ${cx + r * Math.cos(a2)} ${cy + r * Math.sin(a2)} Z`;
          angle = a2;
          return <path key={i} d={d} fill={COLORS[i % COLORS.length]} stroke="white" />;
        })}
      </svg>
    );
  }

  const all = series.flatMap((s) => s.values);
  const max = Math.max(...all, 0), min = Math.min(...all, 0);
  const span = max - min || 1;
  const y = (v: number) => pad.t + h - ((v - min) / span) * h;
  const n = chart.categories.length;
  const x = (i: number) => pad.l + (n === 1 ? w / 2 : (i / (n - 1)) * w);
  const bw = (w / n) * 0.7 / series.length;
  return (
    <svg role="img" aria-label={chart.title ?? `${chart.type} chart`} viewBox={`0 0 ${width} ${height}`} className="max-w-full">
      <line x1={pad.l} x2={pad.l} y1={pad.t} y2={pad.t + h} stroke="currentColor" opacity={0.3} />
      <line x1={pad.l} x2={pad.l + w} y1={y(0)} y2={y(0)} stroke="currentColor" opacity={0.3} />
      <text x={pad.l - 4} y={pad.t + 4} fontSize={9} textAnchor="end" fill="currentColor">{Math.round(max * 100) / 100}</text>
      <text x={pad.l - 4} y={pad.t + h} fontSize={9} textAnchor="end" fill="currentColor">{Math.round(min * 100) / 100}</text>
      {chart.type === "bar" && series.map((s, si) => s.values.map((v, i) => {
        const slot = pad.l + (i + 0.5) * (w / n);
        return <rect key={`${si}-${i}`} x={slot - (bw * series.length) / 2 + si * bw} y={Math.min(y(v), y(0))} width={bw} height={Math.abs(y(v) - y(0))} fill={COLORS[si % COLORS.length]} />;
      }))}
      {chart.type !== "bar" && series.map((s, si) => (
        <g key={si}>
          {chart.type === "line" && <polyline fill="none" stroke={COLORS[si % COLORS.length]} strokeWidth={2} points={s.values.map((v, i) => `${x(i)},${y(v)}`).join(" ")} />}
          {s.values.map((v, i) => <circle key={i} cx={x(i)} cy={y(v)} r={3} fill={COLORS[si % COLORS.length]} />)}
        </g>
      ))}
      {chart.categories.map((c, i) => <text key={i} x={chart.type === "bar" ? pad.l + (i + 0.5) * (w / n) : x(i)} y={height - 10} fontSize={9} textAnchor="middle" fill="currentColor">{c.slice(0, 10)}</text>)}
    </svg>
  );
}

/** Chart data as CSV text, and back (the same shape the backend's CSV import produces). */
export function chartToCsv(chart: ChartSpec): string {
  const head = [chart.xLabel ?? "", ...chart.series.map((s) => s.name)];
  const rows = chart.categories.map((c, i) => [c, ...chart.series.map((s) => String(s.values[i] ?? ""))]);
  return [head, ...rows].map((r) => r.join(",")).join("\n");
}

export function csvToChart(csv: string, base: ChartSpec): ChartSpec {
  const rows = csv.trim().split(/\r?\n/).map((r) => r.split(",").map((c) => c.trim())).filter((r) => r.some(Boolean));
  if (rows.length < 2) return base;
  const [head = [], ...body] = rows;
  const series = head.slice(1).map((name, j) => ({ name: name || `Series ${j + 1}`, values: body.map((r) => Number(r[j + 1]) || 0) }));
  return { ...base, xLabel: head[0] || base.xLabel, categories: body.map((r) => r[0] ?? ""), series };
}
