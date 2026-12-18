import Link from "next/link";
import { BrandMark } from "@/components/layout/brand";
import { LOCALE_NAMES, LOCALES } from "@/i18n/config";
import { href } from "@/lib/routes";

/** Only seen without JavaScript: everyone else is sent to their language straight away. */
export default function ChooseLanguage() {
  return (
    <main id="main" className="cloth grid min-h-screen content-center justify-items-center gap-10">
      <h1 className="brand text-[2.5rem]">
        <BrandMark />
        ScholarDesk
      </h1>
      <nav className="row" aria-label="Language">
        {LOCALES.map((locale) => (
          <Link key={locale} className="btn btn-line" href={href(locale, "home")} lang={locale}>
            {LOCALE_NAMES[locale]}
          </Link>
        ))}
      </nav>
    </main>
  );
}
