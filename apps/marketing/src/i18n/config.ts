import languageList from "../../../../backend/scholardesk/languages.json";

interface LanguageInfo {
  code: string;
  name: string;
  dir: "ltr" | "rtl";
}

/** The same list as the app and the backend (`backend/scholardesk/languages.json`). */
const INFO: readonly LanguageInfo[] = languageList as LanguageInfo[];

export const LOCALES: readonly string[] = INFO.map((l) => l.code);
export type Locale = string;

export const DEFAULT_LOCALE: Locale = "en";
export const LOCALE_NAMES: Record<Locale, string> = Object.fromEntries(INFO.map((l) => [l.code, l.name]));

export function isLocale(value: string): value is Locale {
  return LOCALES.includes(value);
}

export function direction(locale: Locale): "ltr" | "rtl" {
  return INFO.find((l) => l.code === locale)?.dir ?? "ltr";
}
