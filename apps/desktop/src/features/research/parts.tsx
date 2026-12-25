import { Check } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link, type LinkProps } from "react-router-dom";
import { Empty, Failed, Loading } from "@/components/page";
import { Button, ProgressBar } from "@/components/ui";
import { cn } from "@/lib/cn";
import { useSeconds } from "@/lib/seconds";
import { ResearchFrame } from "./ResearchFrame";
import { useOnlineStatus } from "./hooks";
import type { OnlineStatus } from "./types";

/** A link inside or after a sentence. */
export const linkClass = "font-medium text-text underline decoration-border-strong underline-offset-[3px] hover:decoration-current";
/** A link that stands where a button could, and looks like one. */
export const LinkButton = ({ primary = false, className, ...props }: LinkProps & { primary?: boolean }) => (
  <Link className={cn("inline-flex h-8 shrink-0 items-center justify-center whitespace-nowrap rounded-control px-3.5 text-sm font-medium transition-colors", primary ? "bg-accent text-accent-contrast hover:bg-accent-hover" : "bg-fill text-text hover:bg-fill-strong", className as string)} {...props} />
);

/** A control that is replaced or taken away would take the keyboard with it: it goes on from what stands in its place. */
export function useHeldFocus<T extends HTMLElement>() {
  const box = useRef<T>(null);
  const controls = () => [...(box.current?.querySelectorAll<HTMLElement>("a[href], button:not(:disabled)") ?? [])];
  // read while drawing, before the page changes
  const at = box.current?.contains(document.activeElement) ? controls().indexOf(document.activeElement as HTMLElement) : -1;
  useLayoutEffect(() => {
    if (at < 0 || document.activeElement !== document.body) return;
    const now = controls();
    now[Math.min(at, now.length - 1)]?.focus();
  });
  return box;
}

/** A second click while the first is still on its way does nothing, so nothing is saved or queued twice. */
export function useOnce() {
  const busy = useRef(new Set<string>());
  return useCallback(async (name: string, act: () => Promise<unknown>) => {
    if (busy.current.has(name)) return;
    busy.current.add(name);
    try { await act(); } finally { busy.current.delete(name); }
  }, []);
}

/** What is going on, for how long, how far it is, and Stop. Like `Working`, but the time counts from when it began: these
 *  jobs go on while their page is closed. */
export function Busy({ label, since, value, stopping = false, onStop, takeFocus = false, className }: { label: string; since: number; value?: number; stopping?: boolean; onStop?: () => void; /** The button that started it is gone: the keyboard goes on from Stop. */ takeFocus?: boolean; className?: string }) {
  const { t } = useTranslation(["research", "common"]);
  const seconds = useSeconds(since), says = stopping ? t("stopping") : label, box = useRef<HTMLDivElement>(null);
  useEffect(() => { if (takeFocus && document.activeElement === document.body) box.current?.querySelector("button")?.focus(); }, [takeFocus]);
  return (
    <div ref={box} className={cn("flex items-center gap-4", className)}>
      <div className="min-w-0 flex-1 space-y-2">
        <p className="flex items-baseline gap-2 text-[0.84375rem] leading-5"><span role="status" aria-live="polite" className="min-w-0 truncate">{says}</span><span aria-hidden className="shrink-0 text-[0.78125rem] tabular-nums text-muted">{t("common:status.seconds", { count: seconds })}</span></p>
        {value !== undefined && <ProgressBar value={value} label={says} />}
      </div>
      {onStop && <Button variant="secondary" disabled={stopping} onClick={onStop}>{t("common:actions.stop")}</Button>}
    </div>
  );
}

/** Something was done: a file was saved, a list was read. */
export const Done = ({ children }: { children: ReactNode }) => (
  <p role="status" className="flex min-w-0 items-start gap-1.5 text-[0.8125rem] leading-5 text-text-2"><Check aria-hidden className="mt-0.5 size-4 shrink-0 text-ok" /><span className="min-w-0 [overflow-wrap:anywhere]">{children}</span></p>
);

/** A view that needs the online switch. While it is off: what does not work now, what still does, and where the switch is. */
export function OnlineView({ label, off, children }: { label: string; off: (status: OnlineStatus) => string; children: (online: OnlineStatus) => ReactNode }) {
  const { t } = useTranslation("research");
  const { data, isError, refetch } = useOnlineStatus();
  return (
    <ResearchFrame>
      {data?.enabled ? children(data)
        : data ? <Empty title={t("papers.offTitle")} body={off(data)} action={<LinkButton primary to="/settings/online">{t("papers.goSettings")}</LinkButton>} />
        : isError ? <Failed onRetry={() => void refetch()} /> : <Loading label={label} />}
    </ResearchFrame>
  );
}
