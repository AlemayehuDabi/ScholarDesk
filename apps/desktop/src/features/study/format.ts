/** When a card returns if it is rated this way, for the review buttons ("in 10 min.", "in 2 days", "in 3 months"). */
export function formatInterval(days: number, locale: string): string {
  const fmt = (value: number, unit: "minute" | "hour" | "day" | "month") =>
    new Intl.RelativeTimeFormat(locale, { style: unit === "minute" || unit === "hour" ? "short" : "long" }).format(Math.max(1, Math.round(value)), unit);
  const minutes = days * 24 * 60;
  if (minutes < 60) return fmt(minutes, "minute");
  if (minutes < 60 * 24) return fmt(minutes / 60, "hour");
  if (days < 30) return fmt(days, "day");
  return fmt(days / 30, "month");
}

export const pct = (v: number | null | undefined): number => Math.round((v ?? 0) * 100);

export function mmss(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** How much room a text takes: Chinese, Japanese and Korean characters are about two letters wide. */
const room = (text: string): number => [...text].reduce((n, c) => n + (/[\u1100-\u11ff\u2e80-\u9fff\uac00-\ud7ff\uff00-\uffef]/.test(c) ? 2 : 1), 0);
/** How large a card's text is set, by its length: 0 is the largest. A short question fills the page, a long one is still easy to read. */
export function sizeOf(text: string, steps: readonly number[]): number {
  const n = room(text), at = steps.findIndex((max) => n <= max);
  return at < 0 ? steps.length : at;
}
