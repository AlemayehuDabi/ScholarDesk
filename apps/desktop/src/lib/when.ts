// One formatter for each language and shape: making one for every row of a long list is slow.
const made = new Map<string, Intl.DateTimeFormat>();
function formatter(lang: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = `${lang} ${JSON.stringify(options)}`;
  return made.get(key) ?? made.set(key, new Intl.DateTimeFormat(lang, options)).get(key)!;
}

/** A date as people say it: "today, 4:42 PM", "yesterday", "Dec 17", and with its year when that is not this one. */
export function when(iso: string | null | undefined, lang: string, now = new Date()): string {
  if (!iso) return "";
  const d = new Date(/^\d{4}-\d\d-\d\d$/.test(iso) ? `${iso}T00:00:00` : iso);
  if (Number.isNaN(d.getTime())) return "";
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((day(d) - day(now)) / 86_400_000);
  if (days === 0 && iso.length > 10) return formatter(lang, { hour: "numeric", minute: "2-digit" }).format(d);
  if (days === 0 || days === -1 || days === 1) return new Intl.RelativeTimeFormat(lang, { numeric: "auto" }).format(days, "day");
  return formatter(lang, { day: "numeric", month: "short", ...(d.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {}) }).format(d);
}
