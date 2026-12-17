import { localePage } from "@/components/layout/locale-page";
import { ClassroomPage } from "@/features/classroom/classroom-page";
import { pageMetadata } from "@/lib/page";

export const generateMetadata = pageMetadata("classroom");

export default localePage(ClassroomPage);
