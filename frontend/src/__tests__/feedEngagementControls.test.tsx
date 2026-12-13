/**
 * Feed engagement controls — the G5/G6 contracts (REA evidence 2026-12-12,
 * TikTok U3/U4 + Depop like/unlike motion table).
 *
 * G5 — recycled feed cells hard-reset per-item state on rebind mismatch.
 *   FlashList v2 recycles a cell's React key when the cell rebinds to a
 *   different item (RenderStackManager.syncItem pulls the new item's key from
 *   the type's recycle pool — node_modules/@shopify/flash-list/src/recyclerview/
 *   RenderStackManager.ts), so the tile component instance is UPDATED, not
 *   remounted, and local state survives the rebind. The discovery feed's
 *   look-like badge is keyed by the look's id, which forces the hard reset:
 *   the rebound cell renders the new item's source state, and a late like
 *   response from the previous item resolves into an unmounted component and
 *   is dropped — it can never mutate the rebound cell.
 *
 * G6 — asymmetric like/save feedback.
 *   The affirmation earns the heavier feedback; the cancel is the light
 *   transition. On the feed's save control that is observable two ways: the
 *   haptic direction (the save commits with the save pattern, the un-save
 *   with a light tap — never the same punctuation both ways) and the fill
 *   sequence (the save pops, the un-save deflates).
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { DiscoveryFeedUnit } from '../contracts/discoveryFeedUnit';
import type { Listing } from '../domain';
import { LIGHT_COLORS } from '../constants/colors';

// ── Shared mutable harness ──
const h = vi.hoisted(() => ({ reducedMotion: false }));

// Haptic observation — the vocabulary the tile's asymmetric grammar fires.
const haptics = vi.hoisted(() => ({
  light: vi.fn(),
  medium: vi.fn(),
  heavy: vi.fn(),
  selection: vi.fn(),
  save: vi.fn(),
  like: vi.fn(),
}));

// Sequence observation — the fill moment's directional marker. The tile's
// save press sets no React state (saved state is owned by the parent), so
// the rendered style cannot reflect the sequence there; the spy reads it
// directly. (`withTiming` stays a passthrough so the sequence args are the
// target values.)
const anim = vi.hoisted(() => ({
  withSequence: vi.fn((...values: unknown[]) => values),
}));

vi.mock('../hooks/useHaptic', () => ({
  useHaptic: () => ({
    light: haptics.light,
    medium: haptics.medium,
    heavy: haptics.heavy,
    selection: haptics.selection,
    patterns: { save: haptics.save, like: haptics.like },
  }),
}));

// The look engagement API — promises the test resolves by hand so an
// in-flight request can still be pending when the cell rebinds, and so the
// detail bar's like and save flows can be settled deterministically.
const looksApi = vi.hoisted(() => ({
  resolveLike: null as null | ((value: { likeCount: number }) => void),
  resolveSave: null as null | ((value: { saveCount: number }) => void),
  likeCalls: [] as string[],
  unlikeCalls: [] as string[],
  saveCalls: [] as string[],
  unsaveCalls: [] as string[],
}));

vi.mock('../services/looksApi', () => ({
  likeLookOnApi: vi.fn((lookId: string) => {
    looksApi.likeCalls.push(lookId);
    return new Promise<{ likeCount: number }>((resolve) => {
      looksApi.resolveLike = resolve;
    });
  }),
  unlikeLookOnApi: vi.fn((lookId: string) => {
    looksApi.unlikeCalls.push(lookId);
    return new Promise<{ likeCount: number }>((resolve) => {
      looksApi.resolveLike = resolve;
    });
  }),
  saveLookOnApi: vi.fn((lookId: string) => {
    looksApi.saveCalls.push(lookId);
    return new Promise<{ saveCount: number }>((resolve) => {
      looksApi.resolveSave = resolve;
    });
  }),
  unsaveLookOnApi: vi.fn((lookId: string) => {
    looksApi.unsaveCalls.push(lookId);
    return new Promise<{ saveCount: number }>((resolve) => {
      looksApi.resolveSave = resolve;
    });
  }),
}));

/**
 * Deterministic Reanimated stand-ins — the same pattern as
 * hitTargetPreferredContract.test.tsx, extended with the sequence helper and
 * the animated View the fill moment renders through. `withSequence` returning
 * its values lets a test read which directional sequence a press fired.
 * FadeIn/ZoomIn/Extrapolation/interpolate exist so the module-load imports
 * of the components in this graph (StaggeredGridEntrance, AnimatedHeart)
 * resolve; none of them runs in these renders.
 */
