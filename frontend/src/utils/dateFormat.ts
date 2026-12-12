// Centralised date formatting utilities.
// The locale is resolved from the reader: the language they chose, plus their device's region when that
// region belongs to the language being read (see utils/readerLocale). A date is read, not owned - a
// reader on Deutsch writes 15.10.2026 and a reader on US English writes 10/15/2026, and neither is a
// setting to be overridden by the app's country of origin. Callers may still pass an explicit locale for
// a fixed-format artefact such as a receipt or an export.
//
// Relative-time strings ("Just now", "5m ago", "Today", "Yesterday") use
// `Intl.RelativeTimeFormat` when available, falling back to English for
// older runtimes. This ensures locale-correct pluralisation and phrasing
// without hardcoded English strings.

import { readerLocale } from './readerLocale';

// Cache RelativeTimeFormat instances per locale — construction is expensive.
// On Hermes (React Native's JS engine), Intl.RelativeTimeFormat may not
// exist. We guard for that and fall back to a manual formatter.
type RtfLike = { format(value: number, unit: string): string };
const rtfCache = new Map<string, RtfLike>();

const FALLBACK_RTF: RtfLike = {
  format(value: number, unit: string): string {
    const abs = Math.abs(value);
    const isPast = value < 0;
    switch (unit) {
      case 'second':
        return 'just now';
      case 'minute':
        return isPast ? `${abs}m ago` : `in ${abs}m`;
      case 'hour':
        return isPast ? `${abs}h ago` : `in ${abs}h`;
      case 'day':
        if (value === 0) return 'today';
        if (value === -1) return 'yesterday';
        return isPast ? `${abs}d ago` : `in ${abs}d`;
      default:
        return isPast ? `${abs} ${unit} ago` : `in ${abs} ${unit}`;
    }
  },
};

function getRelativeTimeFormatter(locale: string): RtfLike {
  const cached = rtfCache.get(locale);
  if (cached) return cached;
  let formatter: RtfLike;
  if (typeof Intl !== 'undefined' && typeof Intl.RelativeTimeFormat !== 'undefined') {
    formatter = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
  } else {
    formatter = FALLBACK_RTF;
  }
  rtfCache.set(locale, formatter);
  return formatter;
}

/**
 * Parse a server timestamp into a valid Date, returning null for invalid input.
 *
 * The backend emits Postgres `::text` timestamps ('2026-07-28 12:34:56.789+00')
 * alongside ISO-8601. The space separator and bare ±HH offset are
 * implementation-defined for `Date.parse` — Hermes (Android) returns NaN,
 * which silently breaks status derivation (NaN <= now is always false).
 * Normalize to ISO before constructing the Date.
 */
export function parseServerDate(value: string | Date | number | null | undefined): Date | null {
  if (value == null) return null;
  let normalized: string | Date | number = value;
  if (typeof value === 'string') {
    normalized = value
      .replace(/^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})/, '$1T$2')
      .replace(/([+-]\d{2})(\d{2})$/, '$1:$2')
      .replace(/([+-]\d{2})$/, '$1:00');
  }
  const d = normalized instanceof Date ? normalized : new Date(normalized);
  return Number.isFinite(d.getTime()) ? d : null;
}

function toDate(value: string | Date | number): Date | null {
  return parseServerDate(value);
}

/**
 * The reader's own calendar day for an instant, as `YYYY-MM-DD`, or null when there is no readable instant.
 *
 * This is the app's single definition of "the same day". Anything that groups content by day — a
 * conversation thread's separators, a shared-media library's sections, a day's ledger rows — compares
 * through here, because two surfaces of one feature splitting the same message onto different days is not
 * a formatting difference, it is the same message being in two places.
 *
 * The day belongs to the reader's clock, not to UTC: a message sent at 23:40 local belongs to that
 * evening even though the instant is already the next day in UTC. `parseServerDate` normalises the
 * backend's non-ISO forms first, which is what makes the instant readable at all on Hermes.
 */
