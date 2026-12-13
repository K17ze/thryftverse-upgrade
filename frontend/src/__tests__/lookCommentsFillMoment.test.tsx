/**
 * LookCommentsSheet comment-like — the shared fill-moment grammar (G6).
 *
 * The comment like button used to carry a local near-copy of the fill
 * sequence with a 1.25 pop target while every other surface (AnimatedHeart,
 * the discovery tile, the feed look-like badge, the Looks detail bar) runs
 * the shared `useFillMomentSequence` hook at 1.3. This test pins the
 * unification: the comment like fires the SAME directional sequences as the
 * rest of the app — pop [1.3, 1] on the affirm, quiet deflate [0.85, 1] on
 * the cancel, nothing at all under reduced motion — and the optimistic like
 * still reaches the API and flips the row state.
 *
 * The sequence spy reads the fired targets directly (`withTiming` is a
 * passthrough, so a sequence's args are its target values) — the same
 * observation pattern feedEngagementControls.test.tsx uses for the feed and
 * detail-bar surfaces.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { LIGHT_COLORS } from '../constants/colors';
import type { LookCommentApiItem } from '../services/looksApi';

// ── Harness ──
const h = vi.hoisted(() => ({ reducedMotion: false }));

// Sequence observation — the fill moment's directional marker. The
// affirmation pops (1.3 leads); the cancel deflates (0.85 leads). A
// re-introduced local near-copy would show up here as a different target.
const anim = vi.hoisted(() => ({
  withSequence: vi.fn((...values: unknown[]) => values),
}));

vi.mock('react-native-reanimated', () => {
  const React = require('react');
  const Reanimated = {
    createAnimatedComponent: (component: unknown) => component,
    View: (props: Record<string, unknown>) => React.createElement('ReanimatedView', props),
    ScrollView: (props: Record<string, unknown>) => React.createElement('ReanimatedScrollView', props),
    Text: (props: Record<string, unknown>) => React.createElement('ReanimatedText', props),
  };
  return {
    __esModule: true,
    default: Reanimated,
    ...Reanimated,
    useSharedValue: (initial: unknown) => React.useRef({ value: initial }).current,
    useDerivedValue: (fn: unknown) => React.useRef({ value: (fn as () => unknown)() }).current,
    useAnimatedStyle: (fn: unknown) => (typeof fn === 'function' ? (fn as () => unknown)() : {}),
    useAnimatedProps: () => ({}),
    useAnimatedScrollHandler: () => ({}),
    withSpring: (to: unknown) => to,
    withTiming: (to: unknown) => to,
    withSequence: anim.withSequence,
    withDelay: (_delay: number, value: unknown) => value,
    withRepeat: (animation: unknown) => animation,
    withDecay: (options: unknown) => options,
    cancelAnimation: vi.fn(),
    runOnJS: (fn: unknown) => fn,
    interpolate: (_i: unknown, _input: unknown, _output: unknown) => 0,
    interpolateColor: () => 'black',
    Extrapolation: { CLAMP: 1, EXTEND: 0 },
    FadeIn: { duration: () => ({}) },
    FadeInDown: { duration: () => ({}) },
    FadeInUp: { duration: () => ({}) },
    FadeOut: { duration: () => ({}) },
    SlideInDown: { duration: () => ({}) },
    SlideInRight: { duration: () => ({}) },
    ZoomIn: { duration: () => ({}) },
    // motionTokens builds its easing table from this export at module load —
    // every builder it probes must exist or the import crashes before any
    // assertion runs.
    Easing: {
      linear: (v: number) => v,
      ease: (v: number) => v,
      quad: (v: number) => v,
      cubic: (v: number) => v,
      sin: (v: number) => v,
      circle: (v: number) => v,
      exp: (v: number) => v,
      bounce: (v: number) => v,
      in: (fn: unknown) => fn,
      out: (fn: unknown) => fn,
      inOut: (fn: unknown) => fn,
      bezier: () => (v: number) => v,
      bezierFn: () => (v: number) => v,
      poly: () => (v: number) => v,
      elastic: () => (v: number) => v,
      back: () => (v: number) => v,
      steps: () => (v: number) => v,
    },
  };
});

vi.mock('../hooks/useReducedMotion', () => ({
  useReducedMotion: () => h.reducedMotion,
}));

vi.mock('../hooks/useHaptic', () => ({
  useHaptic: () => ({
    light: vi.fn(),
    medium: vi.fn(),
    heavy: vi.fn(),
    selection: vi.fn(),
    patterns: { save: vi.fn(), like: vi.fn() },
  }),
}));

vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors: LIGHT_COLORS, isDark: false }),
}));

vi.mock('../context/ToastContext', () => ({ useToast: () => ({ show: vi.fn() }) }));

vi.mock('../store/useStore', () => ({
  useStore: (selector: (state: { currentUser: { id: string } | null }) => unknown) =>
    selector({ currentUser: { id: 'viewer-1' } }),
}));

// Echo the key so the like button is findable by its exact a11y label.
vi.mock('../i18n/useAppTranslation', () => ({
  useAppTranslation: () => ({ t: (key: string) => key }),
}));

// The comment fixture source — one root comment the like button acts on.
const looksApi = vi.hoisted(() => ({
  likeCalls: [] as Array<[string, string]>,
  unlikeCalls: [] as Array<[string, string]>,
}));

const fixtureComment = (over: Partial<LookCommentApiItem> = {}): LookCommentApiItem => ({
  id: 'c-1',
  lookId: 'look-a',
  authorId: 'author-1',
  parentId: null,
  author: { id: 'author-1', username: 'maker', avatar: null },
  body: 'Love this fit',
  deleted: false,
  likeCount: 5,
  likedByViewer: false,
  replyCount: 0,
  createdAt: '2026-12-01T10:00:00Z',
  updatedAt: '2026-12-01T10:00:00Z',
  ...over,
});

vi.mock('../services/looksApi', () => ({
  fetchLookCommentsFromApi: vi.fn(() =>
    Promise.resolve({ items: [fixtureComment()] }),
  ),
  createLookCommentOnApi: vi.fn(),
  deleteLookCommentOnApi: vi.fn(),
  likeLookCommentOnApi: vi.fn((lookId: string, commentId: string) => {
    looksApi.likeCalls.push([lookId, commentId]);
    return Promise.resolve({ ok: true });
  }),
  unlikeLookCommentOnApi: vi.fn((lookId: string, commentId: string) => {
    looksApi.unlikeCalls.push([lookId, commentId]);
    return Promise.resolve({ ok: true });
  }),
}));

// The context menu sheet is not under test — render its children only when
// visible so the menu's keyboard/glass stack stays out of this graph.
vi.mock('../components/BottomSheet', () => ({
  BottomSheet: ({ visible, children }: { visible: boolean; children?: React.ReactNode }) =>
    visible ? React.createElement('MenuSheet', null, children) : null,
}));

vi.mock('../components/CachedImage', () => ({
  CachedImage: (props: Record<string, unknown>) => React.createElement('CommentImage', props),
}));

vi.mock('../components/AnimatedPressable', () => ({
  AnimatedPressable: (props: Record<string, unknown>) => React.createElement('SheetButton', props),
}));

vi.mock('expo-clipboard', () => ({
  setStringAsync: vi.fn(() => Promise.resolve()),
}));

import { LookCommentsSheet } from '../components/look/LookCommentsSheet';

// ── Helpers ──
const renderSheet = async () => {
  let renderer!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    renderer = TestRenderer.create(
      <LookCommentsSheet
        lookId="look-a"
        visible
        isAuthenticated
        onClose={vi.fn()}
      />,
    );
  });
  return renderer;
};

// The like control is the only button whose label is the like/unlike a11y
// pair — the row itself carries the author label, the composer the input.
const findLikeButton = (root: TestRenderer.ReactTestInstance) =>
  root.findAll(
    (n) =>
      n.props.accessibilityLabel === 'comments.likeA11y' ||
      n.props.accessibilityLabel === 'comments.unlikeA11y',
  )[0];

beforeEach(() => {
  h.reducedMotion = false;
  anim.withSequence.mockClear();
  looksApi.likeCalls.length = 0;
  looksApi.unlikeCalls.length = 0;
});

describe('LookCommentsSheet comment like — shared fill moment (G6 unification)', () => {
  it('the affirm fires the app-wide pop [1.3, 1] — not a surface-local 1.25 near-copy', async () => {
    const renderer = await renderSheet();
    const button = findLikeButton(renderer.root);
    expect(button.props.accessibilityState).toMatchObject({ selected: false });

    await act(async () => { button.props.onPress(); });

    // The shared hook's contract, pinned on this surface: the affirmation
    // leads with 1.3 (the unified target). A local near-copy would fire 1.25.
    expect(anim.withSequence.mock.calls.at(-1)).toEqual([1.3, 1]);
    // The optimistic like still reaches the API and flips the row state.
    expect(looksApi.likeCalls).toEqual([['look-a', 'c-1']]);
    expect(findLikeButton(renderer.root).props.accessibilityState).toMatchObject({ selected: true });

    await act(async () => renderer.unmount());
  });

  it('the cancel fires the quiet deflate [0.85, 1] — no pop', async () => {
    const renderer = await renderSheet();
    // Press once to like (settles the row into the liked state)…
    await act(async () => { findLikeButton(renderer.root).props.onPress(); });
    expect(findLikeButton(renderer.root).props.accessibilityState).toMatchObject({ selected: true });
    anim.withSequence.mockClear();

    // …then unlike — the deflate sequence leads with 0.85.
    await act(async () => { findLikeButton(renderer.root).props.onPress(); });
    expect(anim.withSequence.mock.calls.at(-1)).toEqual([0.85, 1]);
    expect(looksApi.unlikeCalls).toEqual([['look-a', 'c-1']]);

    await act(async () => renderer.unmount());
  });

  it('reduced motion collapses the moment — the state change alone carries it', async () => {
    h.reducedMotion = true;
    const renderer = await renderSheet();
    const button = findLikeButton(renderer.root);

    await act(async () => { button.props.onPress(); });

    expect(anim.withSequence).not.toHaveBeenCalled();
    // The like still happens — only the motion is gone.
    expect(looksApi.likeCalls).toEqual([['look-a', 'c-1']]);
    expect(findLikeButton(renderer.root).props.accessibilityState).toMatchObject({ selected: true });

    await act(async () => renderer.unmount());
  });
});