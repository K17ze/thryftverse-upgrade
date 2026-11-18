import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  transactionErrorText,
  type TransactionError,
} from '../utils/transactionSheetLogic';

const LOGIC = readFileSync(
  fileURLToPath(new URL('../utils/transactionSheetLogic.ts', import.meta.url)),
  'utf8',
);
const EN = JSON.parse(
  readFileSync(
    fileURLToPath(new URL('../i18n/locales/en.json', import.meta.url)),
    'utf8',
  ),
) as { commerce: { transaction: Record<string, string> } };

const SHEETS = [
  '../components/ui/BidSheet.tsx',
  '../components/ui/BuyNowSheet.tsx',
  '../components/ui/PreBidSheet.tsx',
].map((rel) => ({
  rel,
  src: readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8'),
}));

describe('transactionErrorText', () => {
  it('resolves keyed errors through commerce.transaction.* with params', () => {
    const calls: Array<{ key: string; options?: Record<string, unknown> }> = [];
    const t = (key: string, options?: Record<string, unknown>) => {
      calls.push({ key, options });
      return `translated:${key}`;
    };
    const error: TransactionError = {
      kind: 'below_minimum',
      message: 'Bid must be at least £10.00.',
      messageKey: 'bidBelowMin',
      messageParams: { symbol: '£', amount: '10.00' },
      canRetry: true,
      transactionPossible: true,
      isAmbiguous: false,
    };
    expect(transactionErrorText(t, error)).toBe('translated:transaction.bidBelowMin');
    expect(calls).toEqual([
      { key: 'transaction.bidBelowMin', options: { symbol: '£', amount: '10.00' } },
    ]);
  });

  it('falls back to the raw message for server/caller-authored errors', () => {
    const t = () => 'SHOULD-NOT-BE-CALLED';
    const serverError: TransactionError = {
      kind: 'unknown_backend',
      message: 'Auction is in a weird state',
      canRetry: false,
      transactionPossible: false,
      isAmbiguous: true,
    };
    expect(transactionErrorText(t, serverError)).toBe('Auction is in a weird state');
  });
});

describe('transaction error i18n coverage', () => {
  it('every messageKey literal in the mapper resolves in en.json', () => {
    const keys = [...LOGIC.matchAll(/messageKey: '([a-zA-Z]+)'/g)].map((m) => m[1]);
    expect(keys.length).toBeGreaterThanOrEqual(20);
    const unique = [...new Set(keys)];
    const missing = unique.filter((k) => !(k in EN.commerce.transaction));
    expect(missing).toEqual([]);
  });

  it('interpolation params used by keys exist as {{placeholders}} in en.json', () => {
    // Every messageKey that ships messageParams must expose matching
    // {{placeholders}} in its locale string, or i18next drops the value.
    for (const key of ['bidBelowMin', 'preBidBelowMin', 'minChangedAmount']) {
      const value = EN.commerce.transaction[key];
      expect(value).toContain('{{symbol}}');
      expect(value).toContain('{{amount}}');
    }
  });

  it('the only unkeyed message site is the server/caller fallback', () => {
    const unkeyed = LOGIC
      .split('\n')
      .filter((l) => /^\s*message: /.test(l) && !/messageKey|parsedMessage \|\||minimumDisplay != null|parsedCode ===/.test(l));
    // Interface declaration `message: string;` and the fallbackMessage site are the only allowed unkeyed lines.
    expect(unkeyed.every((l) => /message: string;|message: parsedMessage \|\| fallbackMessage/.test(l))).toBe(true);
  });

  it.each(SHEETS.map((s) => [s.rel, s.src] as const))(
    '%s renders errors through transactionErrorText, never raw error.message',
    (_rel, src) => {
      expect(src).not.toContain('{error.message}');
      expect(src).toContain('transactionErrorText(t, error)');
      expect(src).toContain('useAppTranslation');
    },
  );
});
