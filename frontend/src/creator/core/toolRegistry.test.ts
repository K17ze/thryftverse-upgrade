/**
 * toolRegistry selector contracts.
 *
 * The rail's two invariants are enforced here, not in each composer:
 *
 *   1. Spill — a group that authors more primary tools than the rail can
 *      carry (RAIL_MAX_PRIMARY) keeps the extras reachable: they resolve
 *      through getOverflowTools instead of being silently sliced away.
 *   2. Dedup — a tool authored in both lanes (primary AND overflow, e.g.
 *      `layers` inside sharedOverflow) resolves to exactly one surface:
 *      the rail when it fits, the sheet when it doesn't.
 *
 * The poster groups are built through the real buildPosterToolRail so the
 * contract is exercised against the authored tool sets, not fixtures.
 */
import { describe, expect, it, vi } from 'vitest';

import {
  RAIL_MAX_PRIMARY,
  deriveToolActiveState,
  filterToolsByCapability,
  getOverflowTools,
  getPrimaryTools,
  getToolsForContext,
  hasOverflow,
  type ToolGroup,
} from './toolRegistry';
import { buildPosterToolRail, type BuildPosterToolRailInput } from '../poster/posterToolRailConfig';

// ── Fixtures ─────────────────────────────────────────────────────────

const tool = (id: string) => ({
  id,
  label: id,
  icon: 'star' as const,
  onPress: vi.fn(),
  accessibilityLabel: id,
});

