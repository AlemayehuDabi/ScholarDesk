import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { isLocale, type Locale } from "@/i18n/config";
import { getDictionary, type Dictionary } from "@/i18n/dictionary";

export interface LocalePageProps {
  params: Promise<{ locale: string }>;
}

export interface PageContext {
  locale: Locale;
  t: Dictionary;
}

export async function pageContext(params: LocalePageProps["params"]): Promise<PageContext> {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  return { locale, t: getDictionary(locale) };
}

/** `export const generateMetadata = pageMetadata("themes")` */
export function pageMetadata(page: keyof Dictionary["meta"]) {
  return async ({ params }: LocalePageProps): Promise<Metadata> => {
    const { t } = await pageContext(params);
    return t.meta[page];
  };
}
