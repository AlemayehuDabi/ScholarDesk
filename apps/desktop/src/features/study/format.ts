/** Short, localised interval labels for the review buttons ("10 min", "2 d", "3 mo"). */
export function formatInterval(days: number, locale: string): string {
  const fmt = (value: number, unit: "minute" | "hour" | "day" | "month") =>
    new Intl.NumberFormat(locale, { style: "unit", unit, unitDisplay: "short", maximumFractionDigits: 0 }).format(value);
  const minutes = days * 24 * 60;
  if (minutes < 1) return `<${fmt(1, "minute")}`;
  if (minutes < 60) return fmt(Math.round(minutes), "minute");
  if (minutes < 60 * 24) return fmt(Math.round(minutes / 60), "hour");
  if (days < 30) return fmt(Math.round(days), "day");
  return fmt(Math.round(days / 30), "month");
}

export const pct = (v: number | null | undefined): number => Math.round((v ?? 0) * 100);

export function mmss(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
