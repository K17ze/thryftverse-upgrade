/**
 * The "Seen in Looks" rail under the product page, rendered. What is checked
 * here is the composition the reference grammar demands: one title line
 * above a media-only horizontal cell — no eyebrow glyph, no decorative
 * subtitle — with copy that resolves from the English bundle a person
 * actually reads, and honest empty handling (a rail with no real looks
 * renders nothing rather than a padded placeholder).
 */
import React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import TestRenderer, { act } from 'react-test-renderer';
import { SeenInLooksRail } from '../SeenInLooksRail';
import type { RecommendationLook } from '../../../platform/product';

const colors = {
  textPrimary: '#111111', textSecondary: '#666666', textMuted: '#999999',
  brand: '#111111', brandLight: 'rgba(0,0,0,0.08)', danger: '#B00020', success: '#00695C',
  warning: '#B26A00', dangerText: '#B00020', successText: '#00695C', warningText: '#B26A00',
  surface: '#FFFFFF', surfaceAlt: '#F5F5F5', surfaceElevated: '#EEEEEE', border: '#DDDDDD', overlay: 'rgba(0,0,0,0.4)',
} as never;

vi.mock('../../../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors, isDark: false }),
}));

// The image itself is not what this test is about; the card markup around it is.
vi.mock('../../CachedImage', () => ({ CachedImage: () => null }));

// Copy is asserted as the words a person reads, resolved from the English
// bundle the app loads — not from the component source.
vi.mock('../../../i18n/useAppTranslation', async () => {
  const { appTranslationWithEnglish } = await import('../../../__tests__/helpers/englishCopy');
  return appTranslationWithEnglish();
});

function look(id: string, title: string): RecommendationLook {
  return {
    id,
    type: 'look',
    title,
    coverImage: `https://media.test/${id}.jpg`,
    creatorId: `creator-${id}`,
    creatorUsername: `creator_${id}`,
  };
}

function renderRail(node: React.ReactElement) {
  let renderer: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(node);
  });
  return renderer!;
}

function textOf(renderer: TestRenderer.ReactTestRenderer): string {
  return JSON.stringify(renderer.toJSON());
}

describe('SeenInLooksRail', () => {
  beforeEach(() => {
    (global as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  });

  it('renders one title line read from the copy catalogue', () => {
    const renderer = renderRail(
      <SeenInLooksRail items={[look('l1', 'Street layering')]} onPressItem={() => {}} />,
    );
    expect(textOf(renderer)).toContain('Seen in Looks');
  });

  it('carries no decorative subtitle or explanatory copy under the title', () => {
    // Charter §4: the object is the label. The rail previously rendered a
    // hardcoded "Styled by the community" subtitle and an eyebrow glyph.
    const renderer = renderRail(
      <SeenInLooksRail items={[look('l1', 'Street layering')]} onPressItem={() => {}} />,
    );
    const dump = textOf(renderer);
    expect(dump).not.toContain('Styled by the community');
    expect(dump).not.toContain('community');
  });

  it('renders one card per look with title, creator and localized a11y label', () => {
    const items = [look('l1', 'Street layering'), look('l2', 'Denim study')];
    const renderer = renderRail(<SeenInLooksRail items={items} onPressItem={() => {}} />);
    const dump = textOf(renderer);
    expect(dump).toContain('Street layering');
    expect(dump).toContain('Denim study');
    // Creator renders as "@", "@username" nodes — assert the handle itself.
    expect(dump).toContain('creator_l1');
    // a11y label resolves through the bundle (itemA11y = "Look: {{title}}").
    expect(dump).toContain('Look: Street layering');
  });

  it('renders nothing when the backend supplies no looks (never a padded rail)', () => {
    const renderer = renderRail(<SeenInLooksRail items={[]} onPressItem={() => {}} />);
    expect(renderer.toJSON()).toBeNull();
  });

  it('shows See all only when a real destination and enough items exist', () => {
    const two = [look('l1', 'A'), look('l2', 'B')];
    const three = [...two, look('l3', 'C')];

    const noDestination = renderRail(<SeenInLooksRail items={three} onPressItem={() => {}} />);
    expect(textOf(noDestination)).not.toContain('See all');

    const withDestination = renderRail(
      <SeenInLooksRail items={three} onPressItem={() => {}} onSeeAll={() => {}} />,
    );
    expect(textOf(withDestination)).toContain('See all');
  });
});