import { localePage } from "@/components/layout/locale-page";
import { BlogPage } from "@/features/project/blog-page";
import { pageMetadata } from "@/lib/page";

export const generateMetadata = pageMetadata("blog");

export default localePage(BlogPage);
