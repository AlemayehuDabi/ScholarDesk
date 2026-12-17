import { localePage } from "@/components/layout/locale-page";
import { ComparePage } from "@/features/project/compare-page";
import { pageMetadata } from "@/lib/page";

export const generateMetadata = pageMetadata("compare");

export default localePage(ComparePage);
