import { Command } from "cmdk";
import { Search } from "lucide-react";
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
    <Command.Dialog
      open={paletteOpen} onOpenChange={setPaletteOpen} label={t("palette.title")}
      overlayClassName="fixed inset-0 z-50 bg-[#0e1a16]/45 backdrop-blur-[2px]"
      className="sd-rise fixed left-1/2 top-[12vh] z-50 w-[min(620px,92vw)] -translate-x-1/2 overflow-hidden rounded-2xl bg-surface text-text shadow-float"
    >
      <div className="flex items-center gap-3 border-b border-border ps-[18px] pe-4">
        <Search className="size-4 shrink-0 text-muted" aria-hidden />
        <Command.Input placeholder={t("palette.placeholder")} className="sd-bare h-[54px] w-full bg-transparent text-[17px] shadow-none placeholder:text-muted focus:shadow-none" />
        <kbd className="rounded border border-b-2 border-border px-1.5 py-[3px] text-[11px] leading-none text-muted">Esc</kbd>
      </div>
      <Command.List className="max-h-[380px] overflow-y-auto p-2">
        <Command.Empty className="p-4 text-center text-sm text-muted">{t("palette.empty")}</Command.Empty>
        {[...groups.entries()].map(([groupKey, items]) => (
          <Command.Group key={groupKey} heading={t(groupKey)} className="[&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:pt-2.5 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:text-muted">
            {items.map((c) => (
              <Command.Item key={c.id} value={`${t(c.labelKey)} ${(c.keywords ?? []).join(" ")}`} onSelect={() => run(c)} className="flex cursor-pointer items-center justify-between rounded-lg px-2.5 py-2 text-[15px] text-text aria-selected:bg-surface-2">
                <span>{t(c.labelKey)}</span>
                {c.shortcut && <kbd className="rounded border border-b-2 border-border px-1.5 py-[3px] text-[11px] leading-none text-muted">{c.shortcut}</kbd>}
              </Command.Item>
            ))}
          </Command.Group>
        ))}
      </Command.List>
    </Command.Dialog>
  );
}
