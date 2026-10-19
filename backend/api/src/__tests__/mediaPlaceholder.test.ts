import { describe, it, expect } from 'vitest';
import {
  EMPTY_MEDIA_PLACEHOLDER,
  listingImagePlaceholderByUrlSql,
  mediaAssetPlaceholderByIdSql,
  mediaAssetPlaceholderByUrlSql,
  projectMediaPlaceholder,
  toDecodableBlurhash,
  toUnitInterval,
} from '../lib/media/mediaPlaceholder.js';

// ---------------------------------------------------------------------------
// mediaPlaceholder — the shared seam that lets non-listing covers (looks,
// poster frames, moodboard covers/items) carry the same LQIP contract
// listing_media already had. Fail-closed by design: absent or undecodable
// source data must project null, never a fabricated stand-in.
// ---------------------------------------------------------------------------

const REAL_BLURHASH = 'LGF5]+Yk^6#M@-5c,1J5@[or[Q6.';
const LEGACY_HEX = '9f8f2a1c3e4b5d6a7f8e9d0c1b2a3f4e';

describe('toDecodableBlurhash', () => {
  it('passes a real BlurHash through unchanged', () => {
    expect(toDecodableBlurhash(REAL_BLURHASH)).toBe(REAL_BLURHASH);
  });

  it('rejects the legacy 32-hex digest placeholder', () => {
    // Pre-fix builds persisted a truncated SHA-256 in blurhash columns —
    // undecodable, so the seam must not serve it as a BlurHash.
    expect(toDecodableBlurhash(LEGACY_HEX)).toBeNull();
  });

  it('treats empty / nullish values as absent', () => {
    expect(toDecodableBlurhash('')).toBeNull();
    expect(toDecodableBlurhash(null)).toBeNull();
    expect(toDecodableBlurhash(undefined)).toBeNull();
  });
});

describe('toUnitInterval', () => {
  it('accepts numbers and numeric strings inside [0, 1]', () => {
    expect(toUnitInterval(0.4)).toBe(0.4);
    expect(toUnitInterval('0.6')).toBe(0.6);
    expect(toUnitInterval(0)).toBe(0);
    expect(toUnitInterval(1)).toBe(1);
  });

  it('rejects out-of-range and non-numeric values', () => {
    expect(toUnitInterval(-0.1)).toBeNull();
    expect(toUnitInterval(1.5)).toBeNull();
    expect(toUnitInterval('center')).toBeNull();
    expect(toUnitInterval(null)).toBeNull();
    expect(toUnitInterval(undefined)).toBeNull();
    expect(toUnitInterval(NaN)).toBeNull();
  });
});

describe('projectMediaPlaceholder', () => {
  it('projects a complete source into the client contract', () => {
    expect(projectMediaPlaceholder({
      blurhash: REAL_BLURHASH,
      lqip: 'data:image/jpeg;base64,AAAA',
      focalX: '0.4',
      focalY: '0.6',
    })).toEqual({
      blurhash: REAL_BLURHASH,
      lqip: 'data:image/jpeg;base64,AAAA',
      focalPoint: { x: 0.4, y: 0.6 },
    });
  });

  it('projects a null source to the empty contract — never fabricated', () => {
    expect(projectMediaPlaceholder(null)).toEqual(EMPTY_MEDIA_PLACEHOLDER);
    expect(projectMediaPlaceholder(undefined)).toEqual(EMPTY_MEDIA_PLACEHOLDER);
    expect(projectMediaPlaceholder({})).toEqual(EMPTY_MEDIA_PLACEHOLDER);
  });

  it('filters an undecodable blurhash while keeping real LQIP data', () => {
    const projected = projectMediaPlaceholder({
      blurhash: LEGACY_HEX,
      lqip: 'data:image/jpeg;base64,BBBB',
      focalX: 0.5,
      focalY: 0.5,
    });
    expect(projected.blurhash).toBeNull();
    expect(projected.lqip).toBe('data:image/jpeg;base64,BBBB');
    expect(projected.focalPoint).toEqual({ x: 0.5, y: 0.5 });
  });

  it('emits no focalPoint unless both coordinates are present and valid', () => {
    expect(projectMediaPlaceholder({ focalX: 0.5 }).focalPoint).toBeNull();
    expect(projectMediaPlaceholder({ focalY: 0.5 }).focalPoint).toBeNull();
    expect(projectMediaPlaceholder({ focalX: 2, focalY: 0.5 }).focalPoint).toBeNull();
    expect(projectMediaPlaceholder({ focalX: null, focalY: null }).focalPoint).toBeNull();
  });
});

// The SQL fragments are how each route binds its own row expression to the
// shared projection — assert the contract points each fragment honours so a
// later edit cannot silently regress the by-id/by-url coverage.
describe('placeholder SQL fragments', () => {
  it('by-id fragment resolves through the given media_asset_id expression', () => {
    const sql = mediaAssetPlaceholderByIdSql('l.media_asset_id');
    expect(sql).toContain('FROM media_assets');
    expect(sql).toContain('WHERE ma.id = l.media_asset_id');
    for (const key of ["'blurhash'", "'lqip'", "'focalX'", "'focalY'"]) {
      expect(sql).toContain(key);
    }
  });

  it('by-url fragment matches canonical, original-object and poster URLs', () => {
    const sql = mediaAssetPlaceholderByUrlSql('m.cover_image_url');
    expect(sql).toContain('ma.canonical_url = m.cover_image_url');
    expect(sql).toContain('ma.original_object_url = m.cover_image_url');
    expect(sql).toContain("ma.metadata ->> 'posterUrl' = m.cover_image_url");
  });

  it('listing-image fragment reads legacy columns through to_jsonb', () => {
    // listing_images blurhash/focal columns may be absent on older schemas —
    // the to_jsonb key lookup projects NULL instead of erroring.
    const sql = listingImagePlaceholderByUrlSql('moodboard_items.media_url');
    expect(sql).toContain('FROM listing_images li');
    expect(sql).toContain('li.image_url = moodboard_items.media_url');
    expect(sql).toContain("to_jsonb(li) ->> 'blurhash'");
    expect(sql).toContain("to_jsonb(li) ->> 'focal_x'");
  });
});
