import type { ReactNode } from "react";
import type { Locale } from "@/i18n/config";
import { BackCover } from "./back-cover";

/** The page itself, followed by the download section unless the page is already about that. */
export function PageMain({
  locale,
  backCover = true,
  children,
}: {
  locale: Locale;
  backCover?: boolean;
  children: ReactNode;
}) {
  return (
    <>
      <main id="main">{children}</main>
      {backCover && <BackCover locale={locale} />}
    </>
  );
}
