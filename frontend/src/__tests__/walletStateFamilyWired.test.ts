/**
 * walletStateFamilyWired.test.ts
 *
 * The `stateCopy` family for wallet surfaces - loading, empty, emptyFiltered, error,
 * errorRecovery, offline, stale - has been in the English catalogue for a long time and nothing
 * rendered it, while the payout-history screen, the seller-earnings screen and the wallet error
 * view each carried their own English sentences. Three of those surfaces now read the family, and
 * the family is written in the twelve languages that did not have it, in the words this app
 * already uses for those objects elsewhere (settings.rows.payoutAccountSubtitle,
 * commerce.checkout.useWalletBalance, common.buttons.refresh).
 *
 * The English half is asserted unchanged: a translation commit may not rewrite the sentence it
 * moves.
 *
 * @see docs/flagship-elevation/IMPLEMENTATION-LOG.md
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { namespaceT } from '../i18n';
import { setI18nLocale } from '../i18n/i18n';

const FRONTEND = fileURLToPath(new URL('../../', import.meta.url));
const CODES = ['en', 'es', 'fr', 'de', 'ar', 'hi', 'zh', 'pt', 'ja', 'ru', 'tr', 'ko', 'id'] as const;
type SupportedLocale = (typeof CODES)[number];

const KEYS = ['loading', 'empty', 'emptyFiltered', 'error', 'errorRecovery', 'offline', 'stale'];

/** What en.json already held for this family. Unchanged by this round. */
const ENGLISH_ALREADY: Record<string, string> = {
  loading: 'Loading your wallet',
  empty: 'No transactions yet. Your earnings and payouts will appear here.',
  emptyFiltered: 'No transactions match this filter. Try a different type.',
  error: 'Couldn\'t load your wallet. Check your connection and try again.',
  errorRecovery: 'Check your connection and try again.',
  offline: 'You\'re offline. Your balance will sync when you reconnect.',
  stale: 'Your balance may be outdated. Refresh to see the latest.',
};

function stateCopy(locale: SupportedLocale): Map<string, string> {
  const doc = JSON.parse(readFileSync(`${FRONTEND}src/i18n/locales/${locale}.json`, 'utf8')) as { stateCopy?: unknown };
  const out = new Map<string, string>();
  const walk = (node: unknown, prefix: string) => {
    if (typeof node === 'string') { out.set(prefix, node); return; }
    if (!node || typeof node !== 'object') return;
    for (const [key, value] of Object.entries(node as Record<string, unknown>)) walk(value, prefix ? `${prefix}.${key}` : key);
  };
  walk(doc.stateCopy, '');
  return out;
}

const source = (relative: string) => readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8');

describe('the wallet state family exists in every language the app ships', () => {
  it.each<SupportedLocale>(CODES)('%s carries all seven wallet state strings', (locale) => {
    const copy = stateCopy(locale);
    for (const key of KEYS) {
      const value = copy.get(`wallet.${key}`);
      expect(value, `${locale} is missing wallet.${key}`).toBeTypeOf('string');
      // A phrase, not a placeholder word. Scripts with fewer code points for the same sentence
      // (zh, ja, ko) are not a defect, so this is a floor, not a length expectation.
      expect((value ?? '').trim().length).toBeGreaterThanOrEqual(8);
    }
  });

  it.each<SupportedLocale>(CODES)('%s leaves the English wording where it already was', (locale) => {
    const copy = stateCopy(locale);
    for (const key of KEYS) {
      const value = copy.get(`wallet.${key}`) ?? '';
      if (locale === 'en') expect(value).toBe(ENGLISH_ALREADY[key]);
      else expect(value, `${locale}.wallet.${key} is the English string`).not.toBe(ENGLISH_ALREADY[key]);
    }
  });

  it.each<SupportedLocale>(CODES.filter((c) => c !== 'en') as SupportedLocale[])('%s writes it in its own words, with no unfilled slot', (locale) => {
    const copy = stateCopy(locale);
    for (const key of KEYS) {
      const value = copy.get(`wallet.${key}`) ?? '';
      expect(value.match(/(^|[^{])\{[A-Za-z0-9_]+\}(?!\})/g) ?? [], `${locale}.wallet.${key} has a single-brace slot`).toEqual([]);
      expect(value.match(/\{\{\s*[A-Za-z0-9_]+\s*\}\}/g) ?? [], `${locale}.wallet.${key} should not need an interpolation`).toEqual([]);
    }
  });

  it('resolves at call time in the language the app is running in', async () => {
    const expected: Array<[SupportedLocale, string, string]> = [
      ['de', 'Deine Geldbörse konnte nicht geladen werden. Prüfe deine Verbindung und versuche es erneut.', 'Deine Geldbörse wird geladen'],
      ['ja', 'ウォレットを読み込めませんでした。接続を確認してもう一度お試しください。', 'ウォレットを読み込み中'],
      ['ko', '지갑을 불러올 수 없습니다. 연결을 확인한 후 다시 시도해 주세요.', '지갑을 불러오는 중'],
      ['pt', 'Não foi possível carregar sua carteira. Verifique sua conexão e tente novamente.', 'Carregando sua carteira'],
      ['zh', '无法加载您的钱包。请检查您的连接后重试。', '正在加载您的钱包'],
    ];
    for (const [locale, errorCopy, loadingCopy] of expected) {
      await setI18nLocale(locale);
      const t = namespaceT('stateCopy');
      expect(t('wallet.error'), locale).toBe(errorCopy);
      expect(t('wallet.loading'), locale).toBe(loadingCopy);
      expect(t('common:buttons.retry'), locale).not.toBe('Try again');
    }
  });
});

describe('the surfaces that used to hold their own English now read that family', () => {
  const consumers = [
    '../screens/BalanceHistoryScreen.tsx',
    '../screens/SellerEarningsScreen.tsx',
    '../components/wallet/WalletStates.tsx',
  ];

  it.each(consumers)('%s resolves wallet state copy through the app i18n runtime', (relative) => {
    const text = source(relative);
    expect(text).toContain('wallet.error');
    expect(text).toContain("buttons.retry");
    expect(text).toContain('useAppTranslation');
  });

  it('no money surface still says these in English', () => {
    const removed = [
      'load history',
      'We couldn',
      'No orders yet',
      'Your order history will appear here',
      'actionLabel="Try again"',
      'Tap below to try again',
    ];
    for (const relative of consumers) {
      const text = source(relative);
      for (const literal of removed) {
        expect(text, `${relative} still contains ${literal}`).not.toContain(literal);
      }
    }
  });

  it('the payout-history screen no longer describes itself as an order history in its empty state', () => {
    const text = source('../screens/BalanceHistoryScreen.tsx');
    expect(text).toContain('t(\'wallet.empty\')');
    expect(text).not.toContain('Your order history will appear here');
  });
});
