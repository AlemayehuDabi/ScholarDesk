import * as Dialog from "@radix-ui/react-dialog";
import { Command, defaultFilter } from "cmdk";
import { Check, CornerDownLeft, Plus, Search, type LucideIcon } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate } from "react-router-dom";
import type { PaletteCommand } from "@/app/systemCommands";
import { FEATURES } from "@/features/registry";
import { COMMANDS } from "@/lib/commands";
import { useUi } from "@/stores/ui";
import { shortcut } from "./tools";

const ICONS: Record<string, LucideIcon> = { "chat.new": Plus };
/** A command's icon: its own, or the one of the page it goes to. */
const iconOf = (c: PaletteCommand) => c.icon ?? ICONS[c.id] ?? FEATURES.all().find((f) => c.id === `go.${f.id}`)?.nav?.icon;
/** "Ctrl+Shift+N" as `shortcut` reads it. */
const keysOf = (c: PaletteCommand) => c.shortcut?.toLowerCase().replace("ctrl", "mod");
/** Every typed word is in the text, whatever its accents. Only Latin accents and Arabic vowel signs are left out: the
 *  marks of other scripts are letters. */
const plain = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f\u064b-\u065f]/g, "").toLowerCase();
const has = (text: string, typed: string) => plain(typed).split(/\s+/).every((word) => plain(text).includes(word));
const kbd = "shrink-0 rounded border border-border px-1.5 py-[3px] text-[0.75rem] leading-none text-muted";

/** Ctrl/Cmd+K: finds a page or an action. It lists whatever is in the COMMANDS registry; features add their own.
 *  The shortcuts it prints work everywhere. */
export function CommandPalette() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { paletteOpen, setPaletteOpen } = useUi();
  const commands = useSyncExternalStore(COMMANDS.subscribe, COMMANDS.all) as PaletteCommand[];
  const [query, setQuery] = useState("");
  const cameFrom = useRef<HTMLElement | null>(null);

  const run = (c: PaletteCommand) => {
    setPaletteOpen(false);
    void c.run({ navigate, t: (k) => t(k) });
  };
  const latest = useRef(run);
  latest.current = run;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.repeat || e.defaultPrevented) return;
      const key = e.key.toLowerCase();
      if (key === "k") {
        e.preventDefault();
        useUi.getState().setPaletteOpen(!useUi.getState().paletteOpen);
        return;
      }
      // a window that asks for an answer is not left behind by a shortcut
      if (document.querySelector('[aria-modal="true"]')) return;
      const pressed = ["mod", e.shiftKey && "shift", e.altKey && "alt", key].filter(Boolean).join("+");
      const c = (COMMANDS.all() as PaletteCommand[]).find((x) => keysOf(x) === pressed);
      if (c) { e.preventDefault(); latest.current(c); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  useEffect(() => { if (!paletteOpen) setQuery(""); }, [paletteOpen]);

  const listed = commands.filter((c) => !c.when || c.when(pathname));
  const groups = new Map<string, PaletteCommand[]>();
  for (const c of listed) groups.set(c.groupKey, [...(groups.get(c.groupKey) ?? []), c]);
  const textOf = (c: PaletteCommand) => `${t(c.labelKey)} ${(c.keywords ?? []).join(" ")}`;
  // Loose matching (letters in order) only when no command has the words themselves: it would put "Research" before
  // the side panel for "panel", and the groups do not move.
  const exact = listed.some((c) => has(textOf(c), query));

  return (
    <Dialog.Root open={paletteOpen} onOpenChange={setPaletteOpen}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-[#0e1a16]/45 backdrop-blur-[2px]" />
        <Dialog.Content
          aria-describedby={undefined}
          onOpenAutoFocus={() => { cameFrom.current = document.activeElement as HTMLElement | null; }}
          // Back to where one was; not under the menu a command has just opened. The search button of that menu is gone: its lamp.
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            if (useUi.getState().menuOpen) return;
            const to = cameFrom.current;
            (to?.isConnected && to !== document.body ? to : document.getElementById("app-menu"))?.focus({ preventScroll: true });
          }}
          className="sd-rise fixed inset-x-0 top-[10vh] z-50 mx-auto w-[min(620px,92vw)] overflow-hidden rounded-2xl bg-surface text-text shadow-float outline-none"
        >
          <Dialog.Title className="sr-only">{t("palette.title")}</Dialog.Title>
          <Command label={t("palette.title")} filter={(value, typed) => (exact ? Number(has(value, typed)) : defaultFilter(value, typed))}>
            <div className="flex items-center gap-3 border-b border-border ps-[18px] pe-4">
              <Search className="size-4 shrink-0 text-muted" aria-hidden />
              <Command.Input value={query} onValueChange={setQuery} placeholder={t("palette.placeholder")} className="sd-bare h-[52px] min-w-0 flex-1 border-0 bg-transparent text-[1rem] shadow-none outline-none placeholder:text-muted focus:shadow-none" />
              <kbd dir="ltr" className={kbd}>Esc</kbd>
            </div>
            <Command.List label={t("palette.title")} className="max-h-[min(440px,72vh)] overflow-y-auto p-2 pt-0">
              <Command.Empty className="px-4 py-9 text-center">
                <p className="text-[0.875rem] leading-5 [overflow-wrap:anywhere]">{t("palette.empty", { query })}</p>
                <p className="mx-auto mt-1 max-w-[44ch] text-[0.8125rem] leading-[1.1875rem] text-muted">{t("palette.emptyHint")}</p>
              </Command.Empty>
              {[...groups.entries()].map(([groupKey, items]) => (
                <Command.Group key={groupKey} heading={t(groupKey)} className="[&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:pt-3 [&_[cmdk-group-heading]]:text-[0.78125rem] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted">
                  {items.map((c) => {
                    const Icon = iconOf(c), keys = keysOf(c), current = c.id === `lang.${i18n.language}`;
                    return (
                      <Command.Item
                        key={c.id} value={textOf(c)} onSelect={() => run(c)}
                        className="group relative flex min-h-9 cursor-pointer scroll-my-2 items-center gap-3 rounded-tool px-2.5 py-1.5 text-[0.875rem] leading-5 aria-selected:bg-accent-wash aria-selected:text-accent-wash-ink aria-selected:before:absolute aria-selected:before:inset-y-2 aria-selected:before:start-0 aria-selected:before:w-[3px] aria-selected:before:rounded-full aria-selected:before:bg-brass"
                      >
                        {Icon ? <Icon aria-hidden className="size-4 shrink-0 text-muted group-aria-selected:text-accent-wash-ink" /> : <span aria-hidden className="size-4 shrink-0" />}
                        <span className="min-w-0 flex-1 truncate">{t(c.labelKey)}</span>
                        {current && <span className="flex shrink-0 items-center gap-1 text-[0.78125rem] text-muted"><Check aria-hidden className="size-3.5" />{t("palette.current")}</span>}
                        {keys && <kbd dir="ltr" className={kbd}>{shortcut(keys)}</kbd>}
                        <CornerDownLeft aria-hidden className="invisible size-3.5 shrink-0 text-muted group-aria-selected:visible rtl:scale-x-[-1]" />
                      </Command.Item>
                    );
                  })}
                </Command.Group>
              ))}
            </Command.List>
          </Command>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
