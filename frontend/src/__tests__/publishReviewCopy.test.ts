/**
 * publishReviewCopy.test.ts
 *
 * The publish review screen asked for 44 strings that no catalogue had, in any language, so it
 * rendered its own key paths on screen - to English users too. Those strings are written now, in
 * all thirteen languages. This test checks they exist, that they interpolate as the component calls
 * them (the component passes { count }, which i18next treats as a plural request), and that the
 * runtime answers with language rather than with the key.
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

const KEYS = [
  'captionErrorRequired', 'captionOptional', 'captionRequired', 'captionPlaceholder',
  'captionA11yOptional', 'captionA11yRequired', 'captionLimitHint', 'captionCountHint', 'captionCountLabel',
  'previewPage', 'previewComposition', 'previewOpenHint', 'coverPage', 'usePageAsCover', 'setAsCoverHint',
  'audienceLabel', 'audienceHint', 'audiencePublic', 'audiencePrivate', 'audienceOptionHint',
  'audiencePublicHint', 'audiencePrivateHint', 'allowReplies', 'allowRepliesHint', 'allowReactions',
  'allowReactionsHint', 'publishTime', 'publishTimeHint', 'shareNow', 'scheduleForLater', 'timingHint',
  'now', 'later', 'publishAt', 'goesLive', 'offlineBanner', 'schedulePost', 'schedulePostHint',
  'schedule', 'sharePublicHint', 'sharePrivateHint', 'saveDraft', 'saveDraftHint', 'pickFutureTime',
];

/** Short choice labels that are legitimately the same word in several languages. */
const SHARED_LABELS = new Set(['Public', 'Private', 'Now', 'Later', 'Schedule']);

const slotsIn = (text: string) => (text.match(/\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g) ?? []).map((s) => s.replace(/[{} ]/g, '')).sort().join(',');

function review(locale: SupportedLocale): Map<string, string> {
  const doc = JSON.parse(readFileSync(`${FRONTEND}src/i18n/locales/${locale}.json`, 'utf8')) as {
    creator?: { publish?: { review?: Record<string, unknown> } };
  };
  const group = doc.creator?.publish?.review ?? {};
  return new Map(Object.entries(group).filter(([, v]) => typeof v === 'string') as [string, string][]);
}

describe('the publish review screen has copy in every language the app ships', () => {
  it('the English half is 44 strings, none of them a placeholder', () => {
    const copy = review('en');
    for (const key of KEYS) {
      const value = copy.get(key);
      expect(value, `en is missing publish.review.${key}`).toBeTypeOf('string');
      expect((value ?? '').trim().length).toBeGreaterThan(1);
      expect(value, `en publish.review.${key} answers with its own key`).not.toContain('publish.review.');
    }
    expect([...copy.keys()].filter((k) => KEYS.includes(k)).length).toBe(44);
  });

  it.each<SupportedLocale>(CODES.filter((c) => c !== 'en') as SupportedLocale[])('%s is not English and keeps the same slots', (locale) => {
    const copy = review(locale);
    const english = review('en');
    for (const key of KEYS) {
      const value = copy.get(key);
      expect(value, `${locale} is missing publish.review.${key}`).toBeTypeOf('string');
      const en = english.get(key) ?? '';
      if (!SHARED_LABELS.has(en)) expect(value, `${locale}.publish.review.${key} is the English string`).not.toBe(en);
      expect(value ?? '').not.toMatch(/(^|[^{])\{[A-Za-z0-9_]+\}(?!\})/);
      expect(slotsIn(value ?? ''), `${locale}.publish.review.${key} drops or adds an interpolation`).toBe(slotsIn(en));
    }
  });

  it('no copy contradicts what the backend actually allows', () => {
    // looks.ts: canViewerAccessLook grants the creator, and everyone else only when the look is
    // published and visibility is public. "private" therefore means only you.
    const en = review('en');
    expect(en.get('audiencePrivateHint')).toBe('Only you can see this Look.');
    expect(en.get('audiencePublicHint')).toBe('Anyone can see this Look once it\u2019s published.');
    // The component's own AppDatePicker floor is now + 5 minutes; the validation says the same.
    expect(en.get('pickFutureTime')).toContain('five minutes');
    // The publish control is disabled when offline, which is what the banner says.
    expect(en.get('offlineBanner')).toContain('connection');
  });
});

describe('the strings answer through the runtime the component uses', () => {
  it('resolves in five languages instead of returning the key path', async () => {
    const expected: Array<[SupportedLocale, string]> = [
      ['de', 'Wann veröffentlichen'],
      ['ja', '投稿する時期'],
      ['ko', '게시 시점'],
      ['pt', 'Quando publicar'],
      ['ru', 'Когда публиковать'],
    ];
    for (const [locale, value] of expected) {
      await setI18nLocale(locale);
      const t = namespaceT('creator');
      expect(t('publish.review.publishTime'), locale).toBe(value);
      expect(t('publish.review.saveDraftHint'), locale).not.toBe('publish.review.saveDraftHint');
    }
  });

  it('the counted and timed strings interpolate in the language, not by concatenation', async () => {
    const cases: Array<[SupportedLocale, string, Record<string, string | number>, string]> = [
      ['en', 'publish.review.captionCountLabel', { count: 7 }, '7'],
      ['de', 'publish.review.captionCountLabel', { count: 7 }, '7'],
      ['ja', 'publish.review.captionCountLabel', { count: 7 }, '7'],
      ['zh', 'publish.review.previewPage', { index: 2, count: 5 }, '2'],
      ['es', 'publish.review.previewPage', { index: 2, count: 5 }, '2'],
      ['de', 'publish.review.usePageAsCover', { index: 3 }, '3'],
      ['ko', 'publish.review.goesLive', { time: '14:20' }, '14:20'],
      ['fr', 'publish.review.schedulePostHint', { time: '14:20' }, '14:20'],
    ];
    for (const [locale, key, options, needle] of cases) {
      await setI18nLocale(locale);
      const t = namespaceT('creator');
      const value = t(key, options);
      expect(value, `${locale} ${key} returned the key instead of a sentence`).not.toContain('publish.review.');
      expect(value, `${locale} ${key} lost the interpolated value`).toContain(needle);
    }
  });
});