function posterGroups(overrides: Partial<BuildPosterToolRailInput> = {}): ToolGroup[] {
  const input: BuildPosterToolRailInput = {
    haptic: { light: vi.fn(), medium: vi.fn(), heavy: vi.fn(), selection: vi.fn() } as never,
    t: ((key: string) => key) as never,
    openSheet: vi.fn(),
    selectedLayer: null,
    updateLayer: vi.fn(),
    show: vi.fn(),
    navigation: { navigate: vi.fn() } as never,
    pageCount: 1,
    cutoutSupported: false,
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
  return buildPosterToolRail(input);
}

// ── Rail capacity ────────────────────────────────────────────────────

describe('RAIL_MAX_PRIMARY', () => {
  it('is the shared four-slot rail capacity', () => {
    expect(RAIL_MAX_PRIMARY).toBe(4);
  });
});

// ── Spill: primaries past the cap resolve through overflow ───────────

describe('getOverflowTools spill', () => {
  it('moves primary tools past RAIL_MAX_PRIMARY into overflow, in order', () => {
    const groups: ToolGroup[] = [{
      context: 'poster-photo-default',
      primary: [tool('a'), tool('b'), tool('c'), tool('d'), tool('e'), tool('f')],
      overflow: [tool('x')],
    }];
    expect(getPrimaryTools('poster-photo-default', groups).map((t) => t.id))
      .toEqual(['a', 'b', 'c', 'd']);
    expect(getOverflowTools('poster-photo-default', groups).map((t) => t.id))
      .toEqual(['e', 'f', 'x']);
  });

  it('keeps a spilled primary that is also authored in overflow reachable once', () => {
    const groups: ToolGroup[] = [{
      context: 'poster-photo-default',
      primary: [tool('a'), tool('b'), tool('c'), tool('d'), tool('e')],
      overflow: [tool('e'), tool('x')],
    }];
    const overflowIds = getOverflowTools('poster-photo-default', groups).map((t) => t.id);
    expect(overflowIds).toEqual(['e', 'x']);
  });
});

// ── Dedup: a tool authored in both lanes resolves once ───────────────

describe('primary/overflow dedup', () => {
  it('drops an overflow entry whose id is rail-visible in primary', () => {
    const groups: ToolGroup[] = [{
      context: 'poster-photo-default',
      primary: [tool('a'), tool('b'), tool('c'), tool('layers'), tool('e')],
      overflow: [tool('layers'), tool('x')],
    }];
    const primaryIds = getPrimaryTools('poster-photo-default', groups).map((t) => t.id);
    const overflowIds = getOverflowTools('poster-photo-default', groups).map((t) => t.id);
    expect(primaryIds).toContain('layers');
    expect(overflowIds).not.toContain('layers');
    expect(overflowIds).toEqual(['e', 'x']);
  });

  it('never returns the same id from both selectors', () => {
    const groups: ToolGroup[] = [{
      context: 'poster-photo-default',
      primary: [tool('a'), tool('b'), tool('layers'), tool('d'), tool('e')],
      overflow: [tool('layers'), tool('x'), tool('x')],
    }];
    const primaryIds = new Set(getPrimaryTools('poster-photo-default', groups).map((t) => t.id));
    const overflowIds = getOverflowTools('poster-photo-default', groups).map((t) => t.id);
    for (const id of overflowIds) expect(primaryIds.has(id)).toBe(false);
    expect(new Set(overflowIds).size).toBe(overflowIds.length);
  });

  it('dedups getToolsForContext by id, rail copy winning', () => {
    const groups: ToolGroup[] = [{
      context: 'poster-photo-default',
      primary: [tool('a'), tool('layers')],
      overflow: [tool('layers'), tool('x')],
    }];
    const ids = getToolsForContext('poster-photo-default', groups).map((t) => t.id);
    expect(ids).toEqual(['a', 'layers', 'x']);
  });
});

// ── Authored poster groups: nothing unreachable, nothing doubled ─────

describe('poster tool rail groups', () => {
  const groups = posterGroups();

  it('spills every primary past the cap into overflow for its context', () => {
    for (const group of groups) {
      const visiblePrimary = filterToolsByCapability(group.primary);
      const spilled = visiblePrimary.slice(RAIL_MAX_PRIMARY).map((t) => t.id);
      const overflowIds = new Set(getOverflowTools(group.context, groups).map((t) => t.id));
      for (const id of spilled) {
        expect(overflowIds.has(id), `${group.context}: spilled primary '${id}' missing from overflow`).toBe(true);
      }
    }
  });

  it('keeps every authored tool id reachable in its context', () => {
    for (const group of groups) {
      const reachable = new Set([
        ...getPrimaryTools(group.context, groups).map((t) => t.id),
        ...getOverflowTools(group.context, groups).map((t) => t.id),
      ]);
      const authored = filterToolsByCapability([...group.primary, ...group.overflow])
        .map((t) => t.id);
      for (const id of authored) {
        expect(reachable.has(id), `${group.context}: tool '${id}' unreachable`).toBe(true);
      }
    }
  });

  it('surfaces the previously dead `product` tool for poster-photo-default', () => {
    const group = groups.find((g) => g.context === 'poster-photo-default')!;
    expect(group.primary.map((t) => t.id)).toContain('product');
    expect(getPrimaryTools('poster-photo-default', groups).map((t) => t.id))
      .not.toContain('product');
    expect(getOverflowTools('poster-photo-default', groups).map((t) => t.id))
      .toContain('product');
  });

  it('does not repeat `layers` in poster-photo-default overflow (it is rail-visible)', () => {
    expect(getPrimaryTools('poster-photo-default', groups).map((t) => t.id)).toContain('layers');
    expect(getOverflowTools('poster-photo-default', groups).map((t) => t.id))
      .not.toContain('layers');
  });
});

// ── hasOverflow follows the resolved set ─────────────────────────────

describe('hasOverflow', () => {
  it('reflects spilled primaries', () => {
    const groups: ToolGroup[] = [{
      context: 'poster-photo-default',
      primary: [tool('a'), tool('b'), tool('c'), tool('d'), tool('e')],
      overflow: [],
    }];
    expect(hasOverflow('poster-photo-default', groups)).toBe(true);
  });
});

// ── deriveToolActiveState: mode-persistent surfaces ──────────────────

describe('deriveToolActiveState', () => {
  it('marks draw active while the draw workspace is open', () => {
    expect(deriveToolActiveState('draw', { drawMode: true })).toBe(true);
    expect(deriveToolActiveState('draw', { drawMode: false, hasDraw: false })).toBe(false);
    expect(deriveToolActiveState('draw', { hasDraw: true })).toBe(true);
  });

  it('marks crop active while the crop editor is open', () => {
    expect(deriveToolActiveState('crop', { cropMode: true })).toBe(true);
    expect(deriveToolActiveState('crop', {})).toBe(false);
  });

  it('marks cutout active while the cutout preview is open or a mask exists', () => {
    expect(deriveToolActiveState('cutout', { cutoutPreview: true })).toBe(true);
    expect(deriveToolActiveState('cutout', { hasMask: true })).toBe(true);
    expect(deriveToolActiveState('cutout', {})).toBe(false);
  });

  it('keeps activeToolId precedence', () => {
    expect(deriveToolActiveState('anything', { activeToolId: 'anything' })).toBe(true);
    expect(deriveToolActiveState('other', { activeToolId: 'anything' })).toBe(false);
  });
});
