import { localePage } from "@/components/layout/locale-page";
import { StudyPage } from "@/features/features/study-page";
import { pageMetadata } from "@/lib/page";

export const generateMetadata = pageMetadata("study");

export default localePage(StudyPage);
