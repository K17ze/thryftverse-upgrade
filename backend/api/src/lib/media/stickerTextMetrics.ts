/**
 * The published frame's own measure of how wide a line of words is.
 *
 * `compositionRenderer.ts` draws a sticker's text into the region its card reserves, and until
 * now the only width it had was a constant times the character count: good enough to centre a
 * group, not good enough to say where the line the author typed actually ends. The two renderers
 * that do have the author's type - the app's canvas and the device export - cut a long caption to
 * one line with an ellipsis, so the published frame cut one mid-glyph instead, or ran it over the
 * control sitting beside it.
 *
 * These advances are read out of the font files the API already ships and licenses in
 * `assets/creator-fonts` - the `head`, `hhea`, `hmtx` and `cmap` tables of the same TTFs
 * `creatorTextRenderer.ts` typesets published text with, and the same files
 * `textTypographyParity.test.ts` holds to a recorded hash. That is the face the document is
 * authored in and the face the composer and the exported file draw, so it is the width the frame
 * should reserve. The frame's own SVG text is resolved by the deployment's font configuration - a
 * value this renderer cannot know, and `@font-face` does not reach (measured: an embedded face
 * and an unknown family rasterise identically), so the document's metrics are the only ones worth
 * reserving against.
 *
 * Only faces the API bundles are here. The document's label styles ask for Inter Medium 500, which
 * the API does not ship - `RESOLVABLE_FACES` in `textTypography.ts` carries 400, 600 and 700 - so
 * callers pass 400 for a sticker line. Measured against the shipped files, the advances 400
 * publishes land inside the width the shipped SemiBold and Bold actually render at, and they lean
 * the safe way: a shaped line kerns tighter than the sum of its advances, so this reserves a
 * little more room than the face needs and cuts a word early rather than overflowing the region a
 * card reserved. The clip in `compositionRenderer.ts` stays as the bound either way.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { logger } from '../logger.js';

/** A face the API bundles. Each one is recorded in `assets/creator-fonts/provenance.json`. */
export type StickerTextFace = 'Inter_400Regular' | 'Inter_600SemiBold' | 'Inter_700Bold';

/** The ellipsis every renderer of this document appends: one U+2026, never three full stops. */
export const TEXT_ELLIPSIS = '\u2026';

/**
 * A line the document sets in tabular figures.
 *
 * `TypographyV2.priceHero`, `priceList` and `numericMeta` each carry `tabularFigures: true`
 * (`typography.v2.ts:226-252`), `TABULAR_FIGURE_ROLES` names them (:279-283) and `typographyV2Style`
 * turns the flag into `fontVariant: ['tabular-nums']` (:306-308). React Native translates that string
 * into a font-feature setting on the paint: in the shipped bundles already decompiled in this workspace,
 * Instagram's `com.facebook.react.views.textinput.ReactTextInputManager.java:460-461` and Coinbase's
 * `com.facebook.react.views.text.j.java:346-347` both map `"tabular-nums"` to `"'tnum'"`.
 * `CountdownLayerContent.tsx:65` sets it on the remaining-time readout.
 *
 * `hmtx` publishes a face's *default* advances, and `tnum` is reached through a GSUB substitution, so
 * there is no tabular column in the table to read. What `tnum` guarantees is that every digit shares one
 * advance — the widest digit the face publishes — so a measured tabular line is the same line with each
 * digit charged at that width. That is never narrower than the proportional setting, which is the
 * direction this file already errs in.
 */
export interface StickerTextOptions {
  readonly tabularFigures?: boolean;
}

interface FaceMetrics {
  readonly unitsPerEm: number;
  readonly glyphOf: (codePoint: number) => number;
  readonly advanceOf: (glyph: number) => number;
}

const faces = new Map<StickerTextFace, FaceMetrics | null>();
const tabularDigits = new Map<StickerTextFace, number>();

/** The widest digit advance a face publishes, in font units: what `tnum` sets every digit to. */
function widestDigitAdvance(face: StickerTextFace, metrics: FaceMetrics): number {
  const cached = tabularDigits.get(face);
  if (cached !== undefined) return cached;
  let widest = 0;
  for (let codePoint = 0x30; codePoint <= 0x39; codePoint += 1) {
    widest = Math.max(widest, metrics.advanceOf(metrics.glyphOf(codePoint)));
  }
  tabularDigits.set(face, widest);
  return widest;
}

function tableRecords(buffer: Buffer): Map<string, { offset: number; length: number }> {
  const numTables = buffer.readUint16BE(4);
  const tables = new Map<string, { offset: number; length: number }>();
  for (let index = 0; index < numTables; index += 1) {
    const record = 12 + index * 16;
    if (record + 16 > buffer.length) break;
    tables.set(buffer.toString('latin1', record, record + 4), {
      offset: buffer.readUint32BE(record + 8),
      length: buffer.readUint32BE(record + 12),
    });
  }
  return tables;
}

