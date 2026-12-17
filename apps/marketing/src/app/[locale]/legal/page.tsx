import { localePage } from "@/components/layout/locale-page";
import { LegalPage } from "@/features/project/legal-page";
import { pageMetadata } from "@/lib/page";

export const generateMetadata = pageMetadata("legal");

export default localePage(LegalPage, { backCover: false });
