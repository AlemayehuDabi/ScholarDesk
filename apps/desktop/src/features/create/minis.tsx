import type { CSSProperties } from "react";
import type { DocKind } from "@/lib/document";
import type { ThemeInfo } from "./ThemeThumb";
import "./create.css";

/** The colours a drawn slide needs. Built from a real theme, or one of the fixed ones below for illustrations. */
export interface SlidePalette { bg: string; text: string; title: string; accent: string; bar: "left" | "top" | "none"; block: boolean; serif: boolean }

export const PALETTES = {
  obsidian: { bg: "#14171a", text: "#e8e6e1", title: "#f4efe4", accent: "#cba85a", bar: "left", block: false, serif: true },
  modern: { bg: "#ffffff", text: "#1c1b19", title: "#0b3a6e", accent: "#0b5cad", bar: "top", block: false, serif: false },
  editorial: { bg: "#fbf7ef", text: "#26211c", title: "#1a1612", accent: "#b8341a", bar: "top", block: false, serif: true },
  boldPitch: { bg: "#ffffff", text: "#0f172a", title: "#ffffff", accent: "#c2410c", bar: "none", block: true, serif: false },
} satisfies Record<string, SlidePalette>;

const SERIF = /serif|newsreader|georgia|garamond|merriweather|playfair|lora/i;
export function paletteOf(theme: ThemeInfo | undefined): SlidePalette {
  if (!theme) return PALETTES.obsidian;
  const sl = theme.slides;
  const serif = SERIF.test(theme.fonts.heading) && !/sans/i.test(theme.fonts.heading);
  return { bg: sl.bg, text: sl.text, title: sl.title, accent: sl.accent, bar: sl.titleBlock ? "none" : "left", block: sl.titleBlock, serif };
}

export type SlideSketch =
  | { t: "title"; title: string; sub?: string }
  | { t: "bullets"; title: string; items: string[] }
  | { t: "big"; title: string; big: string; cap: string };

/** A small slide drawn in a theme's colours. Decorative: hidden from screen readers, which read the label next to it. */
export function MiniSlide({ p, s, n = 1, total = 1, className, style }: { p: SlidePalette; s: SlideSketch; n?: number; total?: number; className?: string; style?: CSSProperties }) {
  const font = p.serif ? "var(--font-reading)" : "var(--font-body)";
  const bar = p.bar === "left" ? <div className="bar-l" style={{ background: p.accent }} /> : p.bar === "top" ? <div className="bar-t" style={{ background: p.accent }} /> : null;
  const band = p.block && s.t !== "title" ? <div className="band" style={{ background: p.accent }} /> : null;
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
  } else if (s.t === "big") {
    inner = <>{band}<div className="ttl" style={{ color: p.title }}>{s.title}</div><div className="big" style={{ color: p.accent }}>{s.big}</div><div className="cap" style={{ color: p.text }}>{s.cap}</div></>;
  } else {
    inner = (
      <>{band}<div className="ttl" style={{ color: p.title }}>{s.title}</div>
        <ul className="bl" style={{ color: p.text, ["--ac" as string]: p.accent, top: p.block ? "25cqw" : undefined }}>{s.items.map((x, i) => <li key={i}>{x}</li>)}</ul></>
    );
  }
  return (
    <span className={`sd-sl ${className ?? ""}`} style={style} aria-hidden>
      <span className="sd-s" style={{ background: p.bg, fontFamily: font }} dir="auto">{bar}{inner}<span className="pn" style={{ color: p.text }}>{n}/{total}</span></span>
    </span>
  );
}

export type PageVariant = "report" | "lab" | "thesis" | "proposal" | "essay" | "notes" | "lesson" | "cv" | "letter" | "plan" | "minutes";

/** Which drawing fits a template or a document kind. */
export const PAGE_FOR_TEMPLATE: Record<string, PageVariant> = {
  lab_report: "lab", thesis_chapter: "thesis", research_proposal: "proposal", essay: "essay", lesson_plan: "lesson", cv: "cv",
  cover_letter: "letter", business_plan: "plan", meeting_minutes: "minutes", study_notes: "notes",
};
export const PAGE_FOR_KIND: Partial<Record<DocKind, PageVariant>> = {
  report: "report", essay: "essay", cv: "cv", letter: "letter", notes: "notes", lesson_plan: "lesson", proposal: "proposal", minutes: "minutes",
};

