/**
 * Ownership units are counts of a real thing. A count of 1,234 units has to read as a count to the
 * person holding them, and the Co-Own surfaces - order book, position card, ownership panel, prospectus,
 * asset dossier, depth chart - used to pass 'en-GB' into every one of them by hand.
 *
 * Two of these tests are source gates rather than behaviour tests. The migration was a mechanical
 * rewrite across thirteen files, and a rewrite that leaves a call site behind or adds a call without its
 * import is exactly the failure mode a mechanical rewrite has.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { formatFullCount } from '../utils/numberFormat';
import { readerLocale } from '../utils/readerLocale';

const COOWN_DIRS = [
  fileURLToPath(new URL('../components/coown', import.meta.url)),
  fileURLToPath(new URL('../components/coown/asset-detail', import.meta.url)),
];

function sources(dir: string): string[] {
  return readdirSync(dir)
    .filter((name) => name.endsWith('.tsx') || name.endsWith('.ts'))
    .map((name) => join(dir, name));
}

describe('a count of ownership units groups the way the reader reads it', () => {
  it('groups 1,234 units for a reader on English', () => {
    expect(formatFullCount(1234, 'en')).toBe('1,234');
  });

  it('groups 1.234 units for a reader on Deutsch', () => {
    expect(formatFullCount(1234, 'de')).toBe('1.234');
  });

  it('follows Spanish grouping rules rather than inventing one rule for everyone', () => {
    expect(formatFullCount(1234, 'es')).toBe('1234');
    expect(formatFullCount(12345, 'es')).toBe('12.345');
  });

  it('defaults to the locale the reader is actually reading in', () => {
    const locale = readerLocale();
    expect(formatFullCount(12345)).toBe(formatFullCount(12345, locale));
  });

  it('refuses to render a count that is not a count', () => {
    expect(formatFullCount(Number.NaN)).toBe('0');
    expect(formatFullCount(-4)).toBe('0');
    expect(formatFullCount(1234.9)).toBe('1,234');
  });
});

describe('the Co-Own surfaces no longer decide grouping for themselves', () => {
  const files = COOWN_DIRS.flatMap(sources);

  it('no Co-Own file passes a hand-picked locale to group a count', () => {
    const offenders = files.filter((file) => {
      const source = readFileSync(file, 'utf8');
      return /\.toLocaleString\(['"][a-z]{2}(?:-[A-Z]{2})?['"]\s*\)/.test(source);
    });
    expect(offenders).toEqual([]);
  });

  it('every Co-Own file that groups a count imports the shared formatter', () => {
    const offenders = files.filter((file) => {
      const source = readFileSync(file, 'utf8');
      const calls = /formatFullCount\(/.test(source);
      const imports = /from '[^']*utils\/numberFormat'/.test(source);
      return calls !== imports;
    });
    expect(offenders).toEqual([]);
  });

  it('dates and currency amounts are still formatted by their own rules, not by this one', () => {
    // The migration deliberately left these alone: a date is a moment and a currency amount carries its
    // currency's convention. Both belong to a different decision than grouping a count.
    //
    // The proof this test used was the presence of a hand-written `toLocaleString('en-GB', {…})` still
    // sitting in a Co-Own file. That proof expired when the last of them moved: a GBP amount now goes
    // through `utils/currency` and a date asks `readerLocale()` where the reader is, which is the
    // outcome the migration was for. Asserting the rule rather than the residue is the same guard with
    // a reason that cannot expire - a hand-picked country is what this test is against.
    const handPickedCountry = files.filter((file) => {
      const source = readFileSync(file, 'utf8');
      return /\.toLocaleString\(['"][a-z]{2}(?:-[A-Z]{2})?['"],/.test(source);
    });
    expect(handPickedCountry).toEqual([]);

    const datesThatAskTheReader = files.filter((file) => {
      return /\.toLocaleString\(readerLocale\(\)/.test(readFileSync(file, 'utf8'));
    });
    expect(datesThatAskTheReader.length).toBeGreaterThan(0);

    const amountsThatCarryTheirCurrency = files.filter((file) => {
      return /from '[^']*utils\/currency'/.test(readFileSync(file, 'utf8'));
    });
    expect(amountsThatCarryTheirCurrency.length).toBeGreaterThan(0);
  });
});
