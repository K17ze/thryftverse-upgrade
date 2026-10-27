/**
 * stickerEmptyPayloadParity — one answer for a sticker with nothing written on
 * it.
 *
 * A document can reach a sticker with an empty text field through an import or
 * a migration (`tag: ''`, `placeName: ''`, `ctaText: ''`, an unparseable
 * `displayTime`). Three renderers read the same payload, and until now they
 * answered differently: the preview printed the raw value ('#', 'Invalid
 * Date'), the server substituted placeholder words ('Location', '#tag',
 * 'Vote'), and the on-device export declined the layer and named it.
 *
 * The rule is one rule, keyed on the resolvers in `stickerChipGeometry.ts`:
 *
 *   - the document renderers (the composer's layer components and the
 *     published `compositionRenderer` frame) draw the sticker's chrome - the
 *     pill, the glyph, the mark - and draw the missing text as nothing;
 *   - the on-device export declines the layer and names its kind, because a
 *     saved frame should not carry a sticker with nothing written on it.
 *
 * No renderer invents placeholder words, and none prints a formatter's failure
 * text. This file asserts the resolvers' null answers, the stored `label` a
 * time sticker carries, that the four layer components call the shared
 * resolvers, and that the backend renderer mirrors the same rule.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  hashtagChipText, locationChipText, linkChipText, timeChipText, formatTimeChip,
} from '../../../../modules/thryft-media-export/src/stickerChipGeometry';

const here = dirname(fileURLToPath(import.meta.url));
const src = (...segments: string[]) =>
  readFileSync(resolve(here, '../../../../..', ...segments), 'utf-8');

describe('sticker chip resolvers refuse empty fields', () => {
  it('hashtag, location and link with empty text resolve to null', () => {
    expect(hashtagChipText({ tag: '' })).toBeNull();
    expect(hashtagChipText({ tag: '   ' })).toBeNull();
    expect(hashtagChipText({})).toBeNull();
    expect(locationChipText({ placeName: '' })).toBeNull();
    expect(locationChipText({})).toBeNull();
    expect(linkChipText({ ctaText: '' })).toBeNull();
    expect(linkChipText({})).toBeNull();
  });

  it('a time sticker with an unreadable displayTime resolves to null', () => {
    expect(timeChipText({ displayTime: 'not-a-time' })).toBeNull();
    expect(timeChipText({ displayTime: '' })).toBeNull();
    expect(timeChipText({})).toBeNull();
  });
});

describe('a time sticker carries the clock the author saw', () => {
  it('a stored label wins over formatting displayTime', () => {
    // Whatever locale this engine runs, the authored string comes back verbatim.
    expect(timeChipText({ label: '9:41 AM', displayTime: 'not-a-time' })).toBe('9:41 AM');
    expect(timeChipText({ label: 'Oct 24, 9:41 AM' })).toBe('Oct 24, 9:41 AM');
    expect(timeChipText({ label: '  9:41 AM  ' })).toBe('9:41 AM');
  });

  it('a payload without a label still formats displayTime on this engine', () => {
    const fixed = new Date('2026-10-18T15:04:00.000Z');
    expect(timeChipText({ displayTime: fixed.toISOString(), format: 'time' }))
      .toBe(formatTimeChip(fixed, 'time'));
    expect(timeChipText({ displayTime: fixed.toISOString(), format: 'date' }))
      .toBe(formatTimeChip(fixed, 'date'));
    expect(timeChipText({ displayTime: fixed.toISOString(), format: 'datetime' }))
      .toBe(formatTimeChip(fixed, 'datetime'));
  });

  it('the picker writes the label through the same formatter the resolvers share', () => {
    const picker = src('frontend/src/creator/surfaces/pickers/TimePicker.tsx');
    expect(picker).toContain('formatTimeChip');
    expect(picker).toContain('label: formatTimeChip(stamp, format)');
    expect(picker).not.toContain('toLocaleTimeString(undefined');
  });
});

describe('the preview adopts the shared resolvers', () => {
  it.each([
    ['frontend/src/creator/studio/layers/HashtagLayerContent.tsx', 'hashtagChipText'],
    ['frontend/src/creator/studio/layers/LocationLayerContent.tsx', 'locationChipText'],
    ['frontend/src/creator/studio/layers/LinkLayerContent.tsx', 'linkChipText'],
    ['frontend/src/creator/studio/layers/TimeLayerContent.tsx', 'timeChipText'],
  ])('%s calls %s', (file, fn) => {
    const source = src(file);
    expect(source).toContain(`${fn}(payload)`);
  });

  it('TimeLayerContent cannot print the words Invalid Date', () => {
    const source = src('frontend/src/creator/studio/layers/TimeLayerContent.tsx');
    expect(source).not.toContain('toLocaleTimeString');
    expect(source).not.toContain('toLocaleDateString');
    expect(source).not.toContain('toLocaleString');
  });
});

describe('the published render mirrors the same rule', () => {
  const renderer = src('backend/api/src/lib/media/compositionRenderer.ts');

  it('the server trims a chip field or draws nothing - never a placeholder word', () => {
    expect(renderer).toContain("chipText(p, 'tag')");
    expect(renderer).toContain("chipText(p, 'placeName')");
    expect(renderer).toContain("chipText(p, 'ctaText')");
    // The old placeholder substitutions are gone.
    expect(renderer).not.toContain("str(p['placeName'], 'Location')");
    expect(renderer).not.toContain("str(p['tag'], 'tag')");
    expect(renderer).not.toContain("str(p['ctaText'], 'Link')");
    expect(renderer).not.toContain("str(p['question'], 'Vote')");
  });

  it('the server no longer invents words for quiz, question, countdown, music, product or mention fields', () => {
    expect(renderer).toContain("chipText(p, 'question')");
    expect(renderer).toContain("chipText(p, 'prompt')");
    expect(renderer).toContain("chipText(p, 'label')");
    expect(renderer).toContain("chipText(p, 'trackName')");
    expect(renderer).toContain("chipText(p, 'snapshotTitle')");
    expect(renderer).toContain("chipText(p, 'username')");
    expect(renderer).not.toContain("str(p['question'], 'Quiz')");
    expect(renderer).not.toContain("str(p['prompt'], 'Ask me')");
    expect(renderer).not.toContain("str(p['label'], 'Countdown')");
    expect(renderer).not.toContain("str(p['trackName'], 'Track')");
    expect(renderer).not.toContain("str(p['snapshotTitle'], 'Listing')");
    expect(renderer).not.toContain("str(p['username'], 'user')");
  });

  it('the server draws the degree only with a number in it, like weatherCardTexts', () => {
    expect(renderer).toContain('`${Math.round(temp)}°`');
    expect(renderer).not.toContain("Math.round(temp) : ''}°");
  });

  it('the server draws a stored time label verbatim before formatting', () => {
    expect(renderer).toContain("str(p['label'], '').trim()");
  });
});
