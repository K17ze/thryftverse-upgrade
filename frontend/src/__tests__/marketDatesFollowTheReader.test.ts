/**
 * A date is read, not owned. Until this round, `utils/dateFormat.ts` - the app's central date library -
 * defaulted every formatter to 'en-GB' and its own header asked callers to pass a locale instead, a
 * convention 87 call sites quietly ignored. The library now resolves the reader the same way the numbers
 * do: chosen language, plus the device region when that region belongs to the language being read.
 *
 * What is deliberately not unified: a GBP amount. This app has a stated position that a currency's
 * convention belongs to the currency, so `£…` keeps GBP conventions for every reader. Only measurements
 * - dates and chart axis values - and the platform's own unit follow the reader.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  formatBusinessDate,
  formatFullDate,
  formatRelativeTime,
  formatShortDate,
  formatTime,
} from '../utils/dateFormat';
import { readerLocale } from '../utils/readerLocale';

const INSTANT = '2026-10-15T21:05:00Z';

describe('a date is written the way its reader reads it', () => {
  it('puts the day first for a British reader and the month first for an American one', () => {
    expect(formatFullDate(INSTANT, 'en-GB')).toBe('15 Oct 2026');
    expect(formatFullDate(INSTANT, 'en-US')).toBe('Oct 15, 2026');
  });

  it('writes the same date the German way, including German month abbreviations', () => {
    expect(formatFullDate(INSTANT, 'de')).toBe('15. Okt. 2026');
  });

  it("writes the time of day the locale's way, not one country's", () => {
    expect(formatTime(INSTANT, 'en-GB')).toMatch(/^\d{2}:\d{2}$/);
    expect(formatTime(INSTANT, 'en-US')).toMatch(/pm/i);
  });

  it("phrases relative time in the reader's language", () => {
    const fiveMinutesAgo = new Date(Date.now() - 5 * 60 * 1000).toISOString();
    expect(formatRelativeTime(fiveMinutesAgo, 'de')).toContain('vor');
  });

  it('defaults to the locale the reader is actually reading in', () => {
    expect(formatShortDate(INSTANT)).toBe(formatShortDate(INSTANT, readerLocale()));
  });
});

describe('the business-date contract survives a different locale', () => {
  it('still renders the UTC calendar day, because a record date is not an instant', () => {
    // '2026-09-15' names a civil day. Formatting it in a local timezone would move it to the 14th.
    for (const locale of ['en-GB', 'en-US', 'de', 'ja']) {
      const out = formatBusinessDate('2026-09-15', locale);
      expect(out, locale).toContain('15');
      expect(out, locale).toContain('2026');
      expect(out, locale).not.toContain('14');
    }
  });
});

describe('the shared library no longer carries one country as its default', () => {
  const source = readFileSync(fileURLToPath(new URL('../utils/dateFormat.ts', import.meta.url)), 'utf8');

  it('has no hard-coded default locale left in it', () => {
    expect(source).not.toMatch(/DEFAULT_LOCALE/);
    expect(source).not.toMatch(/toLocale(DateString|TimeString|String)\(['"]en-GB['"]/);
    expect(source).toMatch(/locale: string = readerLocale\(\)/);
  });
});

describe('the Co-Own and chart surfaces ask the reader rather than assuming one', () => {
  const dirs = ['../components/coown', '../components/charts'].map((d) =>
    fileURLToPath(new URL(d, import.meta.url)),
  );

  function sources(dir: string): string[] {
    const out: string[] = [];
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, entry.name);
      if (entry.isDirectory()) out.push(...sources(p));
      else if (/\.tsx?$/.test(entry.name)) out.push(p);
    }
    return out;
  }

  it('names any locale assumption left in market data, and only allows it for currency', () => {
    const offenders: string[] = [];
    for (const file of dirs.flatMap(sources)) {
      const lines = readFileSync(file, 'utf8').split('\n');
      lines.forEach((line, i) => {
        if (!/toLocale(DateString|TimeString|String)\(['"]en-GB['"]/.test(line)) return;
        // A £ amount keeps its currency's conventions - a decision, recorded here so it cannot be
        // mistaken for an oversight. Everything else in market data should ask.
        if (line.includes('£') || line.includes('currency')) return;
        const looksMultiline = !line.includes(')');
        const block = looksMultiline ? lines.slice(i, i + 4).join('\n') : line;
        if (/FractionDigits/.test(block) && !line.includes('£')) {
          offenders.push(`${file}:${i + 1} fixed-precision amount without a currency marker`);
          return;
        }
        offenders.push(`${file}:${i + 1}`);
      });
    }
    expect(offenders).toEqual([]);
  });
});
