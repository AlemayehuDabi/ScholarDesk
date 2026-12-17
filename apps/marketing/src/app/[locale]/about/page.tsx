import { localePage } from "@/components/layout/locale-page";
import { AboutPage } from "@/features/project/about-page";
import { pageMetadata } from "@/lib/page";

export const generateMetadata = pageMetadata("about");

export default localePage(AboutPage);
