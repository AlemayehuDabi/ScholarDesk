import { ArrowLeft } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { Lamp } from "@/components/Lamp";
import { Tip } from "@/components/tools";

/** The one bar of a presentation: the lamp, the way back, then what the page puts in it. */
export function TopBar({ children }: { children?: ReactNode }) {
  const { t } = useTranslation("create");
  return (
    <header className="flex h-bar shrink-0 items-center gap-1 border-b border-border bg-surface pe-3 ps-2">
      <Lamp />
      <Tip label={t("studio.back")}>
        <Link to="/create" aria-label={t("studio.back")} className="inline-flex h-tool items-center gap-1 rounded-tool px-2 text-[0.8125rem] text-muted hover:bg-fill hover:text-text">
          <ArrowLeft className="size-4 rtl:scale-x-[-1]" aria-hidden /><span className="max-[1100px]:hidden">{t("studio.back")}</span>
        </Link>
      </Tip>
      {children}
    </header>
  );
}
