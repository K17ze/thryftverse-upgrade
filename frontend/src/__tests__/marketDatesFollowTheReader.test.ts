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
  formatDeadlineDateTime,
  formatFullDate,
  formatFullDateTime,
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

describe('the wallet, convert and auction timestamps follow it too, including the files this guard did not reach', () => {
  const path = (relative: string) => fileURLToPath(new URL(relative, import.meta.url));

  it('has no option list pinned to one country left in them', () => {
    const covered = [
      '../hooks/wallet/useRateTimestamp.ts',
      '../components/wallet/ConvertReceiptStep.tsx',
      '../utils/auctionDetailLogic.ts',
      '../utils/orderDetailLogic.ts',
      '../screens/SupportTicketDetailScreen.tsx',
      '../screens/BuyerProtectionScreen.tsx',
      '../components/withdraw/WithdrawHistorySection.tsx',
      '../components/withdraw/WithdrawSuccessStep.tsx',
    ];
    for (const file of covered.map(path)) {
      const text = readFileSync(file, 'utf8');
      expect(text, file).not.toMatch(/toLocale(DateString|TimeString|String)\(['"]en-GB['"]/);
      expect(text, file).not.toMatch(/toLocale(DateString|TimeString|String)\(\s*undefined/);
      expect(text, file).not.toMatch(/toLocaleString\(\s*new Date\([^)]*\),\s*\{/);
    }
  });

  it('reaches the shared library by name, so the format is one the library knows about', () => {
    // A payment deadline appears inside a sentence - "You won. Pay by 3 Jan, 00:00." - and both halves of
    // the auction's payment states built that sentence with their own option list. The convert flow's rate
    // label and its receipt timestamp did the same while the exchange screen in the same flow used the
    // reader's locale, which is how one server-issued instant ended up drawn two ways.
    expect(readFileSync(path('../hooks/wallet/useRateTimestamp.ts'), 'utf8')).toContain('formatDeadlineDateTime(date)');
    const auction = readFileSync(path('../utils/auctionDetailLogic.ts'), 'utf8');
    expect(auction.match(/formatDeadlineDateTime\(auction\.paymentDeadlineAt\)/g)?.length).toBe(2);
    expect(readFileSync(path('../components/wallet/ConvertReceiptStep.tsx'), 'utf8')).toContain('formatFullDateTime(result.timestamp)');
    // An order timeline is a trade-history row, which is the case the library's inline format is documented
    // for; the two support screens each carried their own copy of the same full-date format, with one
    // country named in it.
    const order = readFileSync(path('../utils/orderDetailLogic.ts'), 'utf8');
    expect(order).toContain('formatShortDateTime(value) || undefined');
    expect(order).not.toMatch(/function formatTimelineDate[\s\S]{0,400}new Date\(/);
    for (const screen of ['../screens/SupportTicketDetailScreen.tsx', '../screens/BuyerProtectionScreen.tsx']) {
      const text = readFileSync(path(screen), 'utf8');
      expect(text, screen).toContain("from '../utils/dateFormat'");
      expect(text, screen).toContain('formatFullDate(');
      expect(text, screen).not.toMatch(/^function formatDate\(/m);
    }
    // The withdrawal surface carried two of its own formatters: the history row pinned one country's
    // convention for every reader, and the success receipt built an option list that stopped at the minute
    // and carried no year - while the row one screen below it carried the year. Both now use the library's
    // full-date formats, which is also what makes the two agree about the same payout.
    const withdrawHistory = readFileSync(path('../components/withdraw/WithdrawHistorySection.tsx'), 'utf8');
    expect(withdrawHistory).toContain('formatFullDate(item.createdAt)');
    expect(withdrawHistory).not.toMatch(/new Date\(item\.createdAt\)/);
    const withdrawReceipt = readFileSync(path('../components/withdraw/WithdrawSuccessStep.tsx'), 'utf8');
    expect(withdrawReceipt).toContain('formatFullDateTime(successData.createdAt)');
    expect(withdrawReceipt).not.toMatch(/toLocaleString\(/);
  });

  it('has a named format for a date inside a sentence, and a different one for a record', () => {
    const en = formatDeadlineDateTime(INSTANT, 'en-GB');
    // The hour itself is rendered in the runtime's own timezone, so the shape is what is asserted: the
    // day comes first for a British reader, the time is a 24-hour one, and the two are joined by a comma
    // because this string is read inside a sentence.
    expect(en).toMatch(/^\d{1,2} [A-Za-z]+, \d{2}:\d{2}$/);
    expect(en.startsWith('15 ')).toBe(true);
    // No separator glyph and no year: a deadline is read as "later today or in the next few days", and a
    // middle dot in the middle of "Pay by …" is a formatting artefact a reader can see.
    expect(en).not.toContain('·');
    expect(en).not.toContain('2026');
    const de = formatDeadlineDateTime(INSTANT, 'de');
    expect(de.startsWith('15.')).toBe(true);
    expect(de, de).toContain('Okt');
    expect(de).toMatch(/, \d{2}:\d{2}$/);
    // A receipt is read later, and then the year is the point: the convert receipt keeps the full form.
    expect(formatFullDateTime(INSTANT, 'en-GB')).toContain('2026');
    // The withdrawal row and its success receipt delegate to these two, so this is what a German reader of
    // the wallet actually sees: the record carries the year and reads the German way.
    const recordDe = formatFullDateTime(INSTANT, 'de');
    expect(recordDe).toContain('2026');
    expect(recordDe).toContain('Okt');
    expect(recordDe.startsWith('15.')).toBe(true);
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
