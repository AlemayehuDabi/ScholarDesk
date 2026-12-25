import * as Dialog from "@radix-ui/react-dialog";
import { useEffect } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { CommandPalette } from "@/components/CommandPalette";
import { TipProvider } from "@/components/tools";
import { cn } from "@/lib/cn";
import { useWidth } from "@/lib/width";
import { NARROW, useUi } from "@/stores/ui";
import { AstryxProviders } from "./AstryxProviders";
import { Sidebar } from "./Sidebar";

/** The app's menu over the page, on screens that keep it out of the way. Esc or a click beside it closes it. */
function MenuOver({ onKeep }: { onKeep?: () => void }) {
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
          <Sidebar onKeep={onKeep} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** The menu beside the page. The page draws its own bar (components/page.tsx), so nothing stands above it. */
export function Layout() {
  const { sidebarOpen, toggleSidebar, wide } = useUi();
  // In a narrow window the menu folds to icons by itself, whatever was chosen for wide ones.
  const narrow = useWidth() < NARROW, slim = !sidebarOpen || narrow;
  return (
    <AstryxProviders><TipProvider>
    <div className="flex h-screen bg-bg text-text">
      {/* the page keeps its place in this tree when the frame around it comes and goes, so it is never rebuilt */}
      {!wide && <Sidebar slim={slim} onFold={toggleSidebar} />}
      <main className={cn("min-w-0 flex-1", wide ? "overflow-hidden" : "overflow-y-auto")}><Outlet /></main>
      {(wide || slim) && <MenuOver onKeep={wide || narrow ? undefined : toggleSidebar} />}
      <CommandPalette />
    </div>
    </TipProvider></AstryxProviders>
  );
}
