import { localePage } from "@/components/layout/locale-page";
import { ThemesPage } from "@/features/themes/themes-page";
import { pageMetadata } from "@/lib/page";

export const generateMetadata = pageMetadata("themes");

export default localePage(ThemesPage);
