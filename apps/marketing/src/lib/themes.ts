import type { Dictionary } from "@/i18n/dictionary";

/** The ten document themes that ship with the app, in the order they are presented. */
export const THEMES = [
  "academic",
  "editorial",
  "classic-report",
  "modern",
  "minimal",
  "bold-pitch",
  "obsidian",
  "dark-slides",
  "teacher",
  "resume",
] as const satisfies readonly (keyof Dictionary["themes"])[];

export type ThemeId = (typeof THEMES)[number];

/** Page, heading, accent and the first two chart colours from each theme's `theme.json`. */
export const THEME_COLORS: Record<ThemeId, readonly string[]> = {
  academic: ["#ffffff", "#1c1b19", "#1f3a5f", "#d95f02", "#1b9e77"],
  editorial: ["#fbf7ef", "#1a1612", "#b8341a", "#1d3b34", "#c99a2e"],
  "classic-report": ["#ffffff", "#4a1010", "#7a1f1f", "#1f3a5f", "#2b6e3f"],
  modern: ["#ffffff", "#0b3a6e", "#0b5cad", "#e8590c", "#2f9e44"],
  minimal: ["#ffffff", "#111111", "#333333", "#f58518", "#54a24b"],
  "bold-pitch": ["#ffffff", "#9a3412", "#c2410c", "#0f172a", "#0d9488"],
  obsidian: ["#14171a", "#f4efe4", "#cba85a", "#7fb2a5", "#c97b63"],
  "dark-slides": ["#0f172a", "#ffffff", "#60a5fa", "#fbbf24", "#34d399"],
  teacher: ["#ffffff", "#1b5e20", "#26793a", "#e8590c", "#1c7ed6"],
  resume: ["#ffffff", "#1c2b6b", "#364fc7", "#d95f02", "#1b9e77"],
};

export const PAGE_SIZE = { width: 992, height: 1403 };
export const SLIDE_SIZE = { width: 960, height: 540 };

type ThemeImage = "page-behind" | "page-front" | "slide-title" | "slide-chart";

export function themeImage(theme: ThemeId, image: ThemeImage): string {
  return `/img/themes/${theme}/${image}.webp`;
}
