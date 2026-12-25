import { Fragment } from "react";
import clsx from "clsx";
import Link from "next/link";
import { direction, LOCALE_NAMES, LOCALES } from "@/i18n/config";
import type { PageContext } from "@/lib/page";
import { href } from "@/lib/routes";

/**
 * Every interface language, by its own name, in one line of type. Each name opens this page
 * in that language; the right-to-left ones are set darker, as the label promises them.
 */
export function Languages({ locale, t }: PageContext) {
  return (
    <section className="section languages-line" id="languages" aria-labelledby="languages-title">
      <div className="wrap">
        <h2 id="languages-title" className="eyebrow">
          {t.landing.languages.label}
        </h2>
        <ul>
          {LOCALES.map((code, index) => (
            // A real space between names, so the line can wrap there and not inside a name.
            <Fragment key={code}>
              {index > 0 && " "}
              <li>
                <Link
                  href={href(code, "home")}
                  hrefLang={code}
                  lang={code}
                  dir={direction(code)}
                  className={clsx(direction(code) === "rtl" && "is-rtl")}
                  aria-current={code === locale ? "true" : undefined}
                >
                  {LOCALE_NAMES[code]}
                </Link>
              </li>
            </Fragment>
          ))}
        </ul>
      </div>
    </section>
  );
}
