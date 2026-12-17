import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import type { LookApiItem } from '../services/looksApi';

/**
 * The Closet's Saved-looks section — the read-back of the look save, and the
 * save affordance's home surface.
 *
 * What this pins:
 *  - the full state machine: skeleton while the first read is in flight, a
 *    quiet retry when the read failed (never a false "no saved looks"), the
 *    honest empty line when there are none, and one tile per saved look;
 *  - the flat save toggle is honest to what it does: it calls the look save
 *    endpoint (not a collection picker), flips optimistically, reports the
 *    confirmed unsave so the row leaves the rail, and on failure reverts the
 *    glyph and toasts — never reporting a removal that did not happen;
 *  - the tile press routes to the look's detail, the same destination every
 *    other look surface uses.
 *
 * Counting convention: react-native is aliased to react-native-web in this
 * harness, so a real RN component surfaces twice in `findAll` (composite +
 * host layer). Counts therefore read the mocked host components (single
 * match), and interaction/state reads take the first match — the pattern
 * lookCommentsFillMoment.test.tsx established.
 */

const h = vi.hoisted(() => ({
  toastShow: vi.fn(),
  saveLook: vi.fn(),
  unsaveLook: vi.fn(),
}));

vi.mock('../theme/ThemeContext', async () => {
  const { LIGHT_COLORS } = await import('../constants/colors');
  return { useAppTheme: () => ({ colors: LIGHT_COLORS, isDark: false }) };
});
vi.mock('../i18n/useAppTranslation', () => ({
  useAppTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock('../components/CachedImage', () => ({
  CachedImage: (props: Record<string, unknown>) => React.createElement('cached-image', props),
}));
vi.mock('expo-linear-gradient', () => ({ LinearGradient: () => null }));
vi.mock('../components/common/AppIcon', () => ({
  AppIcon: (props: Record<string, unknown>) => React.createElement('app-icon', props),
}));
vi.mock('../components/AnimatedPressable', () => ({
  AnimatedPressable: (props: Record<string, unknown>) => React.createElement('animated-press', props),
}));
vi.mock('../components/HorizontalRail', () => ({
  HorizontalRail: (props: Record<string, unknown>) => React.createElement('horizontal-rail', props),
}));
vi.mock('../hooks/useHaptic', () => ({
  useHaptic: () => ({
    light: vi.fn(), medium: vi.fn(), heavy: vi.fn(), success: vi.fn(), selection: vi.fn(),
    patterns: { save: vi.fn(), like: vi.fn(), refresh: vi.fn() },
  }),
}));
vi.mock('../hooks/useSignupWall', () => ({
  useSignupWall: () => ({ requireAuth: () => true }),
}));
vi.mock('../context/ToastContext', () => ({
  useToast: () => ({ show: h.toastShow }),
}));
vi.mock('../services/looksApi', () => ({
  saveLookOnApi: h.saveLook,
  unsaveLookOnApi: h.unsaveLook,
}));

import { ClosetSavedLooksSection } from '../components/closet/ClosetSavedLooksSection';

const makeLook = (id: string, overrides: Partial<LookApiItem> = {}): LookApiItem => ({
  id,
  creatorId: 'creator-1',
  creator: { id: 'creator-1', username: 'creator1', avatar: null },
  title: `Look ${id}`,
  caption: '',
  mediaUrl: `https://cdn.test/${id}.jpg`,
  mediaType: 'image',
  visibility: 'public',
  status: 'published',
  createdAt: '2026-12-01T00:00:00Z',
  tags: [],
  likeCount: 0,
  commentCount: 0,
  saveCount: 0,
  likedByViewer: false,
  savedByViewer: true,
  ...overrides,
});

const trees: TestRenderer.ReactTestRenderer[] = [];

const renderSection = (overrides: Partial<React.ComponentProps<typeof ClosetSavedLooksSection>> = {}) => {
  const props: React.ComponentProps<typeof ClosetSavedLooksSection> = {
    looks: [],
    isLoading: false,
    hasError: false,
    onRetry: vi.fn(),
    onPressLook: vi.fn(),
    onUnsaved: vi.fn(),
    ...overrides,
  };
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => { tree = TestRenderer.create(React.createElement(ClosetSavedLooksSection, props)); });
  trees.push(tree);
  return { tree, props };
};

/** Mocked-host count — a single-match layer, unlike real RN components. */
const countHosts = (tree: TestRenderer.ReactTestRenderer, type: string) =>
  tree.root.findAllByType(type as never).length;

/** Whether the rendered tree carries a string (text or a11y label). */
const renders = (tree: TestRenderer.ReactTestRenderer, needle: string) =>
  JSON.stringify(tree.toJSON()).includes(needle);

/** The tile's flat save toggle — first match carries onPress and state. */
const findSaveToggle = (tree: TestRenderer.ReactTestRenderer) =>
  tree.root.findAll(
    (node) => node.props.accessibilityLabel === 'social.removeSaved'
      || node.props.accessibilityLabel === 'social.save',
  )[0];

beforeEach(() => {
  h.toastShow.mockReset();
  h.saveLook.mockReset().mockResolvedValue({ ok: true, saveCount: 1, savedByViewer: true });
  h.unsaveLook.mockReset().mockResolvedValue({ ok: true, saveCount: 0, savedByViewer: false });
});

describe('ClosetSavedLooksSection — states', () => {
  it('skeletons while the first read is in flight — never a false empty', () => {
    const { tree } = renderSection({ isLoading: true });
    // The skeleton reserves the rail geometry; no rail and no empty copy.
    expect(countHosts(tree, 'horizontal-rail')).toBe(0);
    expect(renders(tree, 'savedLooks.emptyTitle')).toBe(false);
    // The skeleton's progressbar role and reserved geometry are on screen.
    expect(renders(tree, 'Loading saved looks')).toBe(true);
  });

  it('shows a quiet retry when the read failed, and the retry re-reads', () => {
    const { tree, props } = renderSection({ hasError: true });
    // Honest failure — the saved looks may exist server-side; the section
    // must not claim they are gone.
    expect(renders(tree, 'savedLooks.errorBody')).toBe(true);
    expect(countHosts(tree, 'horizontal-rail')).toBe(0);

    const retry = tree.root.findAllByType('animated-press' as never);
    expect(retry).toHaveLength(1);
    act(() => {
      (retry[0]!.props.onPress as () => void)();
    });
    expect(props.onRetry).toHaveBeenCalledTimes(1);
  });

  it('shows the honest empty line when there are no saved looks', () => {
    const { tree } = renderSection({ looks: [], isLoading: false, hasError: false });
    expect(renders(tree, 'savedLooks.emptyTitle')).toBe(true);
    expect(renders(tree, 'savedLooks.emptyBody')).toBe(true);
    // No rail, no skeleton — a loaded-and-empty section is a quiet two lines.
    expect(countHosts(tree, 'horizontal-rail')).toBe(0);
  });

  it('renders one tile per saved look inside the rail', () => {
    const { tree } = renderSection({
      looks: [makeLook('look-1'), makeLook('look-2'), makeLook('look-3')],
    });
    expect(countHosts(tree, 'horizontal-rail')).toBe(1);
    // Three saved looks → three tiles, each carrying the flat save toggle
    // (the tile's only icon in this fixture — no tags, single image).
    expect(countHosts(tree, 'app-icon')).toBe(3);
    expect(countHosts(tree, 'cached-image')).toBe(3);
  });
});

describe('ClosetSavedLooksSection — the flat save toggle', () => {
  it('unsaves: the look save endpoint (not a picker) and the row leaves', async () => {
    const { tree, props } = renderSection({ looks: [makeLook('look-1')] });

    const toggle = findSaveToggle(tree);
    expect(toggle).toBeDefined();
    expect(toggle!.props.accessibilityState).toMatchObject({ selected: true });

    await act(async () => {
      await (toggle!.props.onPress as (event: { stopPropagation: () => void }) => Promise<void>)({
        stopPropagation: () => {},
      });
    });

    // The flat save contract: the look save endpoint — no collection picker,
    // no board — and the confirmed unsave reaches the surface so the row is
    // dropped from the rail.
    expect(h.unsaveLook).toHaveBeenCalledWith('look-1');
    expect(h.saveLook).not.toHaveBeenCalled();
    expect(props.onUnsaved).toHaveBeenCalledWith('look-1');
    expect(h.toastShow).not.toHaveBeenCalled();
  });

  it('a failed unsave reverts the glyph, toasts, and never reports a removal', async () => {
    h.unsaveLook.mockRejectedValue(new Error('http://private.test/save?token=secret'));
    const { tree, props } = renderSection({ looks: [makeLook('look-1')] });

    const toggle = findSaveToggle(tree);
    await act(async () => {
      await (toggle!.props.onPress as (event: { stopPropagation: () => void }) => Promise<void>)({
        stopPropagation: () => {},
      });
    });

    // Honest failure: the save stands, the error is told, and the surface is
    // never told the row was removed.
    expect(props.onUnsaved).not.toHaveBeenCalled();
    expect(h.toastShow).toHaveBeenCalledWith('social.saveFailed', 'error');
    expect(findSaveToggle(tree)!.props.accessibilityState).toMatchObject({ selected: true });
  });

  it('pressing the tile opens the look\'s detail, not the save toggle', () => {
    const { tree, props } = renderSection({ looks: [makeLook('look-9')] });
    // The tile root is the only pressable carrying the tile a11y label —
    // the toggle's own label is the save pair.
    const tile = tree.root.findAll(
      (node) => node.props.accessibilityLabel === 'tile.a11yWithCaption',
    )[0];
    expect(tile).toBeDefined();
    act(() => {
      (tile!.props.onPress as () => void)();
    });
    expect(props.onPressLook).toHaveBeenCalledWith('look-9');
    expect(h.unsaveLook).not.toHaveBeenCalled();
  });
});