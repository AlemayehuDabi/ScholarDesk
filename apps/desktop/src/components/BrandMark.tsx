import { cn } from "@/lib/cn";

/** The ScholarDesk mark: a bound book with a brass bookmark ribbon. Inherits the surrounding text colour. */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg className={cn("h-[30px] w-[26px] shrink-0", className)} viewBox="0 0 26 30" aria-hidden="true">
      <rect x="1" y="1" width="20" height="26" rx="2.5" fill="none" stroke="currentColor" strokeWidth="1.6" opacity=".9" />
      <path d="M5 1v26" stroke="currentColor" strokeWidth="1.6" opacity=".9" />
      <path d="M14 1h6v14l-3-2.4-3 2.4z" fill="#cfa757" />
    </svg>
  );
}
