import { useQuery } from "@tanstack/react-query";
import { ShieldCheck } from "lucide-react";
import { useTranslation } from "react-i18next";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";

/** Engine health + offline/online indicator. The online badge is persistent when the switch is on.
 *  `compact` is the dot alone (the icon-only sidebar); `row` is one line for the foot of the sidebar. */
export function StatusPill({ compact = false, row = false, className }: { compact?: boolean; row?: boolean; className?: string }) {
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
  const engine = up ? t("status.backendOk") : health.isLoading ? t("status.connecting") : t("status.backendDown");
  const dot = <span className={cn("inline-block size-2 shrink-0 rounded-full", up ? "bg-[#6fcf97] shadow-[0_0_0_3px_rgba(111,207,151,0.16)]" : "bg-danger")} aria-hidden />;
  if (compact) {
    // The icon-only sidebar: the dot alone, with the full status for screen readers and as a tooltip.
    const full = `${engine}. ${online ? t("status.online") : t("status.offline")}`;
    return <div className={cn("grid size-6 place-items-center", className)} role="status" aria-live="polite" title={full}>{dot}<span className="sr-only">{full}</span></div>;
  }
  if (row) {
    return (
      <div className={cn("flex items-center gap-2.5 text-[13px] text-text-2", className)} role="status" aria-live="polite">
        {dot}
        <span className="min-w-0 flex-1 truncate font-medium">{engine}</span>
        {online ? (
          <span className="shrink-0 rounded-full border border-brass px-2 py-0.5 text-xs font-medium text-brass" title={t("status.online")}>
            <span aria-hidden>{t("status.onlineShort")}</span><span className="sr-only">{t("status.online")}</span>
          </span>
        ) : (
          <span className="flex shrink-0 items-center gap-1 text-xs text-muted" title={t("status.private")}>
            <ShieldCheck className="size-3.5" aria-hidden />{t("status.offline")}
          </span>
        )}
      </div>
    );
  }
  return (
    <div className={cn("flex flex-col gap-2 text-[13px] text-text-2", className)} role="status" aria-live="polite">
      <div className="flex items-center gap-2.5">
        {dot}
        <span className="font-medium">{engine}</span>
      </div>
      <div className="flex items-center gap-2 text-xs text-muted">
        {online ? (
          <span className="rounded-full border border-brass px-2 py-0.5 font-medium text-brass">{t("status.online")}</span>
        ) : (
          <>
            <ShieldCheck className="size-3.5 shrink-0" aria-hidden />
            <span>{t("status.offline")}</span>
          </>
        )}
      </div>
    </div>
  );
}
