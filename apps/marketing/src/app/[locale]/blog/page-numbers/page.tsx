import { localePage } from "@/components/layout/locale-page";
import { PageNumbersPage } from "@/features/project/page-numbers-page";
import { pageMetadata } from "@/lib/page";

export const generateMetadata = pageMetadata("pageNumbers");

export default localePage(PageNumbersPage);
