/**
 * lookToolRailConfig ordering contract.
 *
 * The Look composer's rail order is authored against the shipping Snapchat
 * editor's capture-review tool column (.flagship/oct13-snapchat/
 * 04-capture-review.xml), not preference. These tests pin the evidence-
 * derived order so a future tidy-up cannot silently reshuffle it:
 *
 *   look-default         → caption-first (Text), sticker-family (Items),
 *                          attachment (Photo), spatial (Layout) last
 *   look-media-selected  → look/feel leads (Effects, Adjust), structural
 *                          utilities close (Replace, Crop)
 */
import { describe, expect, it, vi } from 'vitest';

import { buildLookToolGroups, type LookToolRailParams } from '../lookToolRailConfig';
import type { CreatorLayer } from '../../core/projectStore/composition';

function params(overrides: Partial<LookToolRailParams> = {}): LookToolRailParams {
  return {
    selectedLayer: null,
    cutoutSupported: true,
    // Labels resolve through the creator namespace; the ordering contract
    // under test does not depend on copy, so the key itself is the label.
    t: ((key: string) => key) as LookToolRailParams['t'],
    handleAddPhoto: vi.fn(),
    handleOpenItems: vi.fn(),
    handleAddText: vi.fn(),
    handleOpenLayout: vi.fn(),
    handleCutoutAction: vi.fn(),
    handleReplaceMedia: vi.fn(),
    handleAdjustAction: vi.fn(),
    handleAutoAdjust: vi.fn(),
    handleEffectsAction: vi.fn(),
    handleReorderLayer: vi.fn(),
    handleDuplicateLayer: vi.fn(),
    handleDeleteLayer: vi.fn(),
    handleLinkItem: vi.fn(),
    handleEditLayer: vi.fn(),
    handleTextEditAction: vi.fn(),
    handleTextFontAction: vi.fn(),
    handleTextColorAction: vi.fn(),
    handleTextAlignAction: vi.fn(),
    handleCopyLayer: vi.fn(),
    handlePasteLayer: vi.fn(),
    canPaste: false,
    handleMultiFront: vi.fn(),
    handleMultiBack: vi.fn(),
    handleMultiDelete: vi.fn(),
    handleMultiAlign: vi.fn(),
    setCropTarget: vi.fn(),
    handleAddStickers: vi.fn(),
    handleAddGif: vi.fn(),
    handleAddShape: vi.fn(),
    ...overrides,
  };
}

const groupFor = (context: string, p: LookToolRailParams) =>
  buildLookToolGroups(p).find((g) => g.context === context)!;

const photoLayer = {
  id: 'm1',
  type: 'media',
  payload: { mediaType: 'image' },
} as unknown as CreatorLayer;

const videoLayer = {
  id: 'm2',
  type: 'media',
  payload: { mediaType: 'video' },
} as unknown as CreatorLayer;

describe('look-default tool order', () => {
  it('leads with the caption tool, then sticker-family, then attachment, then layout', () => {
    const group = groupFor('look-default', params());
    expect(group.primary.map((t) => t.id)).toEqual([
      'look-text',
      'look-items',
      'look-add-photo',
      'look-layout',
    ]);
  });

  it('keeps the decorative sticker tools in overflow, sticker-family first', () => {
    const group = groupFor('look-default', params());
    expect(group.overflow.map((t) => t.id)).toEqual([
      'look-stickers',
      'look-gif',
      'look-shape',
    ]);
  });
});

describe('look-media-selected tool order', () => {
  it('leads with look/feel tools and closes with structural utilities', () => {
    const group = groupFor('look-media-selected', params({ selectedLayer: photoLayer }));
    expect(group.primary.map((t) => t.id)).toEqual([
      'look-media-effects',
      'look-media-adjust',
      'look-media-replace',
      'look-media-crop',
    ]);
  });

  it('keeps enhance/auto and cutout at the head of the overflow, in rail order', () => {
    const group = groupFor('look-media-selected', params({ selectedLayer: photoLayer }));
    expect(group.overflow.slice(0, 2).map((t) => t.id)).toEqual([
      'look-media-auto',
      'look-media-cutout',
    ]);
  });

  it('still gates still-image tools off for video media', () => {
    const group = groupFor('look-media-selected', params({ selectedLayer: videoLayer }));
    const ids = [...group.primary, ...group.overflow].map((t) => t.id);
    expect(ids).not.toContain('look-media-crop');
    expect(ids).not.toContain('look-media-cutout');
    expect(group.primary.map((t) => t.id)).toEqual([
      'look-media-effects',
      'look-media-adjust',
      'look-media-replace',
    ]);
  });
});
