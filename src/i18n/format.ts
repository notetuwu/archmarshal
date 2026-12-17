// Dates, times, how long ago, numbers and lists in the language the page is shown in (src/i18n). Each call reads the
// language then, so a component that calls these during render shows the new language when it re-renders (one with
// `useTranslation` or `useLanguage` does). Words around them ("5 results") are keys with `count`, not these.
// Plain module: it needs no Vite, so it also runs in tests (where the language is English).
import i18n from "i18next";

/** The language's code for Intl ("de", "pt-BR"). */
export const locale = () => i18n.resolvedLanguage || i18n.language || "en";

// Intl's formatters are slow to make and quick to use: one per language and options.
const made = new Map<string, unknown>();
function cached<T>(kind: string, options: object, make: (loc: string) => T): T {
  const key = `${kind}|${locale()}|${JSON.stringify(options)}`;
  if (!made.has(key)) made.set(key, make(locale()));
  return made.get(key) as T;
}
const dtf = (o: Intl.DateTimeFormatOptions) => cached("dt", o, (l) => new Intl.DateTimeFormat(l, o));
const rtf = (o: Intl.RelativeTimeFormatOptions) => cached("rt", o, (l) => new Intl.RelativeTimeFormat(l, o));

const MIN = 60_000,
  HOUR = 60 * MIN,
  DAY = 24 * HOUR;
const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();

/** 1,234.5 / 1.234,5. `options` as Intl.NumberFormat takes them (style "percent", "unit", maximumFractionDigits…). */
export const formatNumber = (n: number, options: Intl.NumberFormatOptions = {}) =>
  cached("n", options, (l) => new Intl.NumberFormat(l, options)).format(n);

/** "3 Dec" (and the year when it isn't this one), or as `options` say. */
export function formatDate(at: number | Date, options?: Intl.DateTimeFormatOptions) {
  const d = new Date(at);
  return dtf(
    options || {
      day: "numeric",
      month: "short",
      ...(d.getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }),
    },
  ).format(d);
}

/** "14:05" or "2:05 PM", as the language writes the time of day. */
export const formatTime = (at: number | Date) => dtf({ hour: "2-digit", minute: "2-digit" }).format(new Date(at));

/** "3 Dec 2026, 14:05": a moment in full (a tooltip, a commit). */
export const formatDateTime = (
  at: number | Date,
  options: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "short" },
) => dtf(options).format(new Date(at));

/** The time today, else the date: a list's column of when (mail, files). */
export const formatWhen = (at: number | Date) => (sameDay(new Date(at), new Date()) ? formatTime(at) : formatDate(at));

/** "now", "5 minutes ago", "yesterday", "3 weeks ago", "in 2 hours": always relative, in the largest unit that fits. */
export function formatRelative(at: number, style: Intl.RelativeTimeFormatStyle = "long") {
  const ms = at - Date.now(),
    abs = Math.abs(ms),
    f = rtf({ numeric: "auto", style });
  if (abs < MIN) return f.format(0, "second");
  if (abs < HOUR) return f.format(Math.round(ms / MIN), "minute");
  if (abs < DAY) return f.format(Math.round(ms / HOUR), "hour");
  if (abs < 7 * DAY) return f.format(Math.round(ms / DAY), "day");
  if (abs < 30 * DAY) return f.format(Math.round(ms / (7 * DAY)), "week");
  if (abs < 365 * DAY) return f.format(Math.round(ms / (30 * DAY)), "month");
  return f.format(Math.round(ms / (365 * DAY)), "year");
}

/** "now", "5 min. ago", "3 hr. ago" within a day, then the date ("3 Dec"): a list's "last changed". */
export function formatAgo(at: number) {
  return Date.now() - at < DAY ? formatRelative(at, "short") : formatDate(at);
}

/** The narrowest: "5m", "2h" (in German "5 Min.", "2 Std."), the weekday within six days, then "3 Dec". The time in a
 *  row of the left bar. Under a minute it's `now`: the caller's word for it (a key, so it's translated). */
export function formatShortAgo(at: number, now: string) {
  const mins = Math.floor((Date.now() - at) / MIN);
  if (mins < 1) return now;
  if (mins < 60) return formatNumber(mins, { style: "unit", unit: "minute", unitDisplay: "narrow" });
  if (mins < 60 * 24)
    return formatNumber(Math.floor(mins / 60), { style: "unit", unit: "hour", unitDisplay: "narrow" });
  return mins < 60 * 24 * 6
    ? dtf({ weekday: "short" }).format(new Date(at))
    : dtf({ day: "numeric", month: "short" }).format(new Date(at));
}

/** "a, b and c" / "a, b und c". `type: "disjunction"` for "or". */
export const formatList = (items: string[], type: Intl.ListFormatType = "conjunction") =>
  cached("l", { type }, (l) => new Intl.ListFormat(l, { type })).format(items);

/** Sorting names the way the language does (numbers by value: "file2" before "file10"). */
export const collator = () => cached("c", {}, (l) => new Intl.Collator(l, { numeric: true, sensitivity: "base" }));