const L = (...w: string[]) => w.map((x, i) => <i key={i} className={x} />);
const bars = (
  <svg className="ch" viewBox="0 0 100 34"><g fill="#1f3d35"><rect x="4" y="18" width="12" height="16" /><rect x="22" y="10" width="12" height="24" /><rect x="40" y="4" width="12" height="30" /></g><g fill="#b48a3a"><rect x="58" y="14" width="12" height="20" /><rect x="76" y="22" width="12" height="12" /></g></svg>
);

/** A small page in the shape of a kind of document, with a real title. The rest is drawn as lines, so it needs no text. */
export function MiniPage({ v, title, className }: { v: PageVariant; title: string; className?: string }) {
  const h = <div className="h" dir="auto">{title}</div>;
  let body;
  switch (v) {
    case "lab":
      body = <>{h}<div className="sh" /><div className="tbl">{L("", "", "", "w6", "w6", "w6", "w8", "w8", "w8")}</div>
        <svg className="ch" viewBox="0 0 100 34"><path d="M4 30 L4 4 M4 30 L96 30" stroke="#9aa39e" strokeWidth="1" fill="none" /><path d="M8 27 C 30 24, 50 14, 92 6" stroke="#1f3d35" strokeWidth="2" fill="none" /><g fill="#b48a3a"><circle cx="18" cy="25.5" r="2" /><circle cx="50" cy="15.5" r="2" /><circle cx="86" cy="7.5" r="2" /></g></svg>{L("", "w6")}</>;
      break;
    case "thesis":
      body = <>{L("k")}{h}{L("ind", "", "", "w9", "", "ind", "", "w6", "ind", "", "w8")}<div className="fn" />{L("w6")}</>;
      break;
    case "proposal":
      body = <>{h}{L("k", "", "w8")}<div className="sh" />{L("w4", "w6", "w9")}<div className="sh" />{L("", "w9", "w4")}</>;
      break;
    case "essay":
      body = <><div style={{ height: "2cqw" }} /><div className="h c" dir="auto">{title}</div>{L("ind", "", "", "", "w8", "ind", "", "", "w9", "", "w6")}</>;
      break;
    case "notes":
      body = <>{h}<div className="sh" />{L("w9", "w8")}<div className="box">{L("", "w6")}</div><div className="sh" />{L("w8", "", "w6")}<div className="sh" />{L("", "w9", "w4")}</>;
      break;
    case "lesson":
      body = <>{h}{L("k")}<div className="sh" />{[true, true, false].map((on, i) => <div key={i} className="ckl"><b className={on ? "on" : ""} /><i /></div>)}<div className="sh" />{L("w9", "", "w6")}</>;
      break;
    case "minutes":
      body = <>{h}{L("k")}<div className="sh" />{L("w9", "w6")}<div className="sh" />{[true, false, false].map((on, i) => <div key={i} className="ckl"><b className={on ? "on" : ""} /><i /></div>)}<div className="sh" />{L("w8", "w4")}</>;
      break;
    case "plan":
      body = <>{h}<div className="kpi"><span><b /></span><span><b /></span><span><b /></span></div>
        <svg className="ch" viewBox="0 0 100 30"><path d="M2 26 L20 22 L38 23 L56 15 L74 11 L98 3" stroke="#1f3d35" strokeWidth="2" fill="none" /><path d="M2 26 L20 22 L38 23 L56 15 L74 11 L98 3 L98 30 L2 30Z" fill="#1f3d35" opacity=".08" /></svg><div className="sh" />{L("", "w8", "", "w6")}</>;
      break;
    case "letter":
      body = <>{L("w4", "w4", "k")}<div style={{ height: "2cqw" }} />{L("w6", "", "", "w9", "w6", "", "w8")}<div className="sig" dir="auto">{title}</div></>;
      break;
    case "cv":
      return (
        <span className={`sd-paper ${className ?? ""}`} aria-hidden>
          <span className="sd-cvm"><span className="l"><span className="av" /><i style={{ width: "90%", height: "2.2cqw", background: "#fff" }} /><i style={{ width: "60%" }} /><i style={{ width: "80%", marginTop: "4cqw" }} /><i style={{ width: "70%" }} /><i style={{ width: "85%" }} /></span>
            <span className="r"><span className="sd-pg"><div className="h" style={{ fontSize: "7cqw" }} dir="auto">{title}</div>{L("k")}<div className="sh" />{L("", "w9", "w6")}<div className="sh" />{L("w8", "w4")}<div className="sh" />{L("w9", "w6")}</span></span></span>
        </span>
      );
    default:
      body = <>{h}{L("k")}<div className="sh" />{L("", "w9", "", "w6")}{bars}<div className="sh" />{L("", "w8")}</>;
  }
  return <span className={`sd-paper ${className ?? ""}`} aria-hidden><span className="sd-pg">{body}</span></span>;
}
