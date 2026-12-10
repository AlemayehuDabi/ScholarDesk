import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { api } from "@/lib/api";

export interface VaultStatus { enabled: boolean; locked: boolean; idleMinutes: number; minLength: number }

export const useVaultStatus = () =>
  useQuery({
    queryKey: ["vault"], retry: false,
    queryFn: async (): Promise<VaultStatus | null> => {
      const res = await (await api()).GET("/api/v1/vault/status");
      return res.error !== undefined ? null : (res.data as unknown as VaultStatus);
    },
  });

/** Locks the vault after `minutes` without keyboard, pointer or touch activity (0 = never). */
export function useIdleLock(enabled: boolean, minutes: number, onLock: () => void): void {
  useEffect(() => {
    if (!enabled || minutes <= 0) return;
    let timer = setTimeout(onLock, minutes * 60_000);
    const reset = () => { clearTimeout(timer); timer = setTimeout(onLock, minutes * 60_000); };
    const events = ["keydown", "pointerdown", "pointermove", "touchstart", "wheel"] as const;
    events.forEach((e) => window.addEventListener(e, reset, { passive: true }));
    return () => { clearTimeout(timer); events.forEach((e) => window.removeEventListener(e, reset)); };
  }, [enabled, minutes, onLock]);
}
