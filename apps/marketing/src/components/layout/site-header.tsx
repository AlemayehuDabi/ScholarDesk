import { Download, Globe, Menu } from "lucide-react";
import { Icon } from "@/components/ui/icon";
import { ButtonLink } from "@/components/ui/links";
import { LOCALE_NAMES, type Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionary";
import { href, MAIN_NAV } from "@/lib/routes";
import { Brand } from "./brand";
import { Disclosure } from "./disclosure";
import { LocaleLinks } from "./locale-links";
import { NavLinks } from "./nav-links";

export function SiteHeader({ locale }: { locale: Locale }) {
  const { nav, header } = getDictionary(locale);
  const items = MAIN_NAV.map((route) => ({ href: href(locale, route), label: nav[route] }));
  return (
    <>
      <a className="skip-link" href="#main">
        {header.skip}
      </a>
      <header className="site-header cloth">
        <div className="wrap">
          <Brand locale={locale} />
          <nav className="site-nav" aria-label={header.mainNav}>
            <NavLinks items={items} />
          </nav>
          <div className="header-end">
            <Disclosure
              className="lang-menu"
              summary={
                <>
                  <Icon as={Globe} />
                  <span className="sr-only">{header.language}: </span>
                  {LOCALE_NAMES[locale]}
                </>
              }
            >
              <LocaleLinks current={locale} variant="menu" />
            </Disclosure>
            <ButtonLink tone="brass" small locale={locale} to="download">
              <Icon as={Download} />
              {nav.download}
            </ButtonLink>
            <Disclosure
              className="mobile-menu"
              summary={
                <>
                  <Icon as={Menu} />
                  <span className="sr-only">{header.menu}</span>
                </>
              }
            >
              <div>
                <nav aria-label={header.mobileNav}>
                  <NavLinks
                    items={[...items, { href: href(locale, "download"), label: nav.download }]}
                  />
                </nav>
                <LocaleLinks current={locale} variant="inline" />
              </div>
            </Disclosure>
          </div>
        </div>
      </header>
    </>
  );
}
