import Link from "next/link";
import type { Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionary";
import { FOOTER_NAV, href } from "@/lib/routes";
import { Brand } from "./brand";

const COLUMNS = ["product", "start", "project", "trust"] as const;

export function SiteFooter({ locale }: { locale: Locale }) {
  const { nav, footer } = getDictionary(locale);
  const labels = { ...nav, docs: footer.docs };
  return (
    <footer className="site-footer cloth">
      <div className="wrap">
        <div className="footer-grid">
          <div>
            <Brand locale={locale} />
            <p className="muted mt-4 max-w-[22em]">{footer.about}</p>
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
          <span>{footer.tracking}</span>
        </div>
      </div>
    </footer>
  );
}
