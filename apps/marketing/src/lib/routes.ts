import type { Locale } from "@/i18n/config";

/** Every page of the site, without the language prefix. */
export const ROUTES = {
  home: "/",
  features: "/features/",
  create: "/features/create/",
  refine: "/features/refine/",
  study: "/features/study/",
  research: "/features/research/",
  themes: "/themes/",
  classroom: "/classroom/",
  download: "/download/",
  privacy: "/privacy/",
  docs: "/docs/",
  firstSteps: "/docs/first-steps/",
  changelog: "/changelog/",
  about: "/about/",
  compare: "/compare/",
  blog: "/blog/",
  pageNumbers: "/blog/page-numbers/",
  legal: "/legal/",
} as const;

export type RouteName = keyof typeof ROUTES;

export function href(locale: Locale, route: RouteName): string {
  return `/${locale}${ROUTES[route]}`;
}

/** The same page in another language. */
export function switchLocale(pathname: string, locale: Locale): string {
  const rest = pathname.split("/").slice(2).join("/");
  return `/${locale}/${rest}`;
}

export const MAIN_NAV = ["features", "themes", "classroom", "privacy", "docs"] as const;

export const FOOTER_NAV = {
  product: ["create", "refine", "study", "research", "themes", "classroom"],
  start: ["download", "firstSteps", "docs", "changelog"],
  project: ["about", "blog", "compare"],
  trust: ["privacy", "legal"],
} as const satisfies Record<string, readonly RouteName[]>;

/**
 * The site is UI only for now. These are the places where real targets go:
 * installers, the repository, the licence text and the guides that aren't written yet.
 */
export const PENDING = {
  installerWindows: "#",
  installerMac: "#",
  installerLinuxAppImage: "#",
  installerLinuxDeb: "#",
  repository: "#",
  license: "#",
  guide: "#",
  post: "#",
} as const;
