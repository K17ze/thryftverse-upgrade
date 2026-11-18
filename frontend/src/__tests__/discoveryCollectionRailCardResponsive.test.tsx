import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';

const h = vi.hoisted(() => ({ width: 390 }));

vi.mock('react-native', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-native')>();
  return {
    ...actual,
    useWindowDimensions: () => ({ width: h.width, height: 844, scale: 3, fontScale: 1 }),
  };
});

vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors: new Proxy({}, { get: () => '#111111' }) }),
}));

vi.mock('../i18n/useAppTranslation', () => ({
  useAppTranslation: () => ({ t: (key: string) => key }),
}));

vi.mock('../components/AnimatedPressable', () => ({
  AnimatedPressable: (props: Record<string, unknown>) =>
    React.createElement('AnimatedPressable', props, props.children as React.ReactNode),
}));

vi.mock('../components/CachedImage', () => ({
  CachedImage: (props: Record<string, unknown>) => React.createElement('CachedImage', props),
}));

vi.mock('expo-linear-gradient', () => ({
  LinearGradient: (props: Record<string, unknown>) => React.createElement('LinearGradient', props),
}));

import { DiscoveryCollectionRailCard } from '../components/discovery/DiscoveryCollectionRailCard';

const collection = {
  id: 'collection-1',
  title: 'Archive pieces',
  subtitle: '',
  curator: 'Studio K',
  curatorAvatar: '',
  coverImage: 'https://images.example/collection.jpg',
  theme: 'Archive',
  publishedAt: '2026-11-11T00:00:00.000Z',
  itemIds: [],
  isDemo: false,
};

async function renderAtWidth(width: number) {
  h.width = width;
  let renderer!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    renderer = TestRenderer.create(
      <DiscoveryCollectionRailCard collection={collection} onPress={vi.fn()} />,
    );
  });
  return renderer;
}

describe('DiscoveryCollectionRailCard responsive geometry', () => {
  beforeEach(() => {
    h.width = 390;
  });

  it.each([
    { viewport: 'compact phone', width: 320, cardWidth: 156 },
    { viewport: 'standard phone', width: 390, cardWidth: 179 },
    { viewport: 'tablet', width: 1024, cardWidth: 240 },
  ])('keeps a 4:3 media frame at the $viewport width', async ({ width, cardWidth }) => {
    const renderer = await renderAtWidth(width);
    const card = renderer.root.findByType('AnimatedPressable' as unknown as React.ElementType);
    const mediaFrame = renderer.root.find(
      (node) => node.props?.style?.height === Math.round(cardWidth * 4 / 3),
    );
    const image = renderer.root.findByType('CachedImage' as unknown as React.ElementType);

    expect(card.props.style.width).toBe(cardWidth);
    expect(mediaFrame.props.style).toMatchObject({ width: cardWidth, height: Math.round(cardWidth * 4 / 3) });
    expect(mediaFrame.props.style.height / mediaFrame.props.style.width).toBeCloseTo(4 / 3, 2);
    // This is a delivery-size hint; CachedImage/provider support is best
    // effort and is not asserted as a guarantee about arbitrary image hosts.
    expect(image.props.downscaleWidth).toBe(cardWidth);

    renderer.unmount();
  });
});
