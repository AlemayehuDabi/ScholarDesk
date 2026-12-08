import { Cpu, FileText, GraduationCap, Home, Library, Microscope, PanelLeft, PanelRight, Settings, Sparkles, MessageSquare, BookOpen } from "lucide-react";
import { NavLink, Outlet } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { StatusPill } from "@/components/StatusPill";
import { cn } from "@/lib/cn";
import { useUi } from "@/stores/ui";

export const NAV = [
  { to: "/", key: "nav.home", icon: Home, end: true },
  { to: "/chat", key: "nav.chat", icon: MessageSquare },
  { to: "/create", key: "nav.create", icon: Sparkles },
  { to: "/study", key: "nav.study", icon: GraduationCap },
  { to: "/library", key: "nav.library", icon: Library },
  { to: "/research", key: "nav.research", icon: Microscope },
  { to: "/models", key: "nav.models", icon: Cpu },
  { to: "/packs", key: "nav.packs", icon: BookOpen },
  { to: "/settings", key: "nav.settings", icon: Settings },
] as const;

export function Layout() {
  const { t } = useTranslation();
  const { sidebarOpen, rightPanelOpen, toggleSidebar, toggleRightPanel, setPaletteOpen } = useUi();
  return (
    <div className="flex h-screen flex-col bg-bg text-text">
      <header className="flex h-12 shrink-0 items-center gap-3 border-b border-border bg-surface px-3">
        <button
          type="button" onClick={toggleSidebar} className="rounded p-1.5 hover:bg-surface-2"
          aria-label={sidebarOpen ? t("actions.collapse") : t("actions.expand")} aria-pressed={sidebarOpen}
        >
          <PanelLeft className="size-4 rtl:scale-x-[-1]" />
        </button>
        <FileText className="size-4 text-accent" aria-hidden />
        <span className="font-semibold">{t("app.name")}</span>
        <button
          type="button" onClick={() => setPaletteOpen(true)}
          className="ms-4 flex min-w-64 items-center justify-between rounded-md border border-border bg-bg px-3 py-1 text-sm text-muted hover:bg-surface-2"
        >
          <span>{t("actions.commandPalette")}</span>
          <kbd className="rounded border border-border px-1 text-xs">Ctrl K</kbd>
        </button>
        <div className="ms-auto flex items-center gap-3">
          <StatusPill />
          <button
            type="button" onClick={toggleRightPanel} className="rounded p-1.5 hover:bg-surface-2"
            aria-label={rightPanelOpen ? t("actions.collapse") : t("actions.expand")} aria-pressed={rightPanelOpen}
          >
            <PanelRight className="size-4 rtl:scale-x-[-1]" />
          </button>
        </div>
      </header>
      <div className="flex min-h-0 flex-1">
        {sidebarOpen && (
          <nav aria-label="Main" className="w-56 shrink-0 overflow-y-auto border-e border-border bg-surface p-2">
            <ul className="space-y-0.5">
              {NAV.map(({ to, key, icon: Icon, ...rest }) => (
                <li key={to}>
                  <NavLink
                    to={to} end={"end" in rest}
                    className={({ isActive }) =>
                      cn("flex items-center gap-2.5 rounded-md px-3 py-2 text-sm hover:bg-surface-2",
                        isActive && "bg-surface-2 font-medium text-accent")
                    }
                  >
                    <Icon className="size-4" aria-hidden />
                    {t(key)}
                  </NavLink>
                </li>
              ))}
            </ul>
          </nav>
        )}
        <main className="min-w-0 flex-1 overflow-y-auto"><Outlet /></main>
        {rightPanelOpen && <aside id="right-panel" className="w-80 shrink-0 overflow-y-auto border-s border-border bg-surface" />}
      </div>
    </div>
  );
}
