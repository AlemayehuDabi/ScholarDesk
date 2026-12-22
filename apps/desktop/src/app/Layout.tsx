import * as Dialog from "@radix-ui/react-dialog";
import { PanelLeft, PanelRight, Search } from "lucide-react";
import { useEffect } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { CommandPalette } from "@/components/CommandPalette";
import { StatusPill } from "@/components/StatusPill";
import { TipProvider } from "@/components/tools";
import { cn } from "@/lib/cn";
import { useUi } from "@/stores/ui";
import { AstryxProviders } from "./AstryxProviders";
import { Sidebar } from "./Sidebar";

const iconButton = "inline-grid size-9 place-items-center rounded-lg text-text-2 hover:bg-surface-2 hover:text-text aria-pressed:bg-surface-2 aria-pressed:text-text";

/** The app's menu over the page, on screens that keep it out of the way. Esc or a click beside it closes it. */
function MenuOver() {
  const { t } = useTranslation();
  const { menuOpen, setMenuOpen } = useUi();
  const { pathname } = useLocation();
  useEffect(() => { setMenuOpen(false); }, [pathname, setMenuOpen]);
  return (
    <Dialog.Root open={menuOpen} onOpenChange={setMenuOpen}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-[#0e1a16]/35" />
        {/* a search opened from the menu takes over from it */}
        <Dialog.Content aria-describedby={undefined} onCloseAutoFocus={(e) => { e.preventDefault(); document.getElementById("app-menu")?.focus(); }} onClick={(e) => { if ((e.target as HTMLElement).closest("a, button:not([aria-expanded])")) setMenuOpen(false); }} className="sd-menu-over fixed inset-y-0 start-0 z-40 shadow-float outline-none">
          <Dialog.Title className="sr-only">{t("nav.menu")}</Dialog.Title>
          <Sidebar />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function Layout() {
  const { t } = useTranslation();
  const { sidebarOpen, rightPanelOpen, toggleSidebar, toggleRightPanel, setPaletteOpen, wide } = useUi();
  // Inside a Create workspace (a new piece of work or an open one) the sidebar folds to icons.
  const workspace = /^\/create\/.+/.test(useLocation().pathname);
  return (
    <AstryxProviders><TipProvider>
    <div className="flex h-screen bg-bg text-text">
      {/* the page keeps its place in this tree when the frame around it comes and goes, so it is never rebuilt */}
      {!wide && sidebarOpen && <Sidebar slim={workspace} />}
      <div className="flex min-w-0 flex-1 flex-col">
        {!wide && <header className="flex h-[52px] shrink-0 items-center gap-3 border-b border-border bg-bg ps-4 pe-5">
          <button
            type="button" onClick={toggleSidebar} className={iconButton}
            aria-label={sidebarOpen ? t("actions.collapse") : t("actions.expand")} aria-pressed={sidebarOpen}
          >
            <PanelLeft className="size-4 rtl:scale-x-[-1]" />
          </button>
          {/* The sidebar carries the search box; it moves up here only while the sidebar is hidden. */}
          {!sidebarOpen && <button
            type="button" onClick={() => setPaletteOpen(true)}
            className="flex h-[34px] w-[340px] max-w-full items-center gap-2.5 rounded-lg border border-border bg-surface ps-3 pe-2 text-sm text-muted transition-colors hover:border-border-strong"
          >
            <Search className="size-4 shrink-0" aria-hidden />
            <span className="truncate">{t("actions.commandPalette")}</span>
            <kbd className="ms-auto rounded border border-b-2 border-border bg-surface px-1.5 py-[3px] text-[11px] leading-none text-muted">Ctrl K</kbd>
          </button>}
          <div className="ms-auto flex items-center gap-3">
            {!sidebarOpen && <StatusPill className="flex-row items-center gap-3" />}
            <button
              type="button" onClick={toggleRightPanel} className={iconButton}
              aria-label={rightPanelOpen ? t("actions.collapse") : t("actions.expand")} aria-pressed={rightPanelOpen}
            >
              <PanelRight className="size-4 rtl:scale-x-[-1]" />
            </button>
          </div>
        </header>}
        <div className="flex min-h-0 flex-1">
          <main className={cn("min-w-0 flex-1", wide ? "overflow-hidden" : "overflow-y-auto")}><Outlet /></main>
          {!wide && rightPanelOpen && <aside id="right-panel" className="w-[360px] shrink-0 overflow-y-auto border-s border-border bg-surface empty:hidden" />}
        </div>
      </div>
      {wide && <MenuOver />}
      <CommandPalette />
    </div>
    </TipProvider></AstryxProviders>
  );
}
