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
 * The second half of this file is the seller-earnings hold family - the sentences that say why a
 * sale's proceeds are not yet the seller's to withdraw. Those two facts are stated by the balances
 * read itself (`hold_reason` and `release_window_closed`, projected inside the statement that lists
 * the money, against that statement's clock). What they replace was assembled on the phone from an
 * order status and a subtraction against the device clock, including a sentence for two order
 * statuses `orders_status_check` has never admitted. Two of the eight strings are wording this app
 * already had in the flat catalogue and are asserted below as moved, not reworded.
 *
 * @see docs/flagship-elevation/IMPLEMENTATION-LOG.md
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { namespaceT, setI18nLocale } from '../i18n/i18n';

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

// ── The seller-earnings hold family ─────────────────────────────────────────
//
// The balances read states, inside the statement that lists the money, why each
// held amount is held (`hold_reason`, a CASE over the statuses
// `orders_status_check` admits) and whether its release window has closed
// (`release_window_closed`, judged against that statement's own NOW() — the same
// predicate the escrow release sweep uses). These are the sentences that say
// those facts.
//
// Two of them are wording this app already had in the flat catalogue
// (`sellerEarnings.awaitingDelivery`, `sellerEarnings.exceptionFundsOnHold`) and
// are asserted below as moved, not rewritten. The others replace sentences the
// screen assembled on the phone: "Releases in {n}d" from `Date.now()` against a
// server timestamp, "Releasing soon" as the fallback when that subtraction went
// negative, and "Under review — release paused during dispute" for an order
// status the schema has never admitted. Depop is the reason for the shape:
// `isOnHold` plus `onHoldReason` travel with the money, and a reason is only
// produced when the value says the money is on hold (com/depop/dz5.java:30-64).

const HOLD_KEYS = [
  'awaitingDelivery',
  'heldUntil',
  'releaseDue',
  'releaseNotScheduled',
  'deliveryException',
  'onHold',
  'exceptionHeld',
  'showingOfTotal',
] as const;

/** A label is allowed to be short in a script that says it in fewer marks; a
 *  sentence is not allowed to be a placeholder word in any of them. */
const MIN_LENGTH: Record<string, number> = { onHold: 3 };

/** What en.json carries for this family. Pinned: a later translation commit may
 *  not rewrite the sentence it moves. */
const EN_HOLD: Record<string, string> = {
  awaitingDelivery: 'Awaiting delivery',
  heldUntil: 'Held until {{date}}',
  releaseDue: 'Release window ended — the release is being applied',
  releaseNotScheduled: 'Delivery confirmed — release not yet scheduled',
  deliveryException: 'Exception — funds on hold pending resolution',
  onHold: 'On hold',
  exceptionHeld: 'On hold — delivery exception',
  showingOfTotal: 'Showing {{shown}} of {{total}}',
};

/** The two sentences this app already wrote, and the flat keys they lived under. */
const MOVED_FROM_FLAT: Record<string, string> = {
  awaitingDelivery: 'sellerEarnings.awaitingDelivery',
  deliveryException: 'sellerEarnings.exceptionFundsOnHold',
};

function earningsHoldCopy(locale: SupportedLocale): Map<string, string> {
  const doc = JSON.parse(
    readFileSync(`${FRONTEND}src/i18n/locales/${locale}.json`, 'utf8'),
  ) as { commerce?: { wallet?: { earnings?: unknown } } };
  const out = new Map<string, string>();
  const walk = (node: unknown, prefix: string) => {
    if (typeof node === 'string') { out.set(prefix, node); return; }
    if (!node || typeof node !== 'object') return;
    for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
      walk(value, prefix ? `${prefix}.${key}` : key);
    }
  };
  walk(doc.commerce?.wallet?.earnings, '');
  return out;
}

