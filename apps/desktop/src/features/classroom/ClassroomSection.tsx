import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { api, unwrap } from "@/lib/api";
import { Panel } from "../settings/parts";
import { HostPanel } from "./HostPanel";
import { JoinPanel } from "./JoinPanel";
import { useClassroom } from "./hooks";

/** Settings → Classroom. Hidden when the `classroom` feature flag is switched off (D-007's cut line). */
export function ClassroomSection() {
  const { t } = useTranslation("classroom");
  const settings = useQuery({ queryKey: ["settings"], queryFn: async () => unwrap(await (await api()).GET("/api/v1/settings")) });
  const status = useClassroom();
  if (settings.data?.feature_flags?.classroom === false) return null;
  const joined = status.data?.client.connected ?? false;
  const hosting = status.data?.host.running ?? false;
  return (
    <Panel title={t("title")} help={t("intro")} className="[&>div:last-child]:space-y-5">
      {!joined && (
        <div className="space-y-3"><h3 className="text-sm font-medium">{t("hostTitle")}</h3><HostPanel /></div>
      )}
      {!hosting && (
        <div className="space-y-3 border-t border-border pt-5 first:border-t-0 first:pt-0"><h3 className="text-sm font-medium">{t("joinTitle")}</h3><JoinPanel /></div>
      )}
    </Panel>
  );
}
