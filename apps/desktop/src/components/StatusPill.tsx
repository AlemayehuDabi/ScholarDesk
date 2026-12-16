import { useQuery } from "@tanstack/react-query";
import { ShieldCheck } from "lucide-react";
import { useTranslation } from "react-i18next";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";

/** Engine health + offline/online indicator. The online badge is persistent when the switch is on.
 *  `tone="binding"` is for the green sidebar; `tone="plain"` for the top bar. */
export function StatusPill({ tone = "plain", className }: { tone?: "plain" | "binding"; className?: string }) {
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
  const binding = tone === "binding";
  return (
    <div className={cn("flex flex-col gap-2 text-[13px]", binding ? "text-binding-text" : "text-text-2", className)} role="status" aria-live="polite">
      <div className="flex items-center gap-2.5">
        <span
          className={cn("inline-block size-2 shrink-0 rounded-full", up ? "bg-[#6fcf97] shadow-[0_0_0_3px_rgba(111,207,151,0.16)]" : "bg-danger")}
          aria-hidden
        />
        <span className="font-medium">{up ? t("status.backendOk") : health.isLoading ? t("status.connecting") : t("status.backendDown")}</span>
      </div>
      <div className={cn("flex items-center gap-2 text-xs", binding ? "text-binding-muted" : "text-muted")}>
        {online ? (
          <span className="rounded-full border border-brass px-2 py-0.5 font-medium text-brass">{t("status.online")}</span>
        ) : (
          <>
            <ShieldCheck className="size-3.5 shrink-0" aria-hidden />
            <span>{t("status.offline")}</span>
          </>
        )}
      </div>
      {binding && !online && <span className="sr-only">{t("status.private")}</span>}
    </div>
  );
}
