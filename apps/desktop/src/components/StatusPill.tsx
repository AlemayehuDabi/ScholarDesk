import { useQuery } from "@tanstack/react-query";
import { Globe, ShieldCheck, WifiOff } from "lucide-react";
import { useEffect, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { api, unwrap } from "@/lib/api";
import { cn } from "@/lib/cn";
import { Tip } from "./tools";

const watch = (cb: () => void) => { window.addEventListener("online", cb); window.addEventListener("offline", cb); return () => { window.removeEventListener("online", cb); window.removeEventListener("offline", cb); }; };

/** The engine on this computer, and whether the network may be used. The sidebar draws it as one line at its foot, or
 *  as a single dot (`compact`) in the icon-only rail. */
export function StatusPill({ compact = false, className }: { compact?: boolean; className?: string }) {
  const { t } = useTranslation();
  const health = useQuery({ queryKey: ["health"], queryFn: async () => unwrap(await (await api()).GET("/api/v1/health")), refetchInterval: 5000, retry: false });
  const settings = useQuery({ queryKey: ["settings"], queryFn: async () => unwrap(await (await api()).GET("/api/v1/settings")), retry: false });
  const connected = useSyncExternalStore(watch, () => navigator.onLine);
  // Once it has failed it stays "not reachable" while the next look is under way; only the first look is "starting".
  const engine = health.data?.status === "ok" && !health.isError ? "ready" : health.data || health.errorUpdateCount > 0 ? "down" : "starting";
  // The switch is only spoken of when it is known and the engine that would use it is there.
  const on = settings.data?.online_enabled;
  const net = engine !== "ready" || on === undefined ? null : !on ? "off" : connected ? "on" : "none";
  // Asked again each time the engine comes back, and only then: a switch that cannot be read is not asked for in a loop.
  const { refetch } = settings;
  useEffect(() => { if (engine === "ready") void refetch(); }, [engine, refetch]);

  const label = t(engine === "ready" ? "status.backendOk" : engine === "down" ? "status.backendDown" : "status.connecting");
  const said = net && t(net === "on" ? "status.online" : net === "off" ? "status.offline" : "status.noConnection");
  const help = engine === "down" ? t("status.downHelp") : net === "on" ? t("settings.onlineHelp") : net === "off" ? t("status.private") : net === "none" ? t("status.noConnectionHelp") : undefined;
  const dot = cn("inline-block size-2 shrink-0 rounded-full", engine === "ready" ? "bg-ok" : engine === "down" ? "bg-danger" : "bg-brass");

  if (compact) {
    const full = said ? `${label}. ${said}` : label;
    return (
      <Tip label={full} side="right">
        <div className={cn("grid size-8 place-items-center", className)} role="status" aria-live="polite">
          {/* a brass ring around the dot: online research may be used */}
          <span aria-hidden className={cn(dot, net === "on" && "outline-[1.5px] outline-offset-2 outline-brass outline-solid")} /><span className="sr-only">{full}</span>
        </div>
      </Tip>
    );
  }
  const Icon = net === "on" ? Globe : net === "off" ? ShieldCheck : WifiOff;
  return (
    // wraps to a second line when the words of a language do not fit beside each other
    <div className={cn("flex flex-wrap content-center items-center gap-x-2 text-[0.8125rem] leading-[1.0625rem] text-text-2", className)} role="status" aria-live="polite" title={help}>
      <span className="flex min-w-0 items-center gap-2.5"><span aria-hidden className={dot} /><span className="truncate font-medium">{label}</span></span>
      {net && (
        <span className={cn("ms-auto flex shrink-0 items-center gap-1 text-[0.75rem]", net === "on" ? "font-medium text-brass-ink" : "text-muted")}>
          <Icon aria-hidden className="size-3.5" />
          <span aria-hidden>{t(net === "on" ? "status.onlineShort" : net === "off" ? "status.offlineShort" : "status.noConnection")}</span><span className="sr-only">{said}</span>
        </span>
      )}
    </div>
  );
}
