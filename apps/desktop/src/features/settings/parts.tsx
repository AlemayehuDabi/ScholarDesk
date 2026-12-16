import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

/** Text field / select styling shared by every settings control. */
export const fieldClass = "h-9 rounded-lg border border-border-strong bg-surface px-3 text-sm text-text";

/** A settings group: a serif title, an optional one-line help, and the group's rows inside a bordered sheet. */
export function Panel({ title, help, children, className }: { title: string; help?: string; children: ReactNode; className?: string }) {
  return (
    <section aria-label={title} className={cn("overflow-hidden rounded-xl border border-border bg-surface", className)}>
      <div className="px-[22px] pb-1 pt-5">
        <h2 className="title-serif text-[1.2rem]">{title}</h2>
        {help && <p className="mt-1 max-w-[62ch] text-[13px] text-muted">{help}</p>}
      </div>
      <div className="px-[22px] pb-5 pt-3">{children}</div>
    </section>
  );
}

/** One setting: label and help at the start, the control at the end. */
export function SettingRow({ label, help, controlId, children }: { label: string; help?: string; controlId?: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-border py-3.5 first:border-t-0">
      <div className="min-w-0 flex-1 basis-60">
        <label htmlFor={controlId} className="block text-[15px] font-medium">{label}</label>
        {help && <p className="mt-0.5 text-[13px] text-muted">{help}</p>}
      </div>
      <div className="flex shrink-0 items-center gap-2">{children}</div>
    </div>
  );
}

/** An on/off switch built on a real checkbox so keyboard and screen readers behave. */
export function Toggle({ id, checked, onChange, disabled }: { id: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <span className="relative inline-flex h-5 w-9 shrink-0">
      <input
        id={id} type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)}
        className="peer absolute inset-0 z-10 m-0 size-full cursor-pointer appearance-none rounded-full opacity-0 disabled:cursor-not-allowed"
      />
      <span
        aria-hidden
        className="pointer-events-none absolute inset-0 rounded-full bg-border-strong transition-colors after:absolute after:start-0.5 after:top-0.5 after:size-4 after:rounded-full after:bg-white after:shadow after:transition-[inset-inline-start] peer-checked:bg-accent peer-checked:after:start-[18px] peer-disabled:opacity-50 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-brass"
      />
    </span>
  );
}

/** Quiet status lines used inside panels. */
export function Note({ tone = "muted", role, children }: { tone?: "muted" | "ok" | "danger"; role?: "status" | "alert" | "note"; children: ReactNode }) {
  return (
    <p role={role} className={cn("text-[13px]", tone === "muted" && "text-muted", tone === "ok" && "text-ok", tone === "danger" && "text-danger")}>
      {children}
    </p>
  );
}
