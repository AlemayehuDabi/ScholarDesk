import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { PageBar, TabLinks } from "@/components/page";

const TABS = [["/study", "overview"], ["/study/flashcards", "flashcards"], ["/study/quizzes", "quizzes"], ["/study/tutor", "tutor"]] as const;

/** The bar of Study's four views, with the buttons of the open one at the end. Reviewing cards and taking a quiz have a
 *  bar of their own (`PageBar` with a way back): there the only thing on the page is the question. */
export function StudyBar({ children }: { children?: ReactNode }) {
  const { t } = useTranslation("study");
  return <PageBar title={t("title")} tabs={<TabLinks label={t("title")} items={TABS.map(([to, key]) => ({ to, label: t(`tabs.${key}`), end: to === "/study" }))} />}>{children}</PageBar>;
}
