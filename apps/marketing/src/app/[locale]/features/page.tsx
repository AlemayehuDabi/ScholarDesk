import { localePage } from "@/components/layout/locale-page";
import { OverviewPage } from "@/features/features/overview-page";
import { pageMetadata } from "@/lib/page";

export const generateMetadata = pageMetadata("features");

export default localePage(OverviewPage);
