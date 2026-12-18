import { localePage } from "@/components/layout/locale-page";
import { LandingPage } from "@/features/landing/landing-page";
import { pageMetadata } from "@/lib/page";

export const generateMetadata = pageMetadata("home");

export default localePage(LandingPage);
