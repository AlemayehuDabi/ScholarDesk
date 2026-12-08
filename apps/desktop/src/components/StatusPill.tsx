import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";

/** Engine health + offline/online indicator. The online badge is persistent when the switch is on. */
export function StatusPill() {
  const { t } = useTranslation();
  const health = useQuery({
    queryKey: ["health"],
    queryFn: async () => (await (await api()).GET("/api/v1/health")).data,
    refetchInterval: 5000,
    retry: false,
  });
  const settings = useQuery({
    queryKey: ["settings"],
    queryFn: async () => (await (await api()).GET("/api/v1/settings")).data,
    retry: false,
  });
  const up = health.data?.status === "ok";
  const online = settings.data?.online_enabled === true;
  return (
    <div className="flex items-center gap-2 text-xs text-muted" role="status" aria-live="polite">
      <span className={cn("inline-block size-2 rounded-full", up ? "bg-ok" : "bg-danger")} aria-hidden />
      <span>{up ? t("status.backendOk") : health.isLoading ? t("status.connecting") : t("status.backendDown")}</span>
      <span
        className={cn(
          "rounded-full border px-2 py-0.5",
          online ? "border-accent text-accent" : "border-border",
        )}
      >
        {online ? t("status.online") : t("status.offline")}
      </span>
    </div>
  );
}
