import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { Language } from "@/lib/i18n";

export type ThemeMode = "light" | "dark" | "system";

interface UiState {
  language: Language;
  theme: ThemeMode;
  textScale: number;
  dyslexiaFont: boolean;
  sidebarOpen: boolean;
  rightPanelOpen: boolean;
  paletteOpen: boolean;
  setLanguage: (l: Language) => void;
  setTheme: (t: ThemeMode) => void;
  setTextScale: (s: number) => void;
  setDyslexiaFont: (v: boolean) => void;
  toggleSidebar: () => void;
  toggleRightPanel: () => void;
  openRightPanel: () => void;
  setPaletteOpen: (v: boolean) => void;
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
      setLanguage: (language) => set({ language }),
      setTheme: (theme) => set({ theme }),
      setTextScale: (textScale) => set({ textScale: Math.min(1.5, Math.max(0.9, textScale)) }),
      setDyslexiaFont: (dyslexiaFont) => set({ dyslexiaFont }),
      toggleSidebar: () => set((s) => ({ sidebarOpen: !s.sidebarOpen })),
      toggleRightPanel: () => set((s) => ({ rightPanelOpen: !s.rightPanelOpen })),
      openRightPanel: () => set({ rightPanelOpen: true }),
      setPaletteOpen: (paletteOpen) => set({ paletteOpen }),
    }),
    {
      name: "scholardesk-ui",
      partialize: (s) => ({
        language: s.language, theme: s.theme, textScale: s.textScale, dyslexiaFont: s.dyslexiaFont,
        sidebarOpen: s.sidebarOpen, rightPanelOpen: s.rightPanelOpen,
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
