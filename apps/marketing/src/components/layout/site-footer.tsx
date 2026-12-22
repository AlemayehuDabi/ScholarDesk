import { Github, Globe } from "lucide-react";
import Link from "next/link";
import { Icon } from "@/components/ui/icon";
import { LOCALE_NAMES, type Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionary";
import { FOOTER_NAV, href, PENDING } from "@/lib/routes";
import { Brand } from "./brand";
import { Disclosure } from "./disclosure";
import { LocaleLinks } from "./locale-links";

const COLUMNS = ["product", "start", "project", "trust"] as const;

/**
 * The bookcloth of the closing section deepens towards the spine, and the name is pressed
 * into it at the bottom, cut off by the edge like a title stamped on a cover.
 */
export function SiteFooter({ locale }: { locale: Locale }) {
  const { nav, footer, header, landing } = getDictionary(locale);
  const labels = { ...nav, docs: footer.docs };
  return (
    <footer className="site-footer">
      <div className="wrap">
        <div className="footer-grid">
          <div className="footer-about">
            <Brand locale={locale} />
            <p>{footer.about}</p>
            <div className="footer-actions">
              <a
                className="footer-button"
                href={PENDING.repository}
                aria-label={landing.openSource.code}
              >
                <Icon as={Github} />
              </a>
              <Disclosure
                className="footer-lang"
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
            </div>
          </div>
          {COLUMNS.map((column) => (
            <nav key={column} aria-label={footer.columns[column]}>
              <h4>{footer.columns[column]}</h4>
              <ul>
                {FOOTER_NAV[column].map((route) => (
                  <li key={route}>
                    <Link href={href(locale, route)}>{labels[route]}</Link>
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>
        <div className="footer-bottom">
          <span>{footer.license}</span>
          <span className="footer-trust">
            <span className="dot" aria-hidden="true" />
            {footer.tracking}
          </span>
        </div>
      </div>
      <div className="footer-mark" aria-hidden="true">
        <span>ScholarDesk</span>
      </div>
    </footer>
  );
}
