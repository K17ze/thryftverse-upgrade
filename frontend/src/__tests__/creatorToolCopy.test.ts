/**
 * creatorToolCopy.test.ts
 *
 * The drawing and cropping tools had 36 strings that existed only in English, so twelve of the
 * thirteen languages the app ships saw English text in the creator studio. This checks those strings
 * are present in every catalogue, that the English half is exactly what it was before (the English
 * was not reworded on the way through), and that the runtime answers with the user's language.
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

/** The English strings as they were before this change. A deliberate record, not a snapshot. */
const ENGLISH_ALREADY: Record<string, string> = {
  'drawing.finishingStroke': 'Finishing drawing…',
  'drawing.finishStrokeFirst': 'Finish your stroke first',
  'drawing.snapshotFailed': 'Couldn’t finish drawing. Try again',
  'drawing.retrySnapshotHint': 'Tries the drawing action again after the stroke finishes',
  'drawing.saving': 'Saving drawing…',
  'drawing.saved': 'Saved on this device',
  'drawing.saveFailed': 'Last drawing save failed',
  'drawing.discardFailed': 'Last discard save failed',
  'drawing.retrySave': 'Retry save',
  'drawing.retrySaveHint': 'Retries saving the drawing on this device',
  'drawing.changed': 'This frame changed. Close and reopen drawing to continue.',
  'drawing.done': 'Done',
  'drawing.doneHint': 'Keeps the drawing in your composition and exits',
  'drawing.canvasUnavailable': 'Your canvas is unavailable. Close and reopen drawing.',
  'drawing.close': 'Close drawing',
  'drawing.closeHint': 'Returns to the composition',
  'drawing.unavailable': 'Drawing unavailable',
  'drawing.retry': 'Try again',
  'drawing.retryHint': 'Loads the drawing engine again',
  'drawing.preparing': 'Preparing canvas',
  'drawing.hiddenPreview': 'Hidden preview',
  'drawing.hiddenPreviewHint': 'This layer is shown for editing but is not visible in the composition at this frame.',
  'drawing.discardTitle': 'Discard drawing changes?',
  'drawing.discardMessage': 'Changes since opening drawing will be lost.',
  'drawing.discard': 'Discard',
  'crop.done': 'Done',
  'crop.reset': 'Reset',
  'crop.close': 'Close',
  'crop.straighten': 'Straighten',
  'crop.rotate': 'Rotate',
  'crop.flipHorizontal': 'Flip horizontally',
  'crop.flipVertical': 'Flip vertically',
  'crop.focalPoint': 'Focal point',
  'crop.processing': 'Processing',
  'crop.loadError': "Couldn't load this image.",
  'crop.retry': 'Try again',
};
const KEYS = Object.keys(ENGLISH_ALREADY);

function creatorGroup(locale: SupportedLocale): Map<string, string> {
  const doc = JSON.parse(readFileSync(`${FRONTEND}src/i18n/locales/${locale}.json`, 'utf8')) as {
    creator?: Record<string, Record<string, unknown>>;
  };
  const found = new Map<string, string>();
  for (const group of ['drawing', 'crop']) {
    for (const [key, value] of Object.entries(doc.creator?.[group] ?? {})) {
      if (typeof value === 'string') found.set(`${group}.${key}`, value);
    }
  }
  return found;
}

describe('the drawing and crop tools speak every language the app ships', () => {
  it('the English half is byte-for-byte what it already was', () => {
    const copy = creatorGroup('en');
    for (const key of KEYS) {
      expect(copy.get(key), `en ${key} was reworded on the way through`).toBe(ENGLISH_ALREADY[key]);
    }
  });

  it('all 36 strings are in all thirteen catalogues', () => {
    for (const locale of CODES) {
      const copy = creatorGroup(locale);
      for (const key of KEYS) {
        const value = copy.get(key);
        expect(value, `${locale} is missing creator.${key}`).toBeTypeOf('string');
        expect((value ?? '').trim().length).toBeGreaterThan(1);
        expect(value ?? '').not.toContain('creator.');
        expect(value ?? '').not.toMatch(/(^|[^{])\{[A-Za-z0-9_]+\}(?!\})/);
      }
    }
  });

  it.each<SupportedLocale>(CODES.filter((c) => c !== 'en') as SupportedLocale[])('%s is not carrying the English through', (locale) => {
    const copy = creatorGroup(locale);
    for (const key of KEYS) {
      expect(copy.get(key), `${locale}.${key} is the English string`).not.toBe(ENGLISH_ALREADY[key]);
    }
  });
});

describe('the runtime reaches them from the creator namespace', () => {
  it('answers in five languages instead of English or the key', async () => {
    const expected: Array<[SupportedLocale, string, string]> = [
      ['de', 'crop.straighten', 'Begradigen'],
      ['de', 'drawing.preparing', 'Leinwand wird vorbereitet'],
      ['ja', 'crop.flipHorizontal', '左右に反転'],
      ['ja', 'drawing.discardTitle', '描画の変更を破棄しますか？'],
      ['ko', 'crop.focalPoint', '포컬 포인트'],
      ['zh', 'drawing.hiddenPreview', '隐藏的预览'],
      ['pt', 'crop.reset', 'Redefinir'],
      ['ar', 'drawing.close', 'إغلاق الرسم'],
    ];
    for (const [locale, key, value] of expected) {
      await setI18nLocale(locale);
      const t = namespaceT('creator');
      expect(t(key), `${locale} ${key}`).toBe(value);
    }
  });

  it('a long explanatory string stays inside its own language', async () => {
    await setI18nLocale('fr');
    const value = namespaceT('creator')('drawing.hiddenPreviewHint');
    expect(value).not.toBe(ENGLISH_ALREADY['drawing.hiddenPreviewHint']);
    expect(value).toContain('calque');
    expect(value).toContain('composition');
  });
});
