import { localePage } from "@/components/layout/locale-page";
import { ChangelogPage } from "@/features/project/changelog-page";
import { pageMetadata } from "@/lib/page";

export const generateMetadata = pageMetadata("changelog");

export default localePage(ChangelogPage);
