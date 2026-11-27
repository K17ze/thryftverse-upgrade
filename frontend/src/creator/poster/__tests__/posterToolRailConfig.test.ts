/**
 * posterToolRailConfig — mode-active state wiring.
 *
 * The rail marks a tool active when the mode it owns is open: the effects
 * surface (driven by `bottomSurface`, already an input) and the
 * mode-persistent surfaces described by the optional `compositionContext`
 * snapshot (draw workspace, crop editor, cutout preview, applied effects).
 */
import { describe, expect, it, vi } from 'vitest';

import { buildPosterToolRail, type BuildPosterToolRailInput } from '../posterToolRailConfig';
import type { CreatorLayer } from '../../core/projectStore/composition';
import {
  getOverflowTools,
  getPrimaryTools,
  type CompositionContext,
  type ToolDefinition,
  type ToolGroup,
} from '../../core/toolRegistry';

function input(overrides: Partial<BuildPosterToolRailInput> = {}): BuildPosterToolRailInput {
  return {
    haptic: { light: vi.fn(), medium: vi.fn(), heavy: vi.fn(), selection: vi.fn() } as never,
    t: ((key: string) => key) as never,
    openSheet: vi.fn(),
    selectedLayer: null,
    updateLayer: vi.fn(),
    show: vi.fn(),
    navigation: { navigate: vi.fn() } as never,
    pageCount: 1,
    cutoutSupported: true,
    showSafeZone: false,
    bottomSurface: 'tools',
    onEntryTypeChange: vi.fn(),
    setShowPreview: vi.fn(),
    setShowSafeZone: vi.fn(),
    setShowTemplates: vi.fn(),
    setSelectedClipId: vi.fn(),
    setUserRequestedTimeline: vi.fn(),
    setBottomSurface: vi.fn(),
    setPickerMode: vi.fn(),
    setEditingLayer: vi.fn(),
    setShowTextColorPicker: vi.fn(),
    handleAddText: vi.fn(),
    handleAddStickers: vi.fn(),
    handleAddProduct: vi.fn(),
    handleAddEffects: vi.fn(),
    handleDraw: vi.fn(),
    handleAddFrame: vi.fn(),
    handleTimelineToggle: vi.fn(),
    handleEditLayer: vi.fn(),
    handleReorderLayer: vi.fn(),
    handleDuplicateLayer: vi.fn(),
    handleDeleteLayer: vi.fn(),
    handleCropAction: vi.fn(),
    handleCutoutAction: vi.fn(),
    handleAdjustAction: vi.fn(),
    handleAutoAdjust: vi.fn(),
    handleMultiFront: vi.fn(),
    handleMultiBack: vi.fn(),
    handleMultiDelete: vi.fn(),
    handleMultiAlign: vi.fn(),
    ...overrides,
  };
}

const mediaLayer = {
  id: 'm1',
  type: 'media',
  payload: { mediaType: 'image', mediaUri: 'file://photo.jpg' },
} as unknown as CreatorLayer;

const groupsFor = (overrides: Partial<BuildPosterToolRailInput> = {}): ToolGroup[] =>
  buildPosterToolRail(input(overrides));

const toolIn = (
  groups: ToolGroup[],
  context: ToolGroup['context'],
  id: string,
  lane: 'primary' | 'overflow',
): ToolDefinition | undefined => {
  const resolved = lane === 'primary'
    ? getPrimaryTools(context, groups)
    : getOverflowTools(context, groups);
  return resolved.find((tool) => tool.id === id);
};

describe('poster rail active state', () => {
  it('marks effects and adjust active while the effects surface is open', () => {
    const groups = groupsFor({ bottomSurface: 'effects', selectedLayer: mediaLayer });
    expect(toolIn(groups, 'poster-media-selected', 'effects', 'primary')?.active).toBe(true);
    expect(toolIn(groups, 'poster-media-selected', 'adjust', 'primary')?.active).toBe(true);
    expect(toolIn(groups, 'poster-photo-default', 'effects', 'overflow')?.active).toBe(true);
  });

  it('leaves effects tools inactive on the tools surface', () => {
    const groups = groupsFor({ bottomSurface: 'tools', selectedLayer: mediaLayer });
    expect(toolIn(groups, 'poster-media-selected', 'effects', 'primary')?.active).toBe(false);
  });

  it('marks timeline active only while the timeline surface is open', () => {
    const open = groupsFor({ bottomSurface: 'timeline' });
    const closed = groupsFor({ bottomSurface: 'tools' });
    expect(toolIn(open, 'poster-photo-default', 'timeline', 'overflow')?.active).toBe(true);
    expect(toolIn(closed, 'poster-photo-default', 'timeline', 'overflow')?.active).toBe(false);
  });

  it('derives draw active state from compositionContext.drawMode', () => {
    const ctx: CompositionContext = { drawMode: true };
    const groups = groupsFor({ compositionContext: ctx });
    expect(toolIn(groups, 'poster-photo-default', 'draw', 'primary')?.active).toBe(true);
    // The same mode marks the video rail's draw overflow entry.
    expect(toolIn(groups, 'poster-video-default', 'draw', 'overflow')?.active).toBe(true);
  });

  it('derives crop and cutout active state from compositionContext', () => {
    const groups = groupsFor({
      selectedLayer: mediaLayer,
      compositionContext: { cropMode: true, cutoutPreview: true },
    });
    expect(toolIn(groups, 'poster-media-selected', 'crop', 'primary')?.active).toBe(true);
    expect(toolIn(groups, 'poster-media-selected', 'cutout', 'overflow')?.active).toBe(true);
  });

  it('derives effects active state from compositionContext.hasEffects', () => {
    const groups = groupsFor({
      selectedLayer: mediaLayer,
      compositionContext: { hasEffects: true },
    });
    expect(toolIn(groups, 'poster-media-selected', 'effects', 'primary')?.active).toBe(true);
  });

  it('keeps tools inactive when no compositionContext is supplied', () => {
    const groups = groupsFor({ selectedLayer: mediaLayer });
    expect(toolIn(groups, 'poster-media-selected', 'crop', 'primary')?.active).toBe(false);
    expect(toolIn(groups, 'poster-photo-default', 'draw', 'primary')?.active).toBe(false);
  });
});
