import type { TFunction } from "i18next";
import { LANGUAGE_NAMES } from "@/lib/i18n";

/* How the models and packs pages say sizes, languages and what a job is doing or why it failed. */

/** Latin digits, as in the rest of the app. */
const locale = (lang: string) => `${lang}-u-nu-latn`;

export const num = (n: number, lang: string) => new Intl.NumberFormat(locale(lang), { maximumFractionDigits: 1 }).format(n);

/** "297 MB", "2,3 Go". Model files count in 1024s, as memory does; packs in 1000s, as their publisher does. */
export function diskSize(bytes: number, lang: string, base: 1000 | 1024 = 1024): string {
  const big = bytes >= base ** 3, value = big ? bytes / base ** 3 : Math.max(1, Math.round(bytes / base ** 2));
  return new Intl.NumberFormat(locale(lang), { style: "unit", unit: big ? "gigabyte" : "megabyte", minimumFractionDigits: big ? 1 : 0, maximumFractionDigits: big ? 1 : 0 }).format(value);
}

/** "eng" and "en" are both English, written as its own speakers write it. */
export function languageName(code: string, lang: string): string {
  try {
    const known = Intl.getCanonicalLocales(code.trim())[0]!;
    return LANGUAGE_NAMES[known] ?? new Intl.DisplayNames([lang], { type: "language" }).of(known) ?? code;
  } catch { return code; }
}


/** What the backend says a job is doing ("450 / 1107 MB", "Verifying") in the person's words; null for anything else. */
export function jobStep(message: string, t: TFunction, lang: string, base: 1000 | 1024 = 1024): string | null {
  const m = /(\d+) (?:\/|of) (\d+) MB$/.exec(message);
  if (m) return t("models:progress", { done: diskSize(Number(m[1]) * 1e6, lang, base), total: diskSize(Number(m[2]) * 1e6, lang, base) });
  return /^Copying/.test(message) ? t("models:copying") : /^(Verifying|Checking)/.test(message) ? t("models:checking") : null;
}

/** What went wrong and what to do about it. The backend's own sentences already come in the person's language. */
export function errorText(error: string, t: TFunction): string {
  const why = /failed to fetch|networkerror|load failed|job stream failed/i.test(error) ? "backend"
    : /ENOSPC|errno 28|no space left/i.test(error) ? "disk"
    : /ConnectError|ConnectTimeout|ReadTimeout|connection (lost|refused|reset)|name resolution|getaddrinfo|network is unreachable|RemoteProtocolError|ReadError|ProxyError/i.test(error) ? "offline"
    : /checksum mismatch/i.test(error) ? "damaged" : null;
  return why ? t(`models:trouble.${why}`) : error.replace(/^\w*(Error|Exception):\s*/, "");
}
