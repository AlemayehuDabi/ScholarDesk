import Link from "next/link";
import type { Locale } from "@/i18n/config";
import { href } from "@/lib/routes";

/** The ScholarDesk mark: a desk lamp bent over the page. Inherits the surrounding text colour. */
export function BrandMark() {
  return (
    <svg viewBox="3 4 42 42" aria-hidden="true">
      <path fill="currentColor" d="M4 41H8.25L13.79 18.39C13.29 17.72 13 16.9 13 16C13 13.79 14.79 12 17 12C17.29 12 17.58 12.03 17.86 12.09L28.15 7.78L28 5L37 4L45 21L29 24L28.42 13L21 16.11C20.96 17.65 20.04 18.97 18.74 19.6L13.49 41H18C18.55 41 19 41.45 19 42V45C19 45.55 18.55 46 18 46H4C3.45 46 3 45.55 3 45V42C3 41.45 3.45 41 4 41ZM25 41H44C44.55 41 45 41.45 45 42V45C45 45.55 44.55 46 44 46H25C24.45 46 24 45.55 24 45V42C24 41.45 24.45 41 25 41Z" />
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
