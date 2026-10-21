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
 * "Today", "Yesterday", or a formatted date — locale-aware via
 * Intl.RelativeTimeFormat for the day-level labels.
 * Use for section headers in grouped lists.
 */
export function formatDayLabel(value: string | Date | number, locale: string = readerLocale()): string {
  const d = toDate(value);
  if (!d) return '';
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);

  const rtf = getRelativeTimeFormatter(locale);

  if (d.toDateString() === today.toDateString()) return rtf.format(0, 'day');      // "today"
  if (d.toDateString() === yesterday.toDateString()) return rtf.format(-1, 'day');  // "yesterday"
  return formatLongDate(d, locale);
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
