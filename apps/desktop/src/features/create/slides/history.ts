import { FileText, Images, LayoutTemplate, ListTree, Palette, PenLine, Plus, Redo2, RotateCcw, SlidersHorizontal, Sparkles, SpellCheck, StickyNote, Table, Trash2, ArrowUpDown, BarChart3, Undo2, type LucideIcon } from "lucide-react";
import type { VersionInfo } from "../hooks";

type T = (key: string, values?: Record<string, unknown>) => string;

/** One line of the history: a change, or several small ones made right after each other. Newest version first. */
export interface Entry { versions: VersionInfo[]; at: number[] }

const TOGETHER_MS = 10 * 60_000;
const what = (v: VersionInfo) => v.change?.what ?? "nothing";
const byAi = (v: VersionInfo) => v.author.startsWith("ai:");

/** Versions with the same subject, one after another, read as one change. Null: always a line of its own. */
function subject(v: VersionInfo): string | null {
  if (v.kind === "undo" || v.kind === "redo") return "undo";
  if (v.kind !== "edit") return null;
  if (byAi(v)) return v.author === "ai:write" || v.author === "ai:proofread" ? v.author : null;
  const w = what(v);
  return ["edited", "notes", "title", "settings"].includes(w) ? `${w}:${(v.change?.at ?? []).join()}` : null;
}

export function entries(list: VersionInfo[]): Entry[] {
  const out: Entry[] = [];
  for (const v of list) {
    if (v.branch !== "main") continue;
    const e = out.at(-1), next = e?.versions.at(-1), s = subject(v);
    if (e && next && s !== null && s === subject(next) && Date.parse(next.created_at) - Date.parse(v.created_at) <= TOGETHER_MS) {
      e.versions.push(v);
      e.at = [...new Set([...e.at, ...(v.change?.at ?? [])])].sort((a, b) => a - b);
    } else out.push({ versions: [v], at: v.change?.at ?? [] });
  }
  return out;
}

export const clock = (iso: string, language: string) => new Intl.DateTimeFormat(language, { timeStyle: "short" }).format(new Date(iso));
const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
/** "Today", "Yesterday", or the date. */
export function day(iso: string, language: string, now = new Date()): string {
  const d = new Date(iso), ago = Math.round((midnight(now) - midnight(d)) / 86_400_000);
  const s = ago < 2 ? new Intl.RelativeTimeFormat(language, { numeric: "auto" }).format(-ago || 0, "day") : new Intl.DateTimeFormat(language, { dateStyle: "medium" }).format(d);
  return s.charAt(0).toLocaleUpperCase(language) + s.slice(1);
}
/** The time, with the date when it was not today. */
export const moment = (iso: string, language: string) => (midnight(new Date(iso)) === midnight(new Date()) ? clock(iso, language) : new Intl.DateTimeFormat(language, { dateStyle: "medium", timeStyle: "short" }).format(new Date(iso)));

export const who = (v: VersionInfo, t: T) => (byAi(v) ? t("studio.assistant") : v.author === "user" ? t("history.author.user") : v.author);

/** What happened, in words, with its icon. */
export function say(e: Entry, t: T, language: string, all: VersionInfo[]): { icon: LucideIcon; text: string } {
  const v = e.versions[0]!, n = e.at[0], count = e.at.length, w = what(v), name = v.change?.name ?? "";
  const done = (key: string, icon: LucideIcon) => ({ icon, text: count === 1 ? t(`history.did.${key}`, { n, name }) : t(`history.did.${key}Many`, { count }) });
  const plain = (key: string, icon: LucideIcon, values = {}) => ({ icon, text: t(`history.did.${key}`, values) });
  if (v.kind === "create") return plain("created", FileText);
  if (v.kind === "undo") return { icon: Undo2, text: t("history.kind.undo") };
  if (v.kind === "redo") return { icon: Redo2, text: t("history.kind.redo") };
  if (v.kind === "merge") return { icon: RotateCcw, text: t("history.kind.merge") };
  if (v.kind === "revert") { const to = all.find((x) => x.version === v.back_to); return to ? plain("back", RotateCcw, { when: moment(to.created_at, language) }) : { icon: RotateCcw, text: t("history.kind.revert") }; }
  if (v.author === "ai:outline") return plain("planned", ListTree);
  if (v.author === "ai:write") return count ? plain("written", Sparkles, { count }) : plain("other", Sparkles);
  if (v.author === "ai:proofread") return plain("spelling", SpellCheck);
  if (v.author === "ai:refine" && count) return done("rewritten", Sparkles);
  switch (w) {
    case "edited": return done("edited", PenLine);
    case "notes": return done("notes", StickyNote);
    case "added": return done("added", Plus);
    case "removed": return done("removed", Trash2);
    case "moved": return done("moved", ArrowUpDown);
    case "layout": return count === 1 ? { icon: LayoutTemplate, text: t("history.did.layout", { n, name: t(`layouts.${name}`, { defaultValue: name }) }) } : done("layout", LayoutTemplate);
    case "chart": return done("chart", BarChart3);
    case "table": return done("table", Table);
    case "picture": return done("picture", Images);
    case "theme": return plain("theme", Palette, { name: t(`export.themes.${name}`, { defaultValue: name }) });
    case "title": return plain("renamed", PenLine);
    case "settings": return plain("settings", SlidersHorizontal);
    default: return plain("other", PenLine);
  }
}
