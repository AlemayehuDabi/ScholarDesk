import { localePage } from "@/components/layout/locale-page";
import { CreatePage } from "@/features/features/create-page";
import { pageMetadata } from "@/lib/page";

export const generateMetadata = pageMetadata("create");

export default localePage(CreatePage);
