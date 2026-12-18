import { localePage } from "@/components/layout/locale-page";
import { DownloadPage } from "@/features/download/download-page";
import { pageMetadata } from "@/lib/page";

export const generateMetadata = pageMetadata("download");

export default localePage(DownloadPage, { backCover: false });
