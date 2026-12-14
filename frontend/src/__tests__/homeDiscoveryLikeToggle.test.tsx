import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LIGHT_COLORS } from '../constants/colors';
import type { Listing } from '../domain';
import { toHomeDiscoveryItemVM } from '../presentation/homeDiscoveryViewModel';
import { HomeDiscoveryCard } from '../components/discover/HomeDiscoveryCard';

// Regression gate for the home-feed like interaction (Discovery department,
// vs. Pinterest state-matrix evidence). The card's double-tap like used to be
// a shell: add-only (no path back), a second haptic pulse on top of the one
// DoubleTapHeart owns, a replayed burst over no-ops, and silent failure. This
// file pins the repaired grammar at the card boundary:
//   1. double-tap TOGGLES membership through the store (like ↔ unlike),
//   2. a rejected write surfaces instead of vanishing.
// The gesture/haptic/burst internals live in DoubleTapHeart (mocked here, as
// in discoveryMediaPager.test.tsx) and are covered by its own contract.

const { setWishlisted, show, likeState } = vi.hoisted(() => ({
  setWishlisted: vi.fn(),
  show: vi.fn(),
  likeState: { liked: false },
}));
vi.mock('../store/useStore', () => ({
  useStore: (select: (state: {
    setWishlisted: typeof setWishlisted;
    isWishlisted: (id: string) => boolean;
  }) => unknown) => select({ setWishlisted, isWishlisted: () => likeState.liked }),
}));
vi.mock('../context/ToastContext', () => ({ useToast: () => ({ show }) }));
vi.mock('../hooks/useProductSave', () => ({ useProductSave: () => ({ saved: false, pending: false, toggle: vi.fn() }) }));
vi.mock('../services/promotionsApi', () => ({ recordPromotionClick: vi.fn() }));
vi.mock('../components/AnimatedPressable', () => ({ AnimatedPressable: (props: Record<string, unknown>) => React.createElement('tile-pressable', props) }));
vi.mock('../components/SharedTransitionView', () => ({ SharedTransitionView: (props: Record<string, unknown>) => React.createElement('shared-media', props) }));
vi.mock('../components/DoubleTapHeart', () => ({ DoubleTapHeart: (props: Record<string, unknown>) => React.createElement('double-tap', props) }));
vi.mock('../components/ui/SaveToCollectionModal', () => ({ SaveToCollectionModal: () => null }));
vi.mock('../theme/ThemeContext', () => ({ useAppTheme: () => ({ colors: LIGHT_COLORS }) }));
vi.mock('../hooks/useReducedMotion', () => ({ useReducedMotion: () => true }));
vi.mock('../i18n/useAppTranslation', () => ({ useAppTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('../components/MediaPreview', () => ({ MediaPreview: (props: Record<string, unknown>) => React.createElement('media-preview', props) }));
vi.mock('expo-linear-gradient', () => ({ LinearGradient: () => null }));

const listing: Listing = { id: 'listing', sellerId: 'seller', title: 'Jacket', price: 40, brand: null, size: null, condition: 'Good', category: 'Outerwear', images: ['cover.jpg'], likes: 0, description: '' };
const options = { isSaved: false, currency: 'GBP' };

describe('home discovery card like toggle', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    likeState.liked = false;
    setWishlisted.mockResolvedValue({ state: 'local', present: true });
  });

  const renderCard = () => {
    const item = toHomeDiscoveryItemVM(listing, options);
    return (
      <HomeDiscoveryCard item={{ ...item, routeId: 'listing' }} tileWidth={170} formatPrice={() => '£40'} onPress={vi.fn()} onLongPress={vi.fn()} />
    );
  };

  const doubleTap = (tree: TestRenderer.ReactTestRenderer) =>
    act(async () => { tree.root.findByType('double-tap' as never).props.onLike(); });

  it('double-tap likes an unliked item and unlikes a liked item', async () => {
    let tree!: TestRenderer.ReactTestRenderer;
    await act(async () => { tree = TestRenderer.create(renderCard()); });
    await doubleTap(tree);
    expect(setWishlisted).toHaveBeenCalledWith('listing', true);
    // Membership flipped in the store; the next double-tap must cancel the
    // like, not re-affirm it (the old handler could never get here).
    likeState.liked = true;
    await act(async () => { tree.update(renderCard()); });
    await doubleTap(tree);
    expect(setWishlisted).toHaveBeenLastCalledWith('listing', false);
    await act(async () => { tree.unmount(); });
  });

  it('a rejected like write surfaces instead of vanishing', async () => {
    setWishlisted.mockRejectedValueOnce(new Error('offline'));
    let tree!: TestRenderer.ReactTestRenderer;
    await act(async () => { tree = TestRenderer.create(renderCard()); });
    await doubleTap(tree);
    expect(show).toHaveBeenCalledWith('looks:social.likeFailed', 'error');
    await act(async () => { tree.unmount(); });
  });
});