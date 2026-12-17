"use client";

import { useEffect, useSyncExternalStore, type ReactNode } from "react";
import { DEFAULT_LOCALE, direction, isLocale, type Locale } from "@/i18n/config";

function localeFromAddress(): Locale {
  const segment = location.pathname.split("/")[1] ?? "";
  return isLocale(segment) ? segment : DEFAULT_LOCALE;
}

const neverChanges = () => () => undefined;

export function NotFoundLocale({
  pages,
  titles,
}: {
  pages: Record<Locale, ReactNode>;
  titles: Record<Locale, string>;
}) {
  const locale = useSyncExternalStore(neverChanges, localeFromAddress, () => DEFAULT_LOCALE);
  useEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.dir = direction(locale);
  }, [locale]);
  return (
    <>
      <title>{titles[locale]}</title>
      {pages[locale]}
    </>
  );
}
