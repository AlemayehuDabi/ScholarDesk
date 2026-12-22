import { ArrowLeft } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { BrandMark } from "@/components/BrandMark";
import { Tip } from "@/components/tools";
import { useUi } from "@/stores/ui";

/** The lamp: opens the app's menu over the page. */
export function Lamp() {
  const { t } = useTranslation();
  const { menuOpen, setMenuOpen } = useUi();
  return (
    <Tip label={t("nav.menu")}>
      <button id="app-menu" type="button" aria-label={t("nav.menu")} aria-haspopup="dialog" aria-expanded={menuOpen} onClick={() => setMenuOpen(true)} className="grid size-9 place-items-center rounded-tool text-accent hover:bg-fill">
        <BrandMark className="size-[22px]" />
      </button>
    </Tip>
  );
}

/** The one bar of a presentation: the lamp, the way back, then what the page puts in it. */
export function TopBar({ children }: { children?: ReactNode }) {
  const { t } = useTranslation("create");
  return (
    <header className="flex h-bar shrink-0 items-center gap-1 border-b border-border bg-surface pe-3 ps-2">
      <Lamp />
      <Tip label={t("studio.back")}>
        <Link to="/create" aria-label={t("studio.back")} className="inline-flex h-tool items-center gap-1 rounded-tool px-2 text-[13px] text-muted hover:bg-fill hover:text-text">
          <ArrowLeft className="size-4 rtl:scale-x-[-1]" aria-hidden /><span className="max-[1100px]:hidden">{t("studio.back")}</span>
        </Link>
      </Tip>
      {children}
    </header>
  );
}
