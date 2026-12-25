import { create } from "zustand";
import { useLayoutEffect } from "react";
import { persist } from "zustand/middleware";
import type { Language } from "@/lib/i18n";

export type ThemeMode = "light" | "dark" | "system";
/** The side panel of the slide editor. */
export type SlidePanel = "assistant" | "design" | "history";

/** Below this width the app's menu folds to icons. */
export const NARROW = 1100;

interface UiState {
  language: Language;
  theme: ThemeMode;
  textScale: number;
  dyslexiaFont: boolean;
  sidebarOpen: boolean;
  rightPanelOpen: boolean;
  paletteOpen: boolean;
  /** The app's own menu and header step aside (presentation screens); the lamp opens the menu over the page. */
  wide: boolean;
  menuOpen: boolean;
  slidePanel: SlidePanel | null;
  notesOpen: boolean;
  notesHeight: number;
  /** The file format chosen in the last export, by kind of document. */
  exportFormats: Record<string, string>;
  setLanguage: (l: Language) => void;
  setTheme: (t: ThemeMode) => void;
  setTextScale: (s: number) => void;
  setDyslexiaFont: (v: boolean) => void;
  toggleSidebar: () => void;
  toggleRightPanel: () => void;
  openRightPanel: () => void;
  setPaletteOpen: (v: boolean) => void;
  setWide: (v: boolean) => void;
  setMenuOpen: (v: boolean) => void;
  setSlidePanel: (p: SlidePanel | null) => void;
  setNotes: (n: { notesOpen?: boolean; notesHeight?: number }) => void;
  setExportFormat: (kind: string, format: string) => void;
}

export const useUi = create<UiState>()(
  persist(
    (set) => ({
      language: "en",
      theme: "system",
      textScale: 1,
      dyslexiaFont: false,
      sidebarOpen: true,
      rightPanelOpen: true,
      paletteOpen: false,
      wide: false,
      menuOpen: false,
      slidePanel: null,
      notesOpen: false,
      notesHeight: 96,
      exportFormats: {},
      setLanguage: (language) => set({ language }),
      setTheme: (theme) => set({ theme }),
      setTextScale: (textScale) => set({ textScale: Math.min(1.5, Math.max(0.9, textScale)) }),
      setDyslexiaFont: (dyslexiaFont) => set({ dyslexiaFont }),
      // where the menu is folded by the page or by a narrow window, it opens over the page instead
      toggleSidebar: () => set((s) => (s.wide || window.innerWidth < NARROW ? { menuOpen: !s.menuOpen } : { sidebarOpen: !s.sidebarOpen })),
      toggleRightPanel: () => set((s) => ({ rightPanelOpen: !s.rightPanelOpen })),
      openRightPanel: () => set({ rightPanelOpen: true }),
      setPaletteOpen: (paletteOpen) => set({ paletteOpen }),
      setWide: (wide) => set({ wide, menuOpen: false }),
      setMenuOpen: (menuOpen) => set({ menuOpen }),
      setSlidePanel: (slidePanel) => set({ slidePanel }),
      setNotes: (n) => set(n),
      setExportFormat: (kind, format) => set((s) => ({ exportFormats: { ...s.exportFormats, [kind]: format } })),
    }),
    {
      name: "scholardesk-ui",
      // the slide editor's Settings panel is now a menu in the assistant
      merge: (saved, now) => { const s = { ...now, ...(saved as Partial<UiState>) }; return (s.slidePanel as string) === "settings" ? { ...s, slidePanel: "assistant" as const } : s; },
      partialize: (s) => ({
        language: s.language, theme: s.theme, textScale: s.textScale, dyslexiaFont: s.dyslexiaFont,
        sidebarOpen: s.sidebarOpen, rightPanelOpen: s.rightPanelOpen,
        slidePanel: s.slidePanel, notesOpen: s.notesOpen, notesHeight: s.notesHeight, exportFormats: s.exportFormats,
      }),
    },
  ),
);

export function resolveTheme(mode: ThemeMode, prefersDark: boolean): "light" | "dark" {
  return mode === "system" ? (prefersDark ? "dark" : "light") : mode;
}

/** Push UI preferences into the DOM (theme, text scale, font). */
export function applyUiToDocument(s: Pick<UiState, "theme" | "textScale" | "dyslexiaFont">): void {
  const prefersDark = window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false;
  const root = document.documentElement;
  root.dataset.theme = resolveTheme(s.theme, prefersDark);
  root.style.setProperty("--font-scale", String(s.textScale));
  if (s.dyslexiaFont) root.dataset.font = "dyslexia";
  else delete root.dataset.font;
}

/** While this page is open the app's menu and header step aside (the lamp opens the menu). */
export function useWide(on: boolean): void {
  useLayoutEffect(() => {
    if (!on) return;
    useUi.getState().setWide(true);
    return () => useUi.getState().setWide(false);
  }, [on]);
}
