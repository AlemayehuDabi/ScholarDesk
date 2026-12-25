import { Search, X } from "lucide-react";
import { useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";

/* Form controls every page shares (D-031): one height (36px in forms, 32px in bars), one corner, one focus ring. */

/** A text field's look; add a width. In a bar add `h-tool`. */
export const inputClass = "h-9 min-w-0 rounded-control border border-border-strong bg-surface px-3 text-[0.875rem] text-text";

/** A named field: label, control, then help or what is wrong with it. `children` gets the ids to use. */
export function Field({ label, help, error, className, children }: { label: string; help?: ReactNode; error?: ReactNode; className?: string; children: (ids: { id: string; "aria-describedby"?: string; "aria-invalid"?: true }) => ReactNode }) {
  const id = useId();
  return (
    <div className={cn("grid content-start gap-1.5", className)}>
      <label htmlFor={id} className="text-[0.8125rem] font-medium leading-[1.125rem] text-text-2">{label}</label>
      {children({ id, "aria-describedby": help || error ? `${id}-more` : undefined, "aria-invalid": error ? true : undefined })}
      {(help || error) && <p id={`${id}-more`} role={error ? "alert" : undefined} className={cn("text-[0.78125rem] leading-[1.125rem]", error ? "text-danger" : "text-muted")}>{error || help}</p>}
    </div>
  );
}

/** Finds something in a list while typing. Esc or the cross empties it. */
export function SearchBox({ label, value, onChange, placeholder, className }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string; className?: string }) {
  const { t } = useTranslation();
  return (
    <div className={cn("relative", className)}>
      <Search aria-hidden className="pointer-events-none absolute start-2.5 top-1/2 size-4 -translate-y-1/2 text-muted" />
      <input type="text" role="searchbox" aria-label={label} placeholder={placeholder ?? label} value={value} onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Escape" && value) { e.stopPropagation(); onChange(""); } }}
        className="h-tool w-full rounded-control border border-border-strong bg-surface pe-8 ps-8 text-[0.84375rem]" />
      {value && <button type="button" aria-label={t("actions.clear")} onClick={() => onChange("")} className="absolute end-1 top-1/2 grid size-6 -translate-y-1/2 place-items-center rounded-tool text-muted hover:bg-fill hover:text-text"><X aria-hidden className="size-3.5" /></button>}
    </div>
  );
}

/** A tick box with its words; `sub` is a quiet second line. */
export function Check({ checked, onChange, disabled, sub, className, children }: { checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; sub?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <label className={cn("flex min-h-8 cursor-pointer items-start gap-2.5 py-1.5 text-[0.875rem] leading-5", disabled && "cursor-not-allowed opacity-50", className)}>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 size-4 shrink-0" />
      <span className="min-w-0"><span dir="auto" className="block">{children}</span>{sub && <span className="block text-[0.78125rem] leading-[1.125rem] text-muted">{sub}</span>}</span>
    </label>
  );
}

/** An on/off switch built on a real checkbox, so keyboard and screen readers behave. Name it with `aria-label` or a label for `id`. */
export function Switch({ id, checked, onChange, disabled, "aria-label": label }: { id?: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; "aria-label"?: string }) {
  return (
    <span className="relative inline-flex h-5 w-9 shrink-0">
      <input id={id} aria-label={label} type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className="peer absolute inset-0 z-10 m-0 size-full cursor-pointer appearance-none rounded-full opacity-0 disabled:cursor-not-allowed" />
      <span aria-hidden className="pointer-events-none absolute inset-0 rounded-full bg-border-strong transition-colors after:absolute after:start-0.5 after:top-0.5 after:size-4 after:rounded-full after:bg-white after:shadow after:transition-[inset-inline-start] peer-checked:bg-accent peer-checked:after:start-[18px] peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-brass peer-disabled:opacity-50" />
    </span>
  );
}