vi.mock('react-native-reanimated', () => {
  const React = require('react');
  const Reanimated = {
    createAnimatedComponent: (component: unknown) => component,
    View: (props: Record<string, unknown>) => React.createElement('ReanimatedView', props),
  };
  return {
    __esModule: true,
    default: Reanimated,
    ...Reanimated,
    useSharedValue: (initial: unknown) => React.useRef({ value: initial }).current,
    useAnimatedStyle: (fn: unknown) => (typeof fn === 'function' ? (fn as () => unknown)() : {}),
    withSpring: (to: unknown) => to,
    withTiming: (to: unknown) => to,
    withSequence: anim.withSequence,
    withDelay: (_delay: number, value: unknown) => value,
    cancelAnimation: vi.fn(),
    FadeIn: {},
    ZoomIn: {},
    Extrapolation: { CLAMP: 1, EXTEND: 0 },
    interpolate: (_i: unknown, _input: unknown, _output: unknown) => 0,
    // motionTokens builds its easing table from this export at module load.
    Easing: {
      linear: (v: number) => v,
      ease: (v: number) => v,
      quad: (v: number) => v,
      cubic: (v: number) => v,
      sin: (v: number) => v,
      in: (fn: unknown) => fn,
      out: (fn: unknown) => fn,
      inOut: (fn: unknown) => fn,
      bezier: () => (v: number) => v,
      steps: () => (v: number) => v,
    },
  };
});

vi.mock('../hooks/useReducedMotion', () => ({
  useReducedMotion: () => h.reducedMotion,
}));

vi.mock('../theme/ThemeContext', () => ({
  // Lazy closure over the imported palette — same convention as
  // discoveryMediaStates.test.tsx.
  useAppTheme: () => ({ colors: LIGHT_COLORS, isDark: false }),
}));

// The store the badge and grid read — a signed-in viewer so the like path is
// exercised, and the saved set the grid passes as extraData.
vi.mock('../store/useStore', () => ({
  useStore: (selector: (state: {
    currentUser: { id: string } | null;
    savedProducts: string[];
  }) => unknown) => selector({ currentUser: { id: 'viewer-1' }, savedProducts: [] }),
}));

vi.mock('../context/ToastContext', () => ({ useToast: () => ({ show: vi.fn() }) }));
vi.mock('../hooks/useSignupWall', () => ({ useSignupWall: () => ({ requireAuth: () => true }) }));
vi.mock('../hooks/useFormattedPrice', () => ({
  useFormattedPrice: () => ({ formatFromFiat: (price: number) => `£${price}` }),
}));

// Media + layout chrome stubs — this file is about the engagement controls,
// not the media pipeline (which discoveryMediaStates.test.tsx owns).
vi.mock('../components/CachedImage', () => ({
  CachedImage: (props: Record<string, unknown>) => React.createElement('CardImage', props),
  resolveCachedImageSourceUri: (uri: string) => uri,
}));
vi.mock('../components/AnimatedPressable', () => ({
  AnimatedPressable: (props: Record<string, unknown>) => React.createElement('CardButton', props),
}));
vi.mock('expo-linear-gradient', () => ({ LinearGradient: () => null }));
vi.mock('../components/skeletons/MasonrySkeleton', () => ({ MasonrySkeleton: () => null }));
vi.mock('../components/flagship/skeleton/PremiumSkeletonTile', () => ({ PremiumSkeletonTile: () => null }));
vi.mock('../components/EmptyState', () => ({ EmptyState: () => null }));
vi.mock('../utils/imagePreloader', () => ({ preloadCriticalImages: vi.fn() }));
vi.mock('../utils/measuredMediaRatio', () => ({
  useMediaAspectRatio: ({ uri, reservation }: { uri: string; reservation: number }) => ({
    sourceUri: uri,
    measurementKey: null,
    ratio: reservation,
    onLoad: vi.fn(),
  }),
}));

