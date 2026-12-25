import { defineTheme } from "@astryxdesign/core/theme";
import { neutralTheme } from "@astryxdesign/theme-neutral";

/**
 * ScholarDesk's look for Astryx components, matching the app's own tokens in `index.css`:
 * white paper and bookcloth green in light mode, deep green and brass in dark mode,
 * IBM Plex Sans for the interface and Newsreader for headings. Values are [light, dark].
 */
export const scholardeskTheme = defineTheme({
  name: "scholardesk",
  extends: neutralTheme,
  typography: {
    body: { family: "IBM Plex Sans", fallbacks: '"IBM Plex Sans Arabic", system-ui, -apple-system, "Segoe UI", "Noto Sans", sans-serif' },
    heading: { family: "Newsreader Variable", fallbacks: '"Noto Naskh Arabic Variable", Georgia, "Times New Roman", serif' },
  },
  tokens: {
    // Newsreader reads best at its regular weight; the base theme sets headings semibold.
    "--text-heading-1-weight": "400",
    "--text-heading-2-weight": "400",
    "--text-heading-3-weight": "500",
    "--color-accent": ["#1f3d35", "#cfa757"],
    "--color-on-accent": ["#ffffff", "#17130a"],
    "--color-accent-muted": ["#e9f0ed", "#2b2618"],
    "--color-text-accent": ["#1f3d35", "#e2bf74"],
    "--color-icon-accent": ["#1f3d35", "#e2bf74"],
    "--color-background-body": ["#ffffff", "#121a17"],
    "--color-background-surface": ["#ffffff", "#18221e"],
    "--color-background-card": ["#ffffff", "#18221e"],
    "--color-background-popover": ["#ffffff", "#1c2723"],
    "--color-background-muted": ["#f3f5f2", "#0f1613"],
    "--color-border": ["#dde1db", "#27342f"],
    "--color-border-emphasized": ["#c6cdc6", "#35453f"],
    "--color-border-control": ["#c6cdc6", "#35453f"],
    "--color-text-primary": ["#18211e", "#e5ebe8"],
    "--color-text-secondary": ["#66716c", "#8f9d98"],
    "--color-icon-primary": ["#3a4541", "#c2ccc8"],
    "--color-icon-secondary": ["#66716c", "#8f9d98"],
  },
  // Brand colours that are not Astryx roles: the orb and other ScholarDesk-only moments read these.
  localTokens: {
    "--sd-brass": ["#b48a3a", "#cfa757"],
    "--sd-bookcloth": ["#1f3d35", "#2f5349"],
  },
});
