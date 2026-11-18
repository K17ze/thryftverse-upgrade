import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  shopPublishBlock,
  snapshotShopLifecycle,
  type ShopLifecycleSnapshot,
} from '../hooks/myprofile/shopLifecycle';

/**
 * Storefront lifecycle on mobile — parity coverage for the gap where
 * storefrontApi exported publish/pause/rollback with no screen calling
 * them (web /seller-hub/storefront has had the full lifecycle). These
 * tests pin the two seams that make the wiring honest:
 *
 *   - shopLifecycle — the snapshot + publish gate mirror the web
 *     StorefrontStatusBanner contract (save-before-publish, known-empty
 *     refusal, unknown pins never block).
 *   - EditProfileScreen — the Shop section actually calls the lifecycle
 *     endpoints; a dead export is exactly the regression being fixed.
 */

const SRC = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const screenSource = readFileSync(
  path.join(SRC, 'screens', 'EditProfileScreen.tsx'),
  'utf8',
);
const en = JSON.parse(
  readFileSync(path.join(SRC, 'i18n', 'locales', 'en.json'), 'utf8'),
) as { profile: { edit: Record<string, any> } };

const snap = (over: Partial<ShopLifecycleSnapshot> = {}): ShopLifecycleSnapshot => ({
  status: 'draft',
  revision: 3,
  sectionCount: 0,
  featuredCount: 2,
  ...over,
});

describe('shopLifecycle snapshot', () => {
  it('reads status, revision, section and pin counts from the owner response', () => {
    expect(
      snapshotShopLifecycle({
        status: 'published',
        revision: 7,
        sections: [{ id: 's1' }],
        featuredListingIds: ['l1', 'l2'],
      }),
    ).toEqual({
      status: 'published',
      revision: 7,
      sectionCount: 1,
      featuredCount: 2,
    });
  });

  it('treats a missing pin list as unknown (null), never as empty', () => {
    expect(
      snapshotShopLifecycle({ status: 'draft', revision: 0, sections: [], featuredListingIds: null })
        .featuredCount,
    ).toBeNull();
    expect(
      snapshotShopLifecycle({ status: 'draft', revision: 0, sections: [] }).featuredCount,
    ).toBeNull();
  });
});

describe('shopPublishBlock', () => {
  it('blocks publish while shop copy has unsaved edits — web dirty gate', () => {
    expect(shopPublishBlock(snap(), true)).toBe('unsaved_changes');
    expect(en.profile.edit.shop.block.unsaved_changes).toBeTruthy();
  });

  it('blocks publish only when emptiness is KNOWN (0 sections + 0 pins)', () => {
    expect(shopPublishBlock(snap({ sectionCount: 0, featuredCount: 0 }), false)).toBe(
      'empty_shop',
    );
    expect(en.profile.edit.shop.block.empty_shop).toContain('Pin at least one listing');
  });

  it('never blocks on an unknown pin list — the backend stays the authority', () => {
    expect(shopPublishBlock(snap({ sectionCount: 0, featuredCount: null }), false)).toBeNull();
    expect(shopPublishBlock(snap({ sectionCount: 1, featuredCount: 0 }), false)).toBeNull();
    expect(shopPublishBlock(snap({ featuredCount: 4 }), false)).toBeNull();
  });
});

describe('shop status copy parity', () => {
  it('uses the web storefront banner vocabulary', () => {
    expect(en.profile.edit.shop.status.draft.label).toBe('Draft');
    expect(en.profile.edit.shop.status.published.label).toBe('Live');
    expect(en.profile.edit.shop.status.paused.label).toBe('Paused');
  });
});

describe('EditProfileScreen storefront lifecycle wiring', () => {
  it('imports and calls all three lifecycle endpoints', () => {
    for (const fn of ['publishMyStorefront', 'pauseMyStorefront', 'rollbackMyStorefront']) {
      expect(screenSource).toContain(fn);
    }
    // The calls must be real invocations, not just imports/type refs.
    expect(screenSource).toMatch(/publishMyStorefront\(/);
    expect(screenSource).toMatch(/pauseMyStorefront\(/);
    expect(screenSource).toMatch(/rollbackMyStorefront\(/);
  });

  it('renders status-driven actions and the publish gate', () => {
    expect(screenSource).toContain('edit.shop.status');
    expect(screenSource).toContain('edit.shop.block');
    expect(screenSource).toContain('shopPublishBlock');
    expect(screenSource).toContain('snapshotShopLifecycle');
  });
});