/**
 * FlashList harness that reproduces the recycling contract: cells are keyed
 * by INDEX, not item id, because the real RenderStackManager reuses a cell's
 * React key when it rebinds to a different item. With id keys React would
 * remount the whole cell and this file's G5 test would pass vacuously.
 */
vi.mock('@shopify/flash-list', () => {
  const React = require('react');
  return {
    FlashList: (props: any) =>
      React.createElement(
        'FlashList',
        props,
        (props.data ?? []).map((item: any, index: number) =>
          React.createElement(
            React.Fragment,
            { key: index },
            props.renderItem?.({ item, index }))),
      ),
  };
});

import { PinterestMasonryGrid } from '../components/discover/PinterestMasonryGrid';
import { ProductDiscoveryTile } from '../components/ProductCard';
import { LookSocialActions } from '../components/look/LookSocialActions';

// ── Fixtures ──
const lookUnit = (over: {
  id?: string;
  lookId?: string;
  likedByViewer?: boolean;
  likeCount?: number;
}): DiscoveryFeedUnit =>
  ({
    id: over.id ?? 'look:1',
    type: 'look',
    look: {
      id: over.lookId ?? 'look-a',
      creator: { username: 'ana', verified: false },
      likedByViewer: over.likedByViewer,
      likeCount: over.likeCount,
    },
    title: 'Summer fit',
    coverImageUri: 'https://img.test/look-1.jpg',
    aspectRatio: 0.8,
    itemIds: [],
  }) as unknown as DiscoveryFeedUnit;

const renderGrid = async (items: DiscoveryFeedUnit[]) => {
  let renderer!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    renderer = TestRenderer.create(<PinterestMasonryGrid items={items} />);
  });
  return renderer;
};

// The like badge is the only AnimatedPressable in the feed that declares a
// `busy` accessibility state — that filter isolates it from the tile-level
// press wrappers.
const findLikeBadge = (root: TestRenderer.ReactTestInstance) =>
  root.findAll((n) => (n.props.accessibilityState as { busy?: boolean } | undefined)?.busy !== undefined)[0];

/**
 * The fill moment's scale. Two components render Reanimated.View in these
 * trees (the SharedTransitionView around the tile media, and the engagement
 * control's fill wrapper) — the fill wrapper is the one whose animated style
 * carries a transform scale.
 */
const fillScaleOf = (root: TestRenderer.ReactTestInstance) => {
  // The test's reanimated mock renders View as the intrinsic tag string
  // 'ReanimatedView'; cast past ElementType for the runtime comparison.
  const fill = root.findAll((n) => (n.type as unknown as string) === 'ReanimatedView').find((view) => {
    const style = view.props.style as { transform?: { scale?: unknown }[] } | undefined;
    return style?.transform?.[0]?.scale !== undefined;
  });
  return (fill?.props.style as { transform?: { scale?: unknown }[] } | undefined)?.transform?.[0]?.scale;
};

beforeEach(() => {
  h.reducedMotion = false;
  haptics.light.mockClear();
  haptics.medium.mockClear();
  haptics.heavy.mockClear();
  haptics.selection.mockClear();
  haptics.save.mockClear();
  haptics.like.mockClear();
  anim.withSequence.mockClear();
  looksApi.resolveLike = null;
  looksApi.resolveSave = null;
  looksApi.likeCalls.length = 0;
  looksApi.unlikeCalls.length = 0;
  looksApi.saveCalls.length = 0;
  looksApi.unsaveCalls.length = 0;
});

