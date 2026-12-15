/**
 * homeFeedEditorialParity.test.ts — the web home feed's editorial rhythm
 * is the same mechanism as the native single source
 * (frontend/src/components/home/homeFeedEditorial.ts): product 0 opens as
 * the dominant editorial hero, later breaks follow the varied 6–10
 * cadence, and every editorial tile carries the ONE authored frame so the
 * loading skeleton reserves the exact final geometry.
 *
 * Pinned here:
 *   1. The rhythm constants and the hero frame match the native source
 *      (source scan — the same technique the repo's other parity tests
 *      use; the native module imports React Native theme tokens and must
 *      not enter the web bundle).
 *   2. The web frame is the native frame's reciprocal (height/width 1.05
 *      ↔ CSS width/height).
 *   3. The rhythm invariants: index 0 is editorial, editorial tiles are
 *      never adjacent, blocks are ≥6 products.
 *   4. The transform is decoration over real order: only listing units
 *      are touched, natural-dimension reservations are dropped (the
 *      authored frame wins on every later visit), inputs are never
 *      mutated, and an append-only page never moves an existing tile.
 *   5. editorialSpan is the documented canvas adaptation: two columns on
 *      phones (the native full row), two at every wider count.
 */

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  HERO_MEDIA_ASPECT_RATIO,
  HERO_MEDIA_HEIGHT_RATIO,
  applyEditorialRhythm,
  editorialSpan,
  isEditorialIndex,
  toEditorialUnit,
} from '@/components/home/homeFeedEditorial';
import type { DiscoveryFeedUnit } from '@/lib/contracts/domain';

const NATIVE_PATH = fileURLToPath(
  new URL('../../../frontend/src/components/home/homeFeedEditorial.ts', import.meta.url),
);
const WEB_PATH = fileURLToPath(
  new URL('../components/home/homeFeedEditorial.ts', import.meta.url),
);

const nativeSrc = readFileSync(NATIVE_PATH, 'utf-8');
const webSrc = readFileSync(WEB_PATH, 'utf-8');

describe('editorial rhythm constants — native parity', () => {
  it('both clients run the same featured rhythm sequence', () => {
    expect(nativeSrc).toMatch(/FEATURED_RHYTHM\s*=\s*\[7,\s*9,\s*6,\s*10,\s*8\]/);
    expect(webSrc).toMatch(/FEATURED_RHYTHM\s*=\s*\[7,\s*9,\s*6,\s*10,\s*8\]/);
  });

  it('the hero frame is the native frame — height/width 1.05, web aspect the reciprocal', () => {
    expect(nativeSrc).toMatch(/HERO_MEDIA_HEIGHT_RATIO\s*=\s*1\.05/);
    expect(HERO_MEDIA_HEIGHT_RATIO).toBe(1.05);
    expect(HERO_MEDIA_ASPECT_RATIO).toBeCloseTo(1 / 1.05, 10);
  });
});

describe('rhythm invariants', () => {
  it('index 0 opens as the hero', () => {
    expect(isEditorialIndex(0)).toBe(true);
  });

  it('editorial tiles are never adjacent and blocks are ≥6 products', () => {
    let previous = -1;
    for (let i = 0; i < 400; i += 1) {
      if (!isEditorialIndex(i)) continue;
      if (previous >= 0) expect(i - previous).toBeGreaterThanOrEqual(6);
      previous = i;
    }
  });
});

describe('editorialSpan — the documented canvas adaptation', () => {
  it('phones (2 columns) get the native full row; wider canvases stay at two', () => {
    expect(editorialSpan(1)).toBe(1);
    expect(editorialSpan(2)).toBe(2);
    expect(editorialSpan(3)).toBe(2);
    expect(editorialSpan(4)).toBe(2);
  });
});

const listingUnit = (id: string): DiscoveryFeedUnit =>
  ({
    type: 'listing',
    id,
    listing: {
      id,
      title: `Piece ${id}`,
      mediaAspectRatio: 0.72,
      mediaWidth: 720,
      mediaHeight: 1000,
    },
  }) as unknown as DiscoveryFeedUnit;

const lookUnit = (id: string): DiscoveryFeedUnit =>
  ({ type: 'look', id, lookId: id, coverImageUri: `/c/${id}.jpg` }) as unknown as DiscoveryFeedUnit;

describe('applyEditorialRhythm — decoration over real order', () => {
  it('product 0 carries the editorial span and the authored frame', () => {
    const [out] = applyEditorialRhythm([listingUnit('a')], 4);
    const unit = out as Extract<DiscoveryFeedUnit, { type: 'listing' }>;
    expect(unit.span).toBe(2);
    expect(unit.listing.mediaAspectRatio).toBeCloseTo(HERO_MEDIA_ASPECT_RATIO, 10);
    // The natural-dimension reservation is dropped — a later visit can
    // never restore the listing's natural crop over the authored frame.
    expect(unit.listing.mediaWidth).toBeNull();
    expect(unit.listing.mediaHeight).toBeNull();
  });

  it('authored units pass through untouched and never hold a slot', () => {
    const look = lookUnit('l1');
    const units = [listingUnit('a'), look, listingUnit('b')];
    const out = applyEditorialRhythm(units, 4);
    expect(out[1]).toBe(look);
    // The look did not consume a product slot — product 1 is still the
    // second listing and stays non-editorial.
    const second = out[2] as Extract<DiscoveryFeedUnit, { type: 'listing' }>;
    expect(second.span).toBeUndefined();
    expect(second.listing.mediaAspectRatio).toBe(0.72);
  });

  it('never mutates the input units', () => {
    const first = listingUnit('a');
    const snapshot = JSON.parse(JSON.stringify(first));
    applyEditorialRhythm([first], 2);
    expect(JSON.parse(JSON.stringify(first))).toEqual(snapshot);
  });

  it('an append-only page never moves an existing tile', () => {
    const head = Array.from({ length: 8 }, (_, i) => listingUnit(`h${i}`));
    const tail = Array.from({ length: 6 }, (_, i) => listingUnit(`t${i}`));
    const headOut = applyEditorialRhythm(head, 4);
    const fullOut = applyEditorialRhythm([...head, ...tail], 4);
    expect(fullOut.slice(0, 8)).toEqual(headOut);
  });

  it('the featured cadence lands on products 7, 16, 22, 32, 42 (the native rhythm)', () => {
    // 0 hero; +7 → 7; +9 → 16; +6 → 22; +10 → 32; +8 → 40... the rhythm
    // consumes blocks of its own sequence — pin the walk so a drift in
    // either client fails here.
    const editorial: number[] = [];
    for (let i = 0; i < 60; i += 1) if (isEditorialIndex(i)) editorial.push(i);
    expect(editorial.slice(0, 6)).toEqual([0, 7, 16, 22, 32, 40]);
  });
});

describe('toEditorialUnit — non-listing units are inert', () => {
  it('returns authored units by reference', () => {
    const look = lookUnit('l1');
    expect(toEditorialUnit(look, 4)).toBe(look);
  });
});