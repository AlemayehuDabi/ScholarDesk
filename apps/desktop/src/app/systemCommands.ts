import { COMMANDS } from "@/lib/commands";
import { LANGUAGES, setLanguage, type Language } from "@/lib/i18n";
import { useUi } from "@/stores/ui";

const NAMES: Record<Language, string> = { en: "English", fr: "Français", ar: "العربية" };

/** App-wide palette commands that do not belong to a single feature. Safe to call once. */
let registered = false;
export function registerSystemCommands(): void {
  if (registered) return;
  registered = true;
  COMMANDS.register({
    id: "view.theme", order: 200, labelKey: "palette.toggleTheme", groupKey: "palette.groups.view", keywords: ["dark", "light"],
    run: () => { const ui = useUi.getState(); ui.setTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark"); },
  });
  COMMANDS.register({ id: "view.sidebar", order: 201, labelKey: "palette.toggleSidebar", groupKey: "palette.groups.view", run: () => useUi.getState().toggleSidebar() });
  COMMANDS.register({ id: "view.panel", order: 202, labelKey: "palette.toggleRightPanel", groupKey: "palette.groups.view", run: () => useUi.getState().toggleRightPanel() });
  for (const l of LANGUAGES) {
    COMMANDS.register({
      id: `lang.${l}`, order: 300, labelKey: `palette.lang.${l}`, groupKey: "palette.groups.language", keywords: [NAMES[l]],
      run: () => { useUi.getState().setLanguage(l); void setLanguage(l); },
    });
  }
}
