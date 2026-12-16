import { NavLink, Outlet } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { PageHeader } from "@/components/ui";
import { cn } from "@/lib/cn";

const TABS = [
  { to: "/study", key: "overview", end: true },
  { to: "/study/flashcards", key: "flashcards" },
  { to: "/study/quizzes", key: "quizzes" },
  { to: "/study/tutor", key: "tutor" },
] as const;

export function StudyLayout() {
  const { t } = useTranslation("study");
  return (
    <div className="mx-auto max-w-[1120px] px-10 pb-20 pt-9">
      <PageHeader title={t("title")} className="mb-5" />
      <nav aria-label={t("title")} className="mb-7 flex gap-6 border-b border-border">
        {TABS.map((tab) => (
          <NavLink key={tab.to} to={tab.to} end={"end" in tab}
            className={({ isActive }) => cn("relative pb-3 pt-2 text-[15px]", isActive ? "font-medium text-text after:absolute after:inset-x-0 after:-bottom-px after:h-0.5 after:bg-brass" : "text-muted hover:text-text")}>
            {t(`tabs.${tab.key}`)}
          </NavLink>
        ))}
      </nav>
      <Outlet />
    </div>
  );
}
