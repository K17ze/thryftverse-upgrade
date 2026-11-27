import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { useNavigation } from '@react-navigation/native';
import { useHaptic } from '../../../hooks/useHaptic';
import { goldenLookFixture } from '../../core/projectStore/composition';
import { usePosterToolRail, type UsePosterToolRailInput, type PosterToolRail } from '../composer/usePosterToolRail';

vi.mock('../usePosterDraftExport', () => ({
  usePosterDraftExport: () => ({ canExportDraft: false, handleExportDraftImage: vi.fn() }),
}));
const pinState = vi.hoisted(() => ({ pinned: [] as Array<{ toolId: string }>, recordUse: vi.fn() }));
vi.mock('../../core/personalization/usePinnedTools', () => ({usePinnedTools: () => pinState}));

function fixture(
  haptic: UsePosterToolRailInput['haptic'],
  navigation: UsePosterToolRailInput['navigation'],
): UsePosterToolRailInput {
  const document = goldenLookFixture();
  return {
    document, page: document.pages[0],
    haptic, navigation,
    openSheet: vi.fn(), selectedLayer: null, updateLayer: vi.fn(), show: vi.fn(),
    pageCount: 1, cutoutSupported: false, showSafeZone: false, bottomSurface: 'tools',
    onEntryTypeChange: vi.fn(), setShowPreview: vi.fn(), setShowSafeZone: vi.fn(),
    setShowTemplates: vi.fn(), setSelectedClipId: vi.fn(), setUserRequestedTimeline: vi.fn(),
    setBottomSurface: vi.fn(), setPickerMode: vi.fn(), setEditingLayer: vi.fn(), setShowTextColorPicker: vi.fn(),
    handleAddText: vi.fn(), handleAddStickers: vi.fn(), handleAddProduct: vi.fn(),
    handleAddEffects: vi.fn(), handleDraw: vi.fn(), handleAddFrame: vi.fn(),
    handleTimelineToggle: vi.fn(), handleEditLayer: vi.fn(), handleReorderLayer: vi.fn(),
    handleDuplicateLayer: vi.fn(), handleDeleteLayer: vi.fn(), handleCropAction: vi.fn(),
    handleCutoutAction: vi.fn(), handleAdjustAction: vi.fn(), handleAutoAdjust: vi.fn(),
    handleMultiFront: vi.fn(), handleMultiBack: vi.fn(), handleMultiDelete: vi.fn(),
    handleMultiAlign: vi.fn(), multiSelectMode: false, selectedLayerIds: [],
    hasVideoContent: false, hasMultipleFrames: false, setShowFrameTray: vi.fn(),
  };
}

describe('poster tool rail plugin integration', () => {
  it('builds all contexts and keeps the Safe Zone action bound to current composer state', async () => {
    let rail: PosterToolRail | undefined;
    let input: UsePosterToolRailInput;
    function Probe({ active }: { active: boolean }) {
      const haptic = useHaptic();
      const navigation = useNavigation<UsePosterToolRailInput['navigation']>();
      input ??= fixture(haptic, navigation);
      rail = usePosterToolRail({ ...input, showSafeZone: active });
      return null;
    }
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => { renderer = TestRenderer.create(<Probe active={false} />); });
    const contexts = ['poster-photo-default', 'poster-video-default', 'poster-media-selected',
      'poster-text-selected', 'poster-sticker-selected', 'poster-product-selected'];
    for (const context of contexts) {
      const tools = rail?.toolGroups.find((group) => group.context === context)?.overflow ?? [];
      const safeZone = tools.find((tool) => tool.id === 'safe-zone');
      expect(safeZone, context).toBeDefined();
      expect(safeZone?.active).toBe(false);
      expect(tools.filter((tool) => tool.id === 'safe-zone')).toHaveLength(1);
    }
    await act(async () => { rail?.activeOverflowTools.find((tool) => tool.id === 'safe-zone')?.onPress(); });
    const setter = vi.mocked(input!.setShowSafeZone);
    const update = setter.mock.calls[0]?.[0];
    expect(typeof update).toBe('function');
    if (typeof update === 'function') expect(update(false)).toBe(true);
    await act(async () => { renderer.update(<Probe active />); });
    expect(rail?.activeOverflowTools.find((tool) => tool.id === 'safe-zone')?.active).toBe(true);
    await act(async () => renderer.unmount());
  });
});

it('removes layers from rail and adds to overflow after pinning', async () => {
  let rail!: PosterToolRail;
  let input!: UsePosterToolRailInput;

  const Probe = ({dock}:{dock:'tools'|'effects'}) => {
    const haptic = useHaptic();
    const navigation = useNavigation<UsePosterToolRailInput['navigation']>();
    const hooks = { haptic, navigation };
    input ??= fixture(hooks.haptic, hooks.navigation);
    rail = usePosterToolRail({...input,bottomSurface:dock});
    return null;
  };

  let tree!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    tree = TestRenderer.create(<Probe dock="tools" />);
  });
  try {
    const initialOverflowTools = rail.overflowSections.flatMap(section=>section.tools).map(t=>t.id);
    expect(rail.railModel.contract.cells.map(cell => cell.id)).toContain('layers');
    expect(initialOverflowTools).not.toContain('layers');

    pinState.pinned = [{ toolId: 'effects' }, { toolId: 'draw' }];
    await act(async () => {
      tree.update(<Probe dock="tools" />);
    });

    expect(rail.railModel.contract.cells.map(cell => cell.id)).not.toContain('layers');
    const overflowTools = rail.overflowSections.flatMap(section=>section.tools).map(t=>t.id);
    expect(overflowTools.filter(id => id === 'layers')).toHaveLength(1);
    expect(rail.railModel.contract.cells.map(cell => cell.id)).toContain('effects');

    expect(overflowTools).not.toContain('effects');

    const layersTool = rail.overflowSections.flatMap(section => section.tools).find(t => t.id === 'layers');
    expect(layersTool).toBeDefined();
    await act(async () => {
      layersTool!.onPress();
    });
    expect(input.openSheet).toHaveBeenCalledWith('layers');

    expect(rail.moreSummary.count).toBe(rail.activeOverflowTools.length);

    await act(async () => {
      tree.update(<Probe dock="effects" />);
    });

    expect(rail.railModel.contract.cells.length).toBe(0);
    const hiddenDockTools = rail.overflowSections.flatMap(section => section.tools).map(t => t.id);
    expect(hiddenDockTools.filter(id => id === 'effects')).toHaveLength(1);
    expect(hiddenDockTools.filter(id => id === 'layers')).toHaveLength(1);
  } finally {
    pinState.pinned = [];
    await act(async () => {
      tree.unmount();
    });
  }
});