describe('the seller-earnings hold family exists in every language the app ships', () => {
  it.each<SupportedLocale>(CODES)('%s carries all eight hold strings', (locale) => {
    const copy = earningsHoldCopy(locale);
    for (const key of HOLD_KEYS) {
      const value = copy.get(key);
      expect(value, `${locale} is missing commerce.wallet.earnings.${key}`).toBeTypeOf('string');
      expect((value ?? '').trim().length)
        .toBeGreaterThanOrEqual(MIN_LENGTH[key] ?? 8);
    }
  });

  it.each<SupportedLocale>(CODES)('%s holds the English wording exactly as written', (locale) => {
    const copy = earningsHoldCopy(locale);
    for (const key of HOLD_KEYS) {
      const value = copy.get(key) ?? '';
      if (locale === 'en') expect(value).toBe(EN_HOLD[key]);
      else expect(value, `${locale}.earnings.${key} is the English string`).not.toBe(EN_HOLD[key]);
    }
  });

  it.each<SupportedLocale>(CODES)('%s keeps both slots and uses no single-brace slot', (locale) => {
    const copy = earningsHoldCopy(locale);
    for (const key of HOLD_KEYS) {
      const value = copy.get(key) ?? '';
      expect(
        value.match(/(^|[^{])\{[A-Za-z0-9_]+\}(?!\})/g) ?? [],
        `${locale}.earnings.${key} has a single-brace slot`,
      ).toEqual([]);
    }
    // An interpolation is part of the sentence, in every script. A translation
    // that dropped it would render "Held until" with no date and no marker.
    expect(copy.get('heldUntil') ?? '').toContain('{{date}}');
    expect(copy.get('showingOfTotal') ?? '').toContain('{{shown}}');
    expect(copy.get('showingOfTotal') ?? '').toContain('{{total}}');
  });

  it('two of the sentences are the words this app already had, moved and not rewritten', () => {
    const en = earningsHoldCopy('en');
    const flat = source('../i18n/index.ts');
    for (const [key, flatKey] of Object.entries(MOVED_FROM_FLAT)) {
      expect(flat, `the flat catalogue no longer carries ${flatKey}`).toContain(`'${flatKey}': '${en.get(key)}'`);
    }
  });

  it('the slots are filled at call time in scripts that are not Latin', async () => {
    const date = '2 November 2026, 14:30';
    const checked: SupportedLocale[] = ['de', 'ja', 'ko', 'zh', 'ar', 'ru', 'hi'];
    try {
      for (const locale of checked) {
        await setI18nLocale(locale);
        const t = namespaceT('commerce');
        const held = t('commerce:wallet.earnings.heldUntil', { date });
        expect(held, `${locale} did not fill the date slot`).toContain(date);
        expect(held, `${locale} left a slot marker on screen`).not.toContain('{{');
        const shown = t('commerce:wallet.earnings.showingOfTotal', { shown: '50', total: '61' });
        expect(shown, `${locale} did not fill the count slots`).toContain('50');
        expect(shown, `${locale} did not fill the count slots`).toContain('61');
        expect(shown).not.toContain('{{');
      }
    } finally {
      await setI18nLocale('en');
    }
  });
});

describe('the earnings surface reads the hold family instead of assembling sentences', () => {
  const screen = source('../screens/SellerEarningsScreen.tsx');
  const viewModel = source('../components/wallet/walletViewModels.ts');

  it('each held amount is described through the resolver, at the tone it earns', () => {
    expect(screen).toContain('resolveSellerEarningsHoldLine(item)');
    expect(screen).toContain('{hold.text}');
    expect(screen).toContain('getSellerEarningsExceptionHeldLabel()');
    expect(screen).toContain('getSellerEarningsTruncationNotice(');
  });

  it('the sentences it used to build are gone from the surface', () => {
    const assembled = [
      'Releases in',
      'Releasing soon',
      'Under review',
      'pending resolution',
      'Awaiting delivery',
      'Awaiting shipment',
    ];
    for (const literal of assembled) {
      expect(screen, `the screen still says ${literal}`).not.toContain(literal);
    }
  });

  it('the resolver reaches the family through the runtime module, in the namespaced form', () => {
    expect(viewModel).toContain("namespaceT('commerce')");
    expect(viewModel).toContain("t('commerce:wallet.earnings.awaitingDelivery')");
    expect(viewModel).toContain("t('commerce:wallet.earnings.deliveryException')");
    expect(viewModel).not.toMatch(/\bt\('commerce\.wallet\./);
    expect(viewModel).not.toMatch(/import \{[^}]*\bt\b[^}]*\}\s*from\s*'\.\.\/\.\.\/i18n'/);
    expect(viewModel).toMatch(/import \{ namespaceT \} from '\.\.\/\.\.\/i18n\/i18n';/);
  });
});
