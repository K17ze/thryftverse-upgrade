import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import type { LookApiItem } from '../../services/looksApi';

/**
 * The look tile's announcement identity — wave 69.
 *
 * What this pins:
 *  - the tile label carries the creator's verified evidence when the backend
 *    row holds it (tile.verifiedSuffix, fail-closed: no suffix without a
 *    verified row), in BOTH the caption and the no-caption grammar;
 *  - an unverified or absent-verification creator is announced plainly — the
 *    suffix is a trust signal, and a trust signal without its evidence is a
 *    lie (§11, §37.5).
 *
 * The words asserted here are read from the English bundle the app loads —
 * not from the component source — so the contract is the copy that ships.
 */

vi.mock('../../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors: new Proxy({}, { get: () => '#222' }) }),
}));
// The same helper the canvas item's gesture tests use: a key the bundle does
// not carry resolves to the key, which is exactly what a person would see.
vi.mock('../../i18n/useAppTranslation', async () => {
  const { appTranslationWithEnglish } = await import('../../__tests__/helpers/englishCopy');
  return appTranslationWithEnglish();
});
vi.mock('../CachedImage', () => ({ CachedImage: () => null }));
vi.mock('expo-linear-gradient', () => ({ LinearGradient: () => null }));
vi.mock('../common/AppIcon', () => ({ AppIcon: () => null }));
vi.mock('../../hooks/useHaptic', () => ({
  useHaptic: () => ({
    light: vi.fn(), medium: vi.fn(), heavy: vi.fn(), success: vi.fn(), selection: vi.fn(),
    patterns: { save: vi.fn(), like: vi.fn(), refresh: vi.fn() },
  }),
}));
vi.mock('../../hooks/useSignupWall', () => ({ useSignupWall: () => ({ requireAuth: () => true }) }));
vi.mock('../../context/ToastContext', () => ({ useToast: () => ({ show: vi.fn() }) }));
vi.mock('../../services/looksApi', () => ({
  saveLookOnApi: vi.fn(),
  unsaveLookOnApi: vi.fn(),
}));

import { LookMasonryTile } from './LookMasonryTile';

const makeLook = (overrides: Partial<LookApiItem> = {}): LookApiItem => ({
  id: 'look-1',
  creatorId: 'creator-1',
  creator: { id: 'creator-1', username: 'aya', avatar: null },
  title: 'Winter coat',
  caption: '',
  mediaUrl: 'https://cdn.test/look.jpg',
  mediaType: 'image',
  visibility: 'public',
  status: 'published',
  createdAt: '2026-01-01T00:00:00.000Z',
  tags: [],
  likeCount: 0,
  commentCount: 0,
  saveCount: 0,
  likedByViewer: false,
  savedByViewer: false,
  ...overrides,
});

const announcementOf = (look: LookApiItem) => {
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(<LookMasonryTile look={look} onPress={vi.fn()} />);
  });
  const json = JSON.stringify(tree.toJSON());
  act(() => tree.unmount());
  return json;
};

// The no-caption grammar (tile.a11yLabel) fires only when caption AND title
// are both empty — the tile falls back caption = title.
const titlelessLook = (overrides: Partial<LookApiItem> = {}): LookApiItem =>
  makeLook({ title: '', caption: '', ...overrides });

describe('LookMasonryTile announcement grammar', () => {
  it('a verified creator\'s tile announces the verified evidence', () => {
    const json = announcementOf(titlelessLook({
      creator: { id: 'creator-1', username: 'aya', avatar: null, verified: true },
    }));
    expect(json).toContain('Look by @aya, verified');
  });

  it('an unverified creator is announced plainly — no suffix without evidence', () => {
    const json = announcementOf(titlelessLook());
    expect(json).toContain('Look by @aya');
    expect(json).not.toContain('verified');
  });

  it('an explicitly unverified creator gets no suffix either', () => {
    const json = announcementOf(titlelessLook({
      creator: { id: 'creator-1', username: 'aya', avatar: null, verified: false },
    }));
    expect(json).toContain('Look by @aya');
    expect(json).not.toContain(', verified');
  });

  it('the caption grammar carries the same fail-closed suffix', () => {
    const verified = announcementOf(makeLook({
      caption: 'Winter layering',
      creator: { id: 'creator-1', username: 'aya', avatar: null, verified: true },
    }));
    expect(verified).toContain('Winter layering by @aya, verified');

    const plain = announcementOf(makeLook({ caption: 'Winter layering' }));
    expect(plain).toContain('Winter layering by @aya');
    expect(plain).not.toContain(', verified');
  });
});