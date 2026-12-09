import { NavLink, Outlet } from "react-router-dom";
import { useTranslation } from "react-i18next";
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
    <div className="mx-auto max-w-4xl p-6">
      <h1 className="mb-4 text-2xl font-semibold">{t("title")}</h1>
      <nav aria-label={t("title")} className="mb-6 flex gap-1 border-b border-border">
        {TABS.map((tab) => (
          <NavLink key={tab.to} to={tab.to} end={"end" in tab} className={({ isActive }) => cn("-mb-px border-b-2 px-4 py-2 text-sm", isActive ? "border-accent font-medium text-accent" : "border-transparent text-muted hover:text-text")}>
            {t(`tabs.${tab.key}`)}
          </NavLink>
        ))}
      </nav>
      <Outlet />
    </div>
  );
}
