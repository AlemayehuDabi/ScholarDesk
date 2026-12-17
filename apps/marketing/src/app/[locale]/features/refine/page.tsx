import { localePage } from "@/components/layout/locale-page";
import { RefinePage } from "@/features/features/refine-page";
import { pageMetadata } from "@/lib/page";

export const generateMetadata = pageMetadata("refine");

export default localePage(RefinePage);