/**
 * The `cmap` subtable to read, chosen the way a shaper chooses: the full Unicode form first, then
 * the 16-bit segments Latin text lives in, then the legacy rows.
 */
function preferredCmap(buffer: Buffer, tables: Map<string, { offset: number; length: number }>): Buffer | null {
  const table = tables.get('cmap');
  if (!table) return null;
  const end = Math.min(buffer.length, table.offset + table.length);
  // `cmap` opens with a version, then the subtable count and its encoding records.
  const count = buffer.readUint16BE(table.offset + 2);
  const candidates: { subtable: Buffer; rank: number }[] = [];
  for (let index = 0; index < count; index += 1) {
    const record = table.offset + 4 + index * 8;
    if (record + 8 > buffer.length) break;
    const platform = buffer.readUint16BE(record);
    const encoding = buffer.readUint16BE(record + 2);
    const start = table.offset + buffer.readUint32BE(record + 4);
    if (start >= end) continue;
    const rank = platform === 3 && encoding === 10 ? 0 : platform === 3 && encoding === 1 ? 1 : platform === 0 ? 2 : 3;
    candidates.push({ subtable: buffer.subarray(start, end), rank });
  }
  candidates.sort((left, right) => left.rank - right.rank);
  return candidates[0]?.subtable ?? null;
}

/** A code point's glyph in a `cmap` subtable, or `.notdef` for a glyph the face does not carry. */
function glyphOfCodePoint(subtable: Buffer, codePoint: number): number {
  const format = subtable.readUint16BE(0);
  if (format === 12) {
    const groups = subtable.readUint32BE(12);
    for (let index = 0; index < groups; index += 1) {
      const group = 16 + index * 12;
      if (group + 12 > subtable.length) break;
      const first = subtable.readUint32BE(group);
      const last = subtable.readUint32BE(group + 4);
      if (codePoint >= first && codePoint <= last) return subtable.readUint32BE(group + 8) + (codePoint - first);
    }
    return 0;
  }
  if (format !== 4) return 0;
  const segCount = subtable.readUint16BE(6) / 2;
  const endCodes = 14;
  const startCodes = endCodes + segCount * 2 + 2;
  const deltas = startCodes + segCount * 2;
  const rangeOffsets = deltas + segCount * 2;
  let segment = -1;
  for (let index = 0; index < segCount; index += 1) {
    if (subtable.readUint16BE(endCodes + index * 2) >= codePoint) { segment = index; break; }
  }
  if (segment < 0) return 0;
  const first = subtable.readUint16BE(startCodes + segment * 2);
  if (first > codePoint) return 0;
  const delta = subtable.readInt16BE(deltas + segment * 2);
  const rangeOffset = subtable.readUint16BE(rangeOffsets + segment * 2);
  if (rangeOffset === 0) return (codePoint + delta) & 0xffff;
  const address = rangeOffsets + segment * 2 + rangeOffset + (codePoint - first) * 2;
  if (address + 2 > subtable.length) return 0;
  const value = subtable.readUint16BE(address);
  return value === 0 ? 0 : (value + delta) & 0xffff;
}

function loadFace(face: StickerTextFace): FaceMetrics | null {
  if (faces.has(face)) return faces.get(face)!;
  let metrics: FaceMetrics | null = null;
  try {
    const file = fileURLToPath(new URL(`../../../assets/creator-fonts/${face}.ttf`, import.meta.url));
    const buffer = readFileSync(file);
    const tables = tableRecords(buffer);
    const head = tables.get('head');
    const hhea = tables.get('hhea');
    const hmtx = tables.get('hmtx');
    if (!head || !hhea || !hmtx) throw new Error('the bundled face publishes no horizontal metrics');
    const unitsPerEm = buffer.readUint16BE(head.offset + 18);
    if (unitsPerEm < 16 || unitsPerEm > 16384) throw new Error('the bundled face reports an implausible unitsPerEm');
    const metricCount = Math.max(1, buffer.readUint16BE(hhea.offset + 34));
    const advanceOf = (glyph: number): number => {
      // `hmtx` publishes one pair per metric and the remaining glyphs borrow the last one.
      const published = Math.min(glyph, metricCount - 1);
      const record = hmtx.offset + published * 4;
      return record + 2 <= buffer.length ? buffer.readUint16BE(record) : 0;
    };
    const cmap = preferredCmap(buffer, tables);
    if (!cmap) throw new Error('the bundled face publishes no usable cmap');
    metrics = { unitsPerEm, glyphOf: (codePoint: number) => glyphOfCodePoint(cmap, codePoint), advanceOf };
  } catch (error) {
    logger.warn({ err: error, face }, 'the bundled face has no readable metrics, sticker text stays unmeasured');
    metrics = null;
  }
  faces.set(face, metrics);
  return metrics;
}

