import { localePage } from "@/components/layout/locale-page";
import { PrivacyPage } from "@/features/privacy/privacy-page";
import { pageMetadata } from "@/lib/page";

export const generateMetadata = pageMetadata("privacy");

export default localePage(PrivacyPage);
