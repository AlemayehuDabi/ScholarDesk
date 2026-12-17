import { SiteFooter } from "@/components/layout/site-footer";
import { SiteHeader } from "@/components/layout/site-header";
import { LostPage } from "@/features/not-found/lost-page";
import { NotFoundLocale } from "@/features/not-found/not-found-locale";
import { DEFAULT_LOCALE, type Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionary";
import { fontVariables } from "@/lib/fonts";
import "@/styles/globals.css";

function LostSite({ locale }: { locale: Locale }) {
  return (
    <>
      <SiteHeader locale={locale} />
      <LostPage locale={locale} t={getDictionary(locale)} />
      <SiteFooter locale={locale} />
    </>
  );
}

/** One file answers every missing address, so the language is read from the address itself. */
export default function NotFound() {
  return (
    <html lang={DEFAULT_LOCALE} dir="ltr" className={fontVariables} suppressHydrationWarning>
      <body>
        <NotFoundLocale
          pages={{
            en: <LostSite locale="en" />,
            fr: <LostSite locale="fr" />,
            ar: <LostSite locale="ar" />,
          }}
          titles={{
            en: getDictionary("en").meta.notFound.title,
            fr: getDictionary("fr").meta.notFound.title,
            ar: getDictionary("ar").meta.notFound.title,
          }}
        />
      </body>
    </html>
  );
}
