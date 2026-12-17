import { localePage } from "@/components/layout/locale-page";
import { DocsPage } from "@/features/docs/docs-page";
import { pageMetadata } from "@/lib/page";

export const generateMetadata = pageMetadata("docs");

export default localePage(DocsPage, { backCover: false });
