import Link from "next/link";
import type { Locale } from "@/i18n/config";
import { href } from "@/lib/routes";

export function BrandMark() {
  return (
    <svg viewBox="0 0 26 30" aria-hidden="true">
      <rect
        x="1"
        y="1"
        width="20"
        height="26"
        rx="2.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
      />
      <path d="M5 1v26" stroke="currentColor" strokeWidth="1.6" />
      <path d="M14 1h6v14l-3-2.4-3 2.4z" fill="var(--color-brass-bright)" />
    </svg>
  );
}

export function Brand({ locale }: { locale: Locale }) {
  return (
    <Link className="brand" href={href(locale, "home")} dir="ltr">
      <BrandMark />
      ScholarDesk
    </Link>
  );
}