export function localDayKey(value: string | Date | number | null | undefined): string | null {
  const d = parseServerDate(value);
  if (!d) return null;
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${month}-${day}`;
}

/**
 * Whole calendar days between two instants on the reader's clock, positive when `from` is in the past.
 *
 * Measured between local midnights and rounded, because the span between two midnights is 24 hours plus
 * or minus a daylight-saving hour. Dividing an un-rounded span by 86400000 makes a DST boundary a
 * non-boundary, which is how a day header goes missing for one day every year.
 */
function localDayGap(from: Date, to: Date): number {
  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  return Math.round((startOfDay(to) - startOfDay(from)) / 86400000);
}

/**
 * "Today" or "Yesterday" in the language being read, or null for any other day.
 *
 * Every surface that labels a day takes the phrase from here. It comes from
 * `Intl.RelativeTimeFormat`, which declines it and pluralises it correctly in the reader's language;
 * a hardcoded "Today" in a component is English on every phone in the app's other twelve languages.
 */
function relativeDayLabel(d: Date, locale: string): string | null {
  const gap = localDayGap(d, new Date());
  // Only these two days have a relative name in a heading. A future-dated message — a clock that has
  // drifted — gets its date, not a promise about tomorrow.
  if (gap !== 0 && gap !== 1) return null;
  return getRelativeTimeFormatter(locale).format(-gap, 'day');
}

/**
 * "12 Aug" — day + short month. Omits year when same year as now.
 * Use for list rows, timestamps, and compact metadata.
 */
export function formatShortDate(value: string | Date | number, locale: string = readerLocale()): string {
  const d = toDate(value);
  if (!d) return '';
  const now = new Date();
  const sameYear = d.getFullYear() === now.getFullYear();
  return d.toLocaleDateString(locale, sameYear
    ? { day: 'numeric', month: 'short' }
    : { day: 'numeric', month: 'short', year: 'numeric' });
}

/**
 * "12 Aug 2026" — day + short month + full year.
 * Use for receipts, order details, and formal records.
 */
export function formatFullDate(value: string | Date | number, locale: string = readerLocale()): string {
  const d = toDate(value);
  if (!d) return '';
  return d.toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' });
}

/**
 * "15 Sept 2026" — a CIVIL BUSINESS DATE, not an instant.
 *
 * Business-date contract: financial date fields such as a distribution's
 * record date, ex-date and payable date name a calendar day ("the record
 * date is 15 September"), not a moment in time. The backend transmits them
 * as UTC-midnight instants ('2026-09-15T00:00:00Z') or bare dates
 * ('2026-09-15'). Formatting them in the device timezone is a defect — in
 * America/Chicago that instant renders as the previous day, misstating a
 * legal/financial deadline.
 *
 * This formatter always renders the UTC calendar date: the leading
 * YYYY-MM-DD date part is authoritative when present, and non-ISO input
 * falls back to a parsed Date formatted with `timeZone: 'UTC'`. Do NOT use
 * this for actual instants (message timestamps, "last updated") — those
 * belong to the local-time formatters above.
 */
export function formatBusinessDate(value: string | Date | number, locale: string = readerLocale()): string {
  let d: Date | null = null;
  if (typeof value === 'string') {
    const datePart = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (datePart) {
      d = new Date(Date.UTC(Number(datePart[1]), Number(datePart[2]) - 1, Number(datePart[3])));
    }
  }
  if (!d) {
    d = toDate(value);
  }
  if (!d) return '';
  return d.toLocaleDateString(locale, {
    timeZone: 'UTC',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

/**
 * "12 August 2026" — day + long month + full year.
 * Use for section headers and prominent date labels.
 */
export function formatLongDate(value: string | Date | number, locale: string = readerLocale()): string {
  const d = toDate(value);
  if (!d) return '';
  return d.toLocaleDateString(locale, { day: 'numeric', month: 'long', year: 'numeric' });
}

/**
 * "November 2026" — the month band above a group of rows.
 *
 * The year stays, and that is the difference from a day label. A month band heads
 * a ledger section, a statement group, a membership date: the reader quotes it
 * back ("paid in November 2025"), so a band that says only "November" stops being
 * quotable the moment the list crosses a year. Naming a *day* is `formatDayLabel`
 * (a record) or `formatDaySeparator` (a browsed stream); naming the month a group
 * of rows belongs to is this.
 *
 * An unreadable value returns the empty string. A heading is never a raw
 * timestamp: printing the value that could not be parsed puts an internal storage
 * spelling on a money surface, where it reads as a figure the reader cannot trust.
 */
export function formatMonthHeading(value: string | Date | number, locale: string = readerLocale()): string {
  const d = toDate(value);
  if (!d) return '';
  return d.toLocaleDateString(locale, { month: 'long', year: 'numeric' });
}

/**
 * "Mar 2026" — the compact twin of `formatMonthHeading`.
 *
 * For a month that has to sit beside other text: a status line on a position
 * card, a rail label, a chart band. It is the same band named shorter, not a
 * different band, which is why it lives next to the long form rather than being
 * assembled from `toLocaleDateString` options at the call site. Where the month is
 * the heading itself — a ledger band, a membership line — use `formatMonthHeading`
 * and its full month name.
 *
 * The same short/long pair the day formats already keep (`formatShortDate` /
 * `formatLongDate`), applied to the band a month belongs to.
 */
export function formatShortMonthHeading(value: string | Date | number, locale: string = readerLocale()): string {
  const d = toDate(value);
  if (!d) return '';
  return d.toLocaleDateString(locale, { month: 'short', year: 'numeric' });
}

/**
 * "14:30" — 24-hour time without seconds.
 * Use for message timestamps and time-of-day metadata.
 */
export function formatTime(value: string | Date | number, locale: string = readerLocale()): string {
  const d = toDate(value);
  if (!d) return '';
  return d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
}

/**
 * "12 Aug · 14:30" — short date + time.
 * Use for trade history, ledger rows, and inline timestamps.
 */
export function formatShortDateTime(value: string | Date | number, locale: string = readerLocale()): string {
  const d = toDate(value);
  if (!d) return '';
  return `${formatShortDate(d, locale)} · ${formatTime(d, locale)}`;
}

/**
 * "12 Aug, 14:30" — a date and time that has to read correctly **inside a sentence**.
 *
 * `formatShortDateTime` puts a separator between the date and the time because it is a row value: a ledger
 * line, a receipt row, a chart label. A deadline in prose is the opposite case — "You won. Pay by 12 Aug,
 * 14:30." — and a middle dot in the middle of that sentence is a formatting artefact a reader can see.
 * The year is left out on purpose: what this format is used for (a payment deadline, an auction's second
 * chance, the moment a quote was observed) is read as "later today or in the next few days", and putting a
 * year in that sentence implies a date years away. `formatFullDateTime` keeps the year, and a receipt uses
 * it — a record is read later, and then the year is the point.
 *
 * The reference apps keep these as *named formats* rather than option lists assembled at the call site.
 * `com.ebay.mobile.cashintheattic.impl.domain.DateFormatterImpl` exposes one method,
 * `formatDayMonthYear$default(DateFormatterImpl, java.util.Date): String` — the caller passes the instant
 * and nothing else, the format belongs to the implementation. `com.ebay.mobile.businesscomponent.upgpriceinsights.impl.data
 * .PriceInsightsDateFormattingKt` holds two of them as fields, `shortMonthNoYear` and `shortMonthWithYear`,
 * each a `java.lang.ThreadLocal<java.text.SimpleDateFormat>` — one per variant, cached per thread because a
 * formatter is not thread-safe and rebuilding one per call is the cost — with
 * `toShortMonthNoYear(java.util.Date): String` (class summary evidence
 * ev_7c57a02cded0dd217aa341e4d49dee17aba94a529a23855039fc10bd1bf695d0, and the DateFormatterImpl summary
 * recorded alongside it). Same decision, same shape: the format has a name and a reason, the caller supplies
 * only the instant and the reader's locale, and the formatter itself is built once by this module.
 */
export function formatDeadlineDateTime(value: string | Date | number, locale: string = readerLocale()): string {
  const d = toDate(value);
  if (!d) return '';
  return `${formatShortDate(d, locale)}, ${formatTime(d, locale)}`;
}

/**
 * "12 Aug 2026, 14:30" — full date + time.
 * Use for detailed records, receipts, and audit trails.
 */
export function formatFullDateTime(value: string | Date | number, locale: string = readerLocale()): string {
  const d = toDate(value);
  if (!d) return '';
  return d.toLocaleString(locale, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/**
 * Relative time using Intl.RelativeTimeFormat for locale-correct phrasing.
 * Produces "just now", "5 minutes ago", "3 hours ago", "2 days ago", etc.
 * in the user's locale. Falls back to formatShortDate for anything older
 * than 7 days.
 * Use for conversation lists, notifications, and activity feeds.
 */
export function formatRelativeTime(value: string | Date | number, locale: string = readerLocale()): string {
  const d = toDate(value);
  if (!d) return '';
  const now = new Date();
  const diffMs = now.getTime() - d.getTime();
  const diffMin = Math.floor(diffMs / 60000);
  const diffHr = Math.floor(diffMin / 60);
  const diffDay = Math.floor(diffHr / 24);

  const rtf = getRelativeTimeFormatter(locale);

  if (diffMin < 1) return rtf.format(0, 'second');   // "just now" / "just now" (auto)
  if (diffMin < 60) return rtf.format(-diffMin, 'minute');  // "5 minutes ago"
  if (diffHr < 24) return rtf.format(-diffHr, 'hour');      // "3 hours ago"
  if (diffDay < 7) return rtf.format(-diffDay, 'day');      // "2 days ago"
  return formatShortDate(d, locale);
}

/**
 * "Today", "Yesterday", or "12 August 2026" — a day named as a civil date.
 *
 * Use where a day is a *record*: a wallet ledger's group header, a statement
 * row, anything a reader may quote back later. A heading a person is quoting
 * needs the date itself, not "Thursday".
 *
 * A day heading in something being *browsed* — a message thread, a media
 * library — is `formatDaySeparator`, which keeps the relative window and then
 * gives the weekday for recent days and a short date for older ones. Same
 * relative wording, different tail, because the reading distance differs.
 */
export function formatDayLabel(value: string | Date | number, locale: string = readerLocale()): string {
  const d = toDate(value);
  if (!d) return '';
  const relative = relativeDayLabel(d, locale);
  if (relative) return relative;
  return formatLongDate(d, locale);
}

/**
 * "Today", "Yesterday", "Thursday", or "12 Aug" — the label above one day's messages in a thread.
 *
 * A conversation is a list grouped by day, so its headings take the same relative wording as every other
 * day heading. What differs from `formatDayLabel` is what comes after the relative window, and the reason
 * is the reading distance: a thread is scrolled back through weeks of one conversation, and a full civil
 * date on every heading repeats a year that is not in doubt and turns a scan into reading. So the
 * recent-but-not-yesterday window gets the weekday name — the answer someone is actually asking when they
 * scroll a chat — and anything older gets `formatShortDate`, which carries the year only once the thread
 * crosses into another year. The weekday is long rather than short because this is a heading, not a table
 * column, and every language declines it correctly through Intl.
 *
 * Use for day separators in message threads. A message's own time belongs to `formatTime`.
 */
export function formatDaySeparator(value: string | Date | number, locale: string = readerLocale()): string {
  const d = toDate(value);
  if (!d) return '';
  const relative = relativeDayLabel(d, locale);
  if (relative) return relative;
  const gap = localDayGap(d, new Date());
  if (gap > 1 && gap < 7) {
    return d.toLocaleDateString(locale, { weekday: 'long' });
  }
  return formatShortDate(d, locale);
}

/**
 * Time if today, otherwise short date.
 * Use for conversation list timestamps and activity indicators.
 */
export function formatActivityTimestamp(value: string | Date | number, locale: string = readerLocale()): string {
  const d = toDate(value);
  if (!d) return '';
  const today = new Date();
  if (d.toDateString() === today.toDateString()) {
    return formatTime(d, locale);
  }
  return formatShortDate(d, locale);
}

/**
 * "2 Mar – 18 Apr" — compact range for evidence/freshness windows
 * (e.g. sold-comparables dateFrom/dateTo). Each endpoint uses
 * formatShortDate semantics: the year is only shown when the date is
 * not in the current year, so stale windows can't masquerade as recent.
 *
 * Degrades without inventing data: a window collapsing to one rendered
 * day (single comp, or same-day bounds) returns a single date; a single
 * usable endpoint returns that endpoint alone; nothing usable returns
 * '' so callers can omit the caption entirely.
 */
export function formatDateRange(
  from: string | Date | number | null | undefined,
  to: string | Date | number | null | undefined,
  locale: string = readerLocale(),
): string {
  const a = from != null ? formatShortDate(from, locale) : '';
  const b = to != null ? formatShortDate(to, locale) : '';
  if (!a && !b) return '';
  if (!a || !b || a === b) return a || b;
  return `${a} – ${b}`;
}
