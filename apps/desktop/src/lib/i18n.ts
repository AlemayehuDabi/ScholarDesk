import i18n from "i18next";
import { initReactI18next } from "react-i18next";

import languageList from "../../../../backend/scholardesk/languages.json";

/** The shipped languages: one list (`backend/scholardesk/languages.json`) shared with the backend and the website. */
export interface LanguageInfo { code: string; name: string; english_name: string; dir: "ltr" | "rtl" }
export type Language = string;
export const LANGUAGE_INFO: readonly LanguageInfo[] = languageList as LanguageInfo[];
export const LANGUAGES: readonly Language[] = LANGUAGE_INFO.map((l) => l.code);
export const LANGUAGE_NAMES: Record<string, string> = Object.fromEntries(LANGUAGE_INFO.map((l) => [l.code, l.name]));
export const RTL_LANGUAGES: readonly string[] = ["he", "fa", "ur", ...LANGUAGE_INFO.filter((l) => l.dir === "rtl").map((l) => l.code)];

// Every locales/<lang>/<namespace>.json is picked up automatically.
const files = import.meta.glob("../locales/*/*.json", { eager: true }) as Record<
  string,
  { default: Record<string, unknown> }
>;

export function buildResources(): Record<string, Record<string, Record<string, unknown>>> {
  const out: Record<string, Record<string, Record<string, unknown>>> = {};
  for (const [path, mod] of Object.entries(files)) {
    const m = /locales\/([^/]+)\/([^/]+)\.json$/.exec(path);
    if (!m) continue;
    const [, lang, ns] = m as unknown as [string, string, string];
    (out[lang] ??= {})[ns] = mod.default;
  }
  return out;
}

export function directionFor(lang: string): "ltr" | "rtl" {
  return RTL_LANGUAGES.includes(lang) ? "rtl" : "ltr";
}

/** Keep <html lang dir> in sync so logical CSS properties flip automatically. */
export function applyDocumentLanguage(lang: string): void {
  document.documentElement.lang = lang;
  document.documentElement.dir = directionFor(lang);
}

export async function initI18n(lang: Language = "en"): Promise<typeof i18n> {
  if (!i18n.isInitialized) {
    const resources = buildResources();
    await i18n.use(initReactI18next).init({
      resources,
      lng: lang,
      fallbackLng: "en",
      defaultNS: "common",
      ns: Object.keys(resources.en ?? { common: {} }),
      interpolation: { escapeValue: false },
    });
  } else {
    await i18n.changeLanguage(lang);
  }
  applyDocumentLanguage(lang);
  return i18n;
}

export async function setLanguage(lang: Language): Promise<void> {
  await i18n.changeLanguage(lang);
  applyDocumentLanguage(lang);
}

export { i18n };
