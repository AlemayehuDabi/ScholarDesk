const unit = (n: number, of: string, lang: string, unitDisplay: "short" | "long" = "short", digits = 0) =>
  new Intl.NumberFormat(lang, { style: "unit", unit: of, unitDisplay, maximumFractionDigits: digits }).format(n);

/** How big a file is: "169 kB", "2.4 MB", "1.2 GB". */
export const size = (bytes: number, lang: string): string =>
  bytes < 1e6 ? unit(Math.max(1, Math.round(bytes / 1e3)), "kilobyte", lang) : bytes < 1e9 ? unit(bytes / 1e6, "megabyte", lang, "short", bytes < 1e7 ? 1 : 0) : unit(bytes / 1e9, "gigabyte", lang, "short", 1);

export const minutes = (n: number, lang: string): string => unit(n, "minute", lang, "long");

/** "now", "12 seconds ago", "3 minutes ago", "2 hours ago". */
export function ago(seconds: number, lang: string): string {
  const [n, of] = seconds < 60 ? [seconds, "second"] as const : seconds < 3600 ? [seconds / 60, "minute"] as const : [seconds / 3600, "hour"] as const;
  return new Intl.RelativeTimeFormat(lang, { numeric: "auto" }).format(-Math.floor(n), of);
}

/** "12 papers, 4 documents and 8 chats", joined as the language does it. */
export const joined = (parts: string[], lang: string): string => new Intl.ListFormat(lang, { type: "conjunction" }).format(parts);
