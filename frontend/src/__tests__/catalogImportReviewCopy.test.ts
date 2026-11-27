/**
 * catalogImportReviewCopy.test.ts
 *
 * The review workbench used to build its own sentences: `${n} ready`,
 * `${n} need attention`, `Review ${n} issue${n === 1 ? '' : 's'}`,
 * `Approve ${n} draft${n === 1 ? '' : 's'}` — five call sites appending an
 * English "s" by hand, and one of them producing "1 need attention". The copy is
 * in the catalogues now, so the sentences are selected by the language engine
 * with a `count`, which means the screens no longer control the grammar.
 *
 * What this checks is the resolution, not the spelling: that every key the
 * screen actually asks for exists in the `catalogImport` catalogue the components
 * read, that a count of one selects the singular sentence and a count of twelve
 * selects the plural one, and that no key falls through to i18next's
 * missing-key behaviour and puts a dotted path on the seller's screen.
 */
import { describe, expect, it, beforeAll } from 'vitest';

import { namespaceT, setI18nLocale } from '../i18n/i18n';

describe('catalog-import review copy', () => {
  let t: ReturnType<typeof namespaceT>;

  beforeAll(() => {
    setI18nLocale('en');
    t = namespaceT('catalogImport');
  });

  it('inflects the summary and dock sentences by count', () => {
    // The bug these forms exist to end: a batch with one incomplete item read
    // "1 need attention".
    expect(t('review.summaryAttention', { count: 1 })).toBe('1 needs attention');
    expect(t('review.summaryAttention', { count: 12 })).toBe('12 need attention');

    expect(t('review.reviewIssues', { count: 1 })).toBe('Review 1 issue');
    expect(t('review.reviewIssues', { count: 4 })).toBe('Review 4 issues');

    expect(t('review.approveDrafts', { count: 1 })).toBe('Approve 1 draft');
    expect(t('review.approveDrafts', { count: 30 })).toBe('Approve 30 drafts');

    expect(t('review.confirmBody', { count: 1 })).toBe('1 draft will be created in your shop.');
    expect(t('review.confirmBody', { count: 30 })).toBe('30 drafts will be created in your shop.');

    // A count-bearing sentence with no inflection in English carries no plural
    // pair, and must still interpolate.
    expect(t('review.summaryReady', { count: 1 })).toBe('1 ready');
    expect(t('review.summaryReady', { count: 7 })).toBe('7 ready');
  });

  it('resolves every control and state string the workbench renders', () => {
    const LITERAL_KEYS = [
      'review.tabs.ready',
      'review.tabs.needsInput',
      'review.tabs.duplicates',
      'review.tabs.excluded',
      'review.summaryEmpty',
      'review.loadFailedTitle',
      'review.loadFailedBody',
      'review.retryCta',
      'review.emptyTitle',
      'review.emptyBody',
      'review.pagination.loadingMore',
      'review.pagination.loadMoreFailed',
      'review.pagination.retry',
      'review.pagination.end',
      'review.confirmTitle',
      'review.attest.ownRights',
      'review.attest.factsAccurate',
      'review.attest.noPersonalData',
    ] as const;

    for (const key of LITERAL_KEYS) {
      const value = t(key);
      // i18next returns the key itself when a lookup misses, which would put
      // "review.attest.ownRights" on a seller's screen.
      expect(value, key).not.toBe(key);
      expect(value.trim().length, key).toBeGreaterThan(0);
    }
  });

  it('reuses the shared back control rather than re-writing it here', () => {
    const shared = namespaceT('common');
    expect(t('common:accessibility.goBack')).toBe(shared('accessibility.goBack'));
  });
});
