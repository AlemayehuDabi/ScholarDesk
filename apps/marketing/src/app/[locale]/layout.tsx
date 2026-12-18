import type { ReactNode } from "react";
import type { Viewport } from "next";
import { SiteFooter } from "@/components/layout/site-footer";
import { SiteHeader } from "@/components/layout/site-header";
import { direction, LOCALES } from "@/i18n/config";
import { fontVariables } from "@/lib/fonts";
import { pageContext } from "@/lib/page";
import "@/styles/globals.css";

export const viewport: Viewport = { themeColor: "#1f3d35" };

export const dynamicParams = false;

export function generateStaticParams() {
  return LOCALES.map((locale) => ({ locale }));
}

export default async function LocaleLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await pageContext(params);
  return (
    <html lang={locale} dir={direction(locale)} className={fontVariables}>
      <body>
        <SiteHeader locale={locale} />
        {children}
        <SiteFooter locale={locale} />
      </body>
    </html>
  );
}
