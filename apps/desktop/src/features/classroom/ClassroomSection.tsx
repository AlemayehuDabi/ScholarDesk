import { useTranslation } from "react-i18next";
import { Failed, Loading } from "@/components/page";
import { cn } from "@/lib/cn";
import { Section } from "../settings/parts";
import { HostPanel } from "./HostPanel";
import { JoinPanel } from "./JoinPanel";
import { useClassroom } from "./hooks";

/** Settings → Classroom. Two halves side by side, for the teacher and for the student. Once one of them runs it has the
 *  whole width and the other steps back. (The page leaves this out when the `classroom` flag is off, D-007.) */
export function ClassroomSection() {
  const { t } = useTranslation("classroom"), status = useClassroom();
  const hosting = status.data?.host.running, joined = status.data?.client.connected, both = !hosting && !joined;
  const title = "title-serif mb-1 text-[1.0625rem] leading-snug";
  return (
    <Section title={t("title")} intro={t("intro")}>
      {!status.data ? (status.isError ? <Failed onRetry={() => void status.refetch()} /> : <Loading label={t("title")} rows={3} />) : (
        <div className="@container">
          <div className={cn(both && "grid border-t border-border @min-[33rem]:grid-cols-2")}>
            {(hosting || !joined) && <div key="host" className={cn(both && "pb-7 pt-5 @min-[33rem]:pe-7")}>{both && <h3 className={title}>{t("hostTitle")}</h3>}<HostPanel /></div>}
            {(joined || !hosting) && <div key="join" className={cn(both && "border-t border-border pt-5 @min-[33rem]:border-s @min-[33rem]:border-t-0 @min-[33rem]:ps-7")}>{both && <h3 className={title}>{t("joinTitle")}</h3>}<JoinPanel /></div>}
          </div>
        </div>
      )}
    </Section>
  );
}