// ============================================================================
// G5 — rebind-mismatch hard reset
// ============================================================================
describe('discovery feed like badge — rebind contract (G5)', () => {
  it('a cell rebound to another look renders the new look’s source state, not the previous item’s optimistic like', async () => {
    const renderer = await renderGrid([lookUnit({ likedByViewer: false, likeCount: 5 })]);
    const badge = findLikeBadge(renderer.root);
    expect(badge.props.accessibilityState).toMatchObject({ selected: false, busy: false });

    // Optimistic like on look A, request still in flight.
    await act(async () => { badge.props.onPress(); });
    expect(findLikeBadge(renderer.root).props.accessibilityState).toMatchObject({ selected: true, busy: true });
    expect(looksApi.likeCalls).toEqual(['look-a']);

    // The cell rebinds to look B (unliked, 42 likes). The harness keeps the
    // cell's React key — exactly what RenderStackManager does on a rebind.
    await act(async () => {
      renderer.update(<PinterestMasonryGrid items={[lookUnit({ id: 'look:2', lookId: 'look-b', likedByViewer: false, likeCount: 42 })]} />);
    });

    // The rebound badge renders B's source state. Without the identity key
    // the badge would survive the rebind still showing A's optimistic like
    // (the busy flag also blocks the source re-sync) — a stale state on the
    // wrong item.
    const rebound = findLikeBadge(renderer.root);
    expect(rebound.props.accessibilityState).toMatchObject({ selected: false, busy: false });

    // A late resolution of the previous item's request must not mutate the
    // rebound cell — it resolves into the unmounted badge and is dropped.
    await act(async () => { looksApi.resolveLike?.({ likeCount: 99 }); });
    expect(findLikeBadge(renderer.root).props.accessibilityState).toMatchObject({ selected: false, busy: false });

    await act(async () => renderer.unmount());
  });

  it('the affirmation fires the fill pop and the cancel fires the deflate — never the same sequence both ways', async () => {
    // Affirm: a fresh unliked badge. The fill sequence pops (1.3 leads).
    let renderer = await renderGrid([lookUnit({ likedByViewer: false, likeCount: 5 })]);
    await act(async () => { findLikeBadge(renderer.root).props.onPress(); });
    expect(fillScaleOf(renderer.root)).toEqual([1.3, 1]);
    expect(looksApi.likeCalls).toEqual(['look-a']);
    await act(async () => renderer.unmount());

    // Cancel: a fresh already-liked badge. The deflate sequence leads with
    // 0.85 — no pop.
    renderer = await renderGrid([lookUnit({ id: 'look:2', lookId: 'look-b', likedByViewer: true, likeCount: 6 })]);
    expect(findLikeBadge(renderer.root).props.accessibilityState).toMatchObject({ selected: true, busy: false });
    await act(async () => { findLikeBadge(renderer.root).props.onPress(); });
    expect(fillScaleOf(renderer.root)).toEqual([0.85, 1]);
    expect(looksApi.unlikeCalls).toEqual(['look-b']);
    await act(async () => renderer.unmount());
  });
});

// ============================================================================
// G6 — asymmetric save feedback on the feed tile
// ============================================================================
describe('ProductDiscoveryTile save feedback — asymmetric grammar (G6)', () => {
  const listing = (id: string): Listing => ({
    id, sellerId: 'seller', title: 'Wool jumper', brand: null, size: null,
    condition: 'Good', price: 30, images: ['cover.jpg'], likes: 0,
    category: 'clothing', description: 'Wool jumper',
  });

  it('the save commits with the save pattern and the pop; the un-save is light punctuation and the deflate', async () => {
    const onSaveToggle = vi.fn();
    const event = { stopPropagation: vi.fn(), preventDefault: vi.fn() };
    const renderTile = (isSaved: boolean) => (
      <ProductDiscoveryTile
        item={listing('a')}
        downscaleWidth={180}
        onPress={vi.fn()}
        isSaved={isSaved}
        onSaveToggle={onSaveToggle}
      />
    );
    // The save control is the only node whose label is exactly the save
    // pair — the tile wrapper's label is the long joined item description.
    const saveButton = (root: TestRenderer.ReactTestInstance) =>
      root.findAll(
        (n) => n.props.accessibilityLabel === 'Save item' || n.props.accessibilityLabel === 'Remove from saved',
      )[0];

    let renderer!: TestRenderer.ReactTestRenderer;
    // Affirm — not saved yet: the save pattern fires (never a bare light
    // tap), the fill sequence pops, and the toggle reaches the parent.
    await act(async () => { renderer = TestRenderer.create(renderTile(false)); });
    await act(async () => { saveButton(renderer.root).props.onPress(event); });
    expect(haptics.save).toHaveBeenCalledTimes(1);
    expect(haptics.light).not.toHaveBeenCalled();
    expect(onSaveToggle).toHaveBeenCalledTimes(1);
    expect(anim.withSequence.mock.calls.at(-1)).toEqual([1.3, 1]);

    // Cancel — already saved: light punctuation only, and the deflate
    // sequence instead of the pop.
    haptics.save.mockClear();
    anim.withSequence.mockClear();
    await act(async () => { renderer.update(renderTile(true)); });
    expect(saveButton(renderer.root).props.accessibilityLabel).toBe('Remove from saved');
    await act(async () => { saveButton(renderer.root).props.onPress(event); });
    expect(haptics.save).not.toHaveBeenCalled();
    expect(haptics.light).toHaveBeenCalledTimes(1);
    expect(anim.withSequence.mock.calls.at(-1)).toEqual([0.85, 1]);

    await act(async () => renderer.unmount());
  });
});

