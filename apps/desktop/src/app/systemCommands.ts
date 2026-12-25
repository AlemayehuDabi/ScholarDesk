import { Moon, PanelLeft, PanelRight, Sun, type LucideIcon } from "lucide-react";
import { COMMANDS, type Command } from "@/lib/commands";
import { LANGUAGE_NAMES, LANGUAGES, setLanguage } from "@/lib/i18n";
import { NARROW, useUi } from "@/stores/ui";

/** What the palette can also show for a command: its icon, and where it has an effect (nowhere else is it listed). */
export type PaletteCommand = Command & { icon?: LucideIcon; when?: (pathname: string) => boolean };

const dark = () => document.documentElement.dataset.theme === "dark";
/** The menu opens over the page where the page or a narrow window has folded it. */
const over = () => useUi.getState().wide || window.innerWidth < NARROW;

// The names are getters: they say what choosing the command will do now.
const theme: PaletteCommand = {
  id: "view.theme", order: 200, groupKey: "palette.groups.view", keywords: ["dark", "light", "theme"],
  get labelKey() { return dark() ? "palette.lightTheme" : "palette.darkTheme"; },
  get icon() { return dark() ? Sun : Moon; },
  run: () => useUi.getState().setTheme(dark() ? "light" : "dark"),
};
const menu: PaletteCommand = {
  id: "view.sidebar", order: 201, groupKey: "palette.groups.view", keywords: ["sidebar", "menu"], icon: PanelLeft,
  get labelKey() { return over() ? "palette.openMenu" : useUi.getState().sidebarOpen ? "nav.collapse" : "nav.expand"; },
  run: () => useUi.getState().toggleSidebar(),
};
const panel: PaletteCommand = {
  id: "view.panel", order: 202, labelKey: "palette.toggleRightPanel", groupKey: "palette.groups.view", icon: PanelRight,
  when: (pathname) => pathname.startsWith("/reader/"), // the reader is the page that has this panel
  run: () => useUi.getState().toggleRightPanel(),
};

/** App-wide palette commands that do not belong to a single feature. Safe to call once. */
let registered = false;
export function registerSystemCommands(): void {
  if (registered) return;
  registered = true;
  for (const c of [theme, menu, panel]) COMMANDS.register(c);
  for (const l of LANGUAGES) {
    COMMANDS.register({
      id: `lang.${l}`, order: 300, labelKey: `palette.lang.${l}`, groupKey: "palette.groups.language", keywords: [LANGUAGE_NAMES[l] ?? l],
      run: () => { useUi.getState().setLanguage(l); void setLanguage(l); },
    });
  }
}
