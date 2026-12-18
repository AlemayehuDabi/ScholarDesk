import type { ReactNode } from "react";
import type { Metadata, Viewport } from "next";
import { DEFAULT_LOCALE, LOCALES } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionary";
import { fontVariables } from "@/lib/fonts";
import "@/styles/globals.css";

export const metadata: Metadata = getDictionary(DEFAULT_LOCALE).meta.home;
export const viewport: Viewport = { themeColor: "#1f3d35" };

/** Runs before anything is painted: the visitor's own language if we have it, else English. */
const REDIRECT = `(function () {
  var known = ${JSON.stringify(LOCALES)};
  var wanted = (navigator.languages || [navigator.language]).map(function (l) { return l.slice(0, 2).toLowerCase(); });
  var match = wanted.find(function (l) { return known.indexOf(l) >= 0; }) || "${DEFAULT_LOCALE}";
  location.replace("./" + match + "/" + location.hash);
})();`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang={DEFAULT_LOCALE} className={fontVariables} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: REDIRECT }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
