import { Command } from "cmdk";
import { useEffect, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { COMMANDS, type Command as Cmd } from "@/lib/commands";
import { useUi } from "@/stores/ui";

/** Ctrl/Cmd+K palette. Lists whatever is in the COMMANDS registry; features add their own. */
export function CommandPalette() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { paletteOpen, setPaletteOpen } = useUi();
  const commands = useSyncExternalStore(COMMANDS.subscribe, COMMANDS.all);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        useUi.getState().setPaletteOpen(!useUi.getState().paletteOpen);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const groups = new Map<string, Cmd[]>();
  for (const c of commands) groups.set(c.groupKey, [...(groups.get(c.groupKey) ?? []), c]);

  const run = (c: Cmd) => {
    setPaletteOpen(false);
    void c.run({ navigate, t: (k) => t(k) });
  };

  return (
    <Command.Dialog open={paletteOpen} onOpenChange={setPaletteOpen} label={t("palette.title")} className="fixed left-1/2 top-24 z-50 w-[min(560px,92vw)] -translate-x-1/2 overflow-hidden rounded-xl border border-border bg-surface text-text shadow-2xl">
      <Command.Input placeholder={t("palette.placeholder")} className="w-full border-b border-border bg-transparent px-4 py-3 text-sm outline-none" />
      <Command.List className="max-h-80 overflow-y-auto p-2">
        <Command.Empty className="p-4 text-center text-sm text-muted">{t("palette.empty")}</Command.Empty>
        {[...groups.entries()].map(([groupKey, items]) => (
          <Command.Group key={groupKey} heading={t(groupKey)} className="text-xs text-muted [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1">
            {items.map((c) => (
              <Command.Item key={c.id} value={`${t(c.labelKey)} ${(c.keywords ?? []).join(" ")}`} onSelect={() => run(c)} className="flex cursor-pointer items-center justify-between rounded-md px-3 py-2 text-sm text-text aria-selected:bg-surface-2">
                <span>{t(c.labelKey)}</span>
                {c.shortcut && <kbd className="rounded border border-border px-1 text-xs text-muted">{c.shortcut}</kbd>}
              </Command.Item>
            ))}
          </Command.Group>
        ))}
      </Command.List>
    </Command.Dialog>
  );
}
