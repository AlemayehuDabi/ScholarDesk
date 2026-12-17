import { localePage } from "@/components/layout/locale-page";
import { ResearchPage } from "@/features/features/research-page";
import { pageMetadata } from "@/lib/page";

export const generateMetadata = pageMetadata("research");

export default localePage(ResearchPage);