/**
 * The width, in the same canvas units the frame draws in, of `text` set at `sizePx` in `face` -
 * the sum of the glyph advances the font publishes, exactly what a shaper lays out. Null when the
 * face cannot be read: a missing measurement is reported, never replaced by a guess.
 *
 * `letterSpacingPx` is the extra space the drawing style adds after each glyph. Both renderers of
 * this document apply tracking per glyph - Pango's `letter_spacing` and Skia's paragraph style each
 * advance every glyph by it - so a tracked line occupies its advances plus one step per glyph, and a
 * measurement that ignores it reserves room the drawn line will not have.
 */
export function stickerTextWidth(
  text: string, face: StickerTextFace, sizePx: number, letterSpacingPx = 0,
  options: StickerTextOptions = {},
): number | null {
  const metrics = loadFace(face);
  if (!metrics) return null;
  const tabular = options.tabularFigures === true;
  const digitAdvance = tabular ? widestDigitAdvance(face, metrics) : 0;
  let units = 0;
  let glyphs = 0;
  for (const character of text) {
    const codePoint = character.codePointAt(0);
    if (codePoint === undefined) continue;
    units += tabular && codePoint >= 0x30 && codePoint <= 0x39
      ? digitAdvance
      : metrics.advanceOf(metrics.glyphOf(codePoint));
    glyphs += 1;
  }
  return (units / metrics.unitsPerEm) * sizePx + letterSpacingPx * glyphs;
}

/**
 * The words to draw, cut the way the document's own renderers cut them: whole words, with one
 * ellipsis at the end, never a glyph sawn in half. A string that fits is returned untouched, and
 * so is a string this renderer cannot measure - the constant in `compositionRenderer.ts` is not
 * precise enough to be trusted with removing a word an author typed.
 */
export function fitStickerText(
  text: string, face: StickerTextFace, sizePx: number, maxWidth: number, letterSpacingPx = 0,
  options: StickerTextOptions = {},
): string {
  const measured = stickerTextWidth(text, face, sizePx, letterSpacingPx, options);
  if (measured === null || maxWidth <= 0 || measured <= maxWidth) return text;
  const words = text.split(/(\s+)/);
  let kept = '';
  for (const part of words) {
    const candidate = kept + part;
    if (stickerTextWidth(candidate + TEXT_ELLIPSIS, face, sizePx, letterSpacingPx, options)! > maxWidth) break;
    kept = candidate;
  }
  if (kept.trim() === '') {
    // One word is already wider than the region: cut it the way a single long word gets cut.
    let characters = '';
    for (const character of text) {
      if (stickerTextWidth(characters + character + TEXT_ELLIPSIS, face, sizePx, letterSpacingPx, options)! > maxWidth) break;
      characters += character;
    }
    return characters + TEXT_ELLIPSIS;
  }
  return `${kept.replace(/\s+$/, '')}${TEXT_ELLIPSIS}`;
}

/**
 * The lines a block of words occupies inside the width a card reserved, wrapped the way a view with no
 * line limit wraps them: whole words on the widest prefix that still fits the line, the next word
 * starting the next line, every line measured in the face and the tracking the role is set in. A word
 * wider than the region is broken at the glyph the region reaches and the rest of it continues on the
 * next line - a wrapping block has no end to put an ellipsis at, and both renderers of this document
 * continue it rather than drop it.
 *
 * The lines this returns are the lines the card will draw, so the room the card reserves for the block
 * is their count times the line box the style declares. That is how a card with a long question ends
 * up tall enough for the rows underneath it instead of drawing them through the question.
 *
 * Null when the face cannot be read: a block whose height nobody can measure is not a block a card can
 * reserve room for, and the caller needs to know that rather than be handed a guess.
 */
export function fitStickerBlock(
  text: string, face: StickerTextFace, sizePx: number, maxWidth: number, letterSpacingPx = 0,
  options: StickerTextOptions = {},
): string[] | null {
  if (maxWidth <= 0) return null;
  const source = text.replace(/\s+/g, ' ').trim();
  if (source === '') return null;
  const fits = (candidate: string): boolean => {
    const width = stickerTextWidth(candidate, face, sizePx, letterSpacingPx, options);
    return width !== null && width <= maxWidth;
  };
  if (stickerTextWidth(source, face, sizePx, letterSpacingPx, options) === null) return null;

  const lines: string[] = [];
  let pending = '';
  for (const firstWord of source.split(' ')) {
    let word = firstWord;
    for (;;) {
      const candidate = pending === '' ? word : `${pending} ${word}`;
      if (fits(candidate)) {
        pending = candidate;
        break;
      }
      if (pending !== '') {
        // The line is as full as it can get; the same word is retried on a fresh one.
        lines.push(pending);
        pending = '';
        continue;
      }
      if (word.length <= 1) {
        // A single glyph wider than the region still has to be drawn somewhere.
        pending = word;
        break;
      }
      let head = '';
      for (const character of word) {
        if (head !== '' && !fits(head + character)) break;
        head += character;
      }
      if (head === '') head = [...word][0] ?? word;
      lines.push(head);
      word = word.slice(head.length);
      if (word === '') break;
    }
  }
  if (pending !== '') lines.push(pending);
  return lines.length > 0 ? lines : null;
}
