import { localePage } from "@/components/layout/locale-page";
import { FirstStepsPage } from "@/features/docs/first-steps-page";
import { pageMetadata } from "@/lib/page";

export const generateMetadata = pageMetadata("firstSteps");

export default localePage(FirstStepsPage, { backCover: false });
