import type { ThemeInfo } from "./ThemeThumb";
import "./create.css";

/** The colours a drawn slide needs. Built from a real theme, or one of the fixed ones below for illustrations. */
export interface SlidePalette { bg: string; text: string; title: string; accent: string; bar: "left" | "top" | "none"; block: boolean; serif: boolean }

export const PALETTES = {
  obsidian: { bg: "#14171a", text: "#e8e6e1", title: "#f4efe4", accent: "#cba85a", bar: "left", block: false, serif: true },
  modern: { bg: "#ffffff", text: "#1c1b19", title: "#0b3a6e", accent: "#0b5cad", bar: "top", block: false, serif: false },
  boldPitch: { bg: "#ffffff", text: "#0f172a", title: "#ffffff", accent: "#c2410c", bar: "none", block: true, serif: false },
} satisfies Record<string, SlidePalette>;

const SERIF = /serif|newsreader|georgia|garamond|merriweather|playfair|lora/i;
export function paletteOf(theme: ThemeInfo): SlidePalette {
  const sl = theme.slides;
  const serif = SERIF.test(theme.fonts.heading) && !/sans/i.test(theme.fonts.heading);
  return { bg: sl.bg, text: sl.text, title: sl.title, accent: sl.accent, bar: sl.titleBlock ? "none" : "left", block: sl.titleBlock, serif };
}

export type SlideSketch = { t: "title"; title: string; sub?: string } | { t: "bullets"; title: string; items: string[] };

/** A small slide drawn in a theme's colours. Decorative: hidden from screen readers, which read the label next to it. */
export function MiniSlide({ p, s, className }: { p: SlidePalette; s: SlideSketch; className?: string }) {
  const bar = p.bar === "left" ? <div className="bar-l" style={{ background: p.accent }} /> : p.bar === "top" ? <div className="bar-t" style={{ background: p.accent }} /> : null;
  let inner;
  if (s.t === "title") {
    inner = (
      <>
        {p.block && <div className="band" style={{ height: "34cqw", background: p.accent }} />}
        <div className="tc" style={p.block ? { justifyContent: "flex-start", paddingTop: "8cqw" } : undefined}>
          <div className="ct" style={{ color: p.block ? "#fff" : p.title }}>{s.title}</div>
          {!p.block && <div className="rule" style={{ color: p.title }} />}
          {s.sub && <div className="cs" style={{ color: p.text, marginTop: p.block ? "12cqw" : undefined }}>{s.sub}</div>}
        </div>
      </>
    );
  } else {
    inner = (
      <>
        {p.block && <div className="band" style={{ background: p.accent }} />}
        <div className="ttl" style={{ color: p.title }}>{s.title}</div>
        <ul className="bl" style={{ color: p.text, ["--ac" as string]: p.accent, top: p.block ? "25cqw" : undefined }}>{s.items.map((x, i) => <li key={i}>{x}</li>)}</ul>
      </>
    );
  }
  return (
    <span className={`sd-sl ${className ?? ""}`} aria-hidden>
      <span className="sd-s" style={{ background: p.bg, fontFamily: p.serif ? "var(--font-reading)" : "var(--font-body)" }} dir="auto">{bar}{inner}</span>
    </span>
  );
}

const L = (...w: string[]) => w.map((x, i) => <i key={i} className={x} />);
const bars = (
  <svg className="ch" viewBox="0 0 100 34"><g fill="#1f3d35"><rect x="4" y="18" width="12" height="16" /><rect x="22" y="10" width="12" height="24" /><rect x="40" y="4" width="12" height="30" /></g><g fill="#b48a3a"><rect x="58" y="14" width="12" height="20" /><rect x="76" y="22" width="12" height="12" /></g></svg>
);
const curve = (
  <svg className="ch" viewBox="0 0 100 34"><path d="M4 30 L4 4 M4 30 L96 30" stroke="#9aa39e" strokeWidth="1" fill="none" /><path d="M8 27 C 30 24, 50 14, 92 6" stroke="#1f3d35" strokeWidth="2" fill="none" /><g fill="#b48a3a"><circle cx="18" cy="25.5" r="2" /><circle cx="50" cy="15.5" r="2" /><circle cx="86" cy="7.5" r="2" /></g></svg>
);

/** A small page with a real title: a report with a chart, a lab report with its table and curve, or plain text. The rest
 *  is drawn as lines, so it needs no words. */
export function MiniPage({ v, title }: { v: "report" | "lab" | "text"; title: string }) {
  const h = <div className="h" dir="auto">{title}</div>;
  return (
    <span className="sd-leaf" aria-hidden>
      <span className="sd-pg">
        {v === "report" ? <>{h}{L("k")}<div className="sh" />{L("", "w9", "", "w6")}{bars}<div className="sh" />{L("", "w8")}</>
          : v === "lab" ? <>{h}<div className="sh" /><div className="tbl">{L("", "", "", "w6", "w6", "w6", "w8", "w8", "w8")}</div>{curve}{L("", "w6")}</>
          : <><div className="h c" dir="auto">{title}</div>{L("ind", "", "", "", "w8", "ind", "", "", "w9", "", "w6")}</>}
      </span>
    </span>
  );
}
