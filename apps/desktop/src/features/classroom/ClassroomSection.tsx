import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { api, unwrap } from "@/lib/api";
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
    <section aria-label={t("title")} className="space-y-5 rounded-lg border border-border bg-surface p-4">
      <div><h2 className="font-semibold">{t("title")}</h2><p className="text-sm text-muted">{t("intro")}</p></div>
      {!joined && (
        <div className="space-y-2"><h3 className="text-sm font-medium">{t("hostTitle")}</h3><HostPanel /></div>
      )}
      {!hosting && (
        <div className="space-y-2 border-t border-border pt-4"><h3 className="text-sm font-medium">{t("joinTitle")}</h3><JoinPanel /></div>
      )}
    </section>
  );
}
