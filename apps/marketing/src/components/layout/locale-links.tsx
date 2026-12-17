"use client";

import { Check } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon } from "@/components/ui/icon";
import { LOCALE_NAMES, LOCALES, type Locale } from "@/i18n/config";
import { switchLocale } from "@/lib/routes";

export function LocaleLinks({ current, variant }: { current: Locale; variant: "menu" | "inline" }) {
  const pathname = usePathname() ?? "/";
  const links = LOCALES.map((locale) => (
    <Link
      key={locale}
      href={switchLocale(pathname, locale)}
      hrefLang={locale}
      lang={locale}
      aria-current={locale === current ? "true" : undefined}
    >
      {LOCALE_NAMES[locale]}
      {variant === "menu" && locale === current && <Icon as={Check} />}
    </Link>
  ));
  if (variant === "inline") return <div className="mobile-langs">{links}</div>;
  return (
    <ul>
      {links.map((link) => (
        <li key={link.key}>{link}</li>
      ))}
    </ul>
  );
}