// ============================================================================
// G6 — asymmetric like/save feedback on the Looks detail action bar
// ============================================================================
describe('LookSocialActions — asymmetric like/save grammar (G6)', () => {
  it('the like affirmation is haptic-silent (S1) with the pop; the save affirmation fires the save pattern; the cancels are light punctuation and the deflate', async () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(
        <LookSocialActions
          lookId="look-a"
          initialLikeCount={0}
          commentCount={3}
          initialSaveCount={0}
          initialLikedByViewer={false}
          initialSavedByViewer={false}
          isAuthenticated
          onCommentPress={vi.fn()}
          onSharePress={vi.fn()}
        />,
      );
    });
    // Count-zero states keep the plain catalogue labels ('Like'/'Unlike'/
    // 'Save'/'Remove from saved') — the count-carrying keys are not in the
    // locale catalogue yet, so a resolved count of 0 keeps the labels plain.
    const button = (label: string) =>
      renderer.root.findAll((n) => n.props.accessibilityLabel === label)[0];

    // Like affirm — §27.9 S1: no haptic on the affirmation (the icon flip
    // and fill moment carry the meaning), aligned with the feed's
    // look-like badge. The fill sequence still pops.
    await act(async () => { button('Like').props.onPress(); });
    expect(haptics.like).not.toHaveBeenCalled();
    expect(haptics.light).not.toHaveBeenCalled();
    expect(anim.withSequence.mock.calls.at(-1)).toEqual([1.3, 1]);
    expect(looksApi.likeCalls).toEqual(['look-a']);

    // Settle the request (count stays 0 so the label stays plain), then
    // cancel — light punctuation, the deflate sequence, and the unlike call.
    await act(async () => { looksApi.resolveLike?.({ likeCount: 0 }); });
    await act(async () => { button('Unlike').props.onPress(); });
    expect(haptics.light).toHaveBeenCalledTimes(1);
    expect(haptics.like).not.toHaveBeenCalled();
    expect(anim.withSequence.mock.calls.at(-1)).toEqual([0.85, 1]);
    expect(looksApi.unlikeCalls).toEqual(['look-a']);

    // Save affirm — the save pattern (the same punctuation
    // `useProductSave` fires for a confirmed save) and the pop.
    haptics.light.mockClear();
    haptics.save.mockClear();
    anim.withSequence.mockClear();
    await act(async () => { button('Save').props.onPress(); });
    expect(haptics.save).toHaveBeenCalledTimes(1);
    expect(haptics.light).not.toHaveBeenCalled();
    expect(anim.withSequence.mock.calls.at(-1)).toEqual([1.3, 1]);
    expect(looksApi.saveCalls).toEqual(['look-a']);

    // Settle the save (count stays 0 so the label stays plain), then cancel
    // — light punctuation, the deflate, and the unsave call.
    haptics.save.mockClear();
    haptics.light.mockClear();
    anim.withSequence.mockClear();
    await act(async () => { looksApi.resolveSave?.({ saveCount: 0 }); });
    expect(button('Remove from saved').props.accessibilityLabel).toBe('Remove from saved');
    await act(async () => { button('Remove from saved').props.onPress(); });
    expect(haptics.save).not.toHaveBeenCalled();
    expect(haptics.light).toHaveBeenCalledTimes(1);
    expect(anim.withSequence.mock.calls.at(-1)).toEqual([0.85, 1]);
    expect(looksApi.unsaveCalls).toEqual(['look-a']);

    await act(async () => renderer.unmount());
  });
});