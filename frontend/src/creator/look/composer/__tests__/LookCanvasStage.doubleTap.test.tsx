import React from 'react';
import type { View } from 'react-native';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { useSharedValue } from 'react-native-reanimated';
import { LIGHT_COLORS } from '../../../../constants/colors';
import { useHaptic } from '../../../../hooks/useHaptic';
import { goldenLookFixture } from '../../../core/projectStore/composition';
import type { CreatorCanvasProps } from '../../../canvas/CreatorCanvas';
import { LookCanvasStage } from '../LookCanvasStage';

// Double-tap-to-edit parity with the Poster canvas: text opens the
// in-place editor; every other picker-mapped layer delegates to
// handleEditLayer (which reopens its editor — media swap, product link,
// sticker sheets).

const canvas = vi.hoisted(() => ({ props: null as CreatorCanvasProps | null }));

vi.mock('../../../canvas/CreatorCanvas', () => ({
  isFullBleedMediaLayer: (layer: { type: string; width: number; height: number }) =>
    layer.type === 'media' && layer.width >= 1 && layer.height >= 1,
  CreatorCanvas: (props: CreatorCanvasProps) => {
    canvas.props = props;
    return null;
  },
}));
vi.mock('../../../controls/LayerFloatingMenu', () => ({ LayerFloatingMenu: () => null }));
vi.mock('../../../surfaces/TrashZone', () => ({ TrashZone: () => null }));
vi.mock('../../../tools/text/InlineTextEditor', () => ({ InlineTextEditor: () => null }));

async function mount(multiSelectMode = false, selectedLayerIds: string[] = [], editingTextLayerId: string | null = null) {
  const document = goldenLookFixture();
  const handleEditLayer = vi.fn();
  const setEditingTextLayerId = vi.fn();
  const handleOverlapCycle = vi.fn();
  const selectLayers = vi.fn();
  function Probe() {
    const haptic = useHaptic();
    const manipulation = useSharedValue(0);
    const trash = useSharedValue(0);
    return <LookCanvasStage
      canvasVerticalOffset={0} canvasHorizontalOffset={0} canvasViewRef={React.createRef<View>()}
      document={document} page={document.pages[0]} canvasWidth={320} canvasHeight={400}
      selectedLayerId={selectedLayerIds[0] ?? null} selectedLayerIds={selectedLayerIds} handleLayerPress={vi.fn()}
      handleCanvasPress={vi.fn()} commitLayerTransform={vi.fn()} multiSelectMode={multiSelectMode}
      handleOverlapCycle={handleOverlapCycle} handleEditLayer={handleEditLayer}
      setEditingTextLayerId={setEditingTextLayerId}
      haptic={haptic} setMultiSelectMode={vi.fn()} selectLayers={selectLayers}
      handleMultiDragStart={vi.fn()} handleMultiDragCommit={vi.fn()} removeLayer={vi.fn()}
      showSafeZone={false} insets={{ top: 0, bottom: 0, left: 0, right: 0 }}
      manipulationActiveSV={manipulation} setIsManipulating={vi.fn()} isInTrashZoneSV={trash}
      floatingMenuVisible={false} isManipulating={false} floatingMenuActions={[]}
      floatingMenuPos={{ x: 0, y: 0 }} editingTextLayerId={editingTextLayerId} updateLayer={vi.fn()} addLayer={vi.fn()}
      screenWidth={390} screenHeight={844} isLoadingSourceLook={false} isLoadingDraft={false}
      draftError={null} sourceLookError={false} handleRetrySourceLook={vi.fn()} colors={LIGHT_COLORS}
    />;
  }
  let renderer!: TestRenderer.ReactTestRenderer;
  await act(async () => { renderer = TestRenderer.create(<Probe />); });
  return {
    document,
    handleEditLayer,
    setEditingTextLayerId,
    handleOverlapCycle,
    selectLayers,
    doubleTap: (layerId: string) => act(() => canvas.props!.onLayerDoubleTap!(layerId)),
    accessibilitySelect: (layerId: string) => act(() => canvas.props!.onAccessibilityLayerSelect!(layerId)),
    unmount: () => act(() => renderer.unmount()),
  };
}

describe('Look canvas double-tap-to-edit', () => {
  it('opens the editor for a media layer (poster grammar parity)', async () => {
    const t = await mount();
    t.doubleTap('media_primary');
    expect(t.handleEditLayer).toHaveBeenCalledTimes(1);
    expect(t.handleEditLayer).toHaveBeenCalledWith(
      t.document.pages[0].layers.find((l) => l.id === 'media_primary'));
    expect(t.setEditingTextLayerId).not.toHaveBeenCalled();
    t.unmount();
  });

  it('opens the editor for a product layer', async () => {
    const t = await mount();
    t.doubleTap('prod_jacket');
    expect(t.handleEditLayer).toHaveBeenCalledTimes(1);
    expect(t.setEditingTextLayerId).not.toHaveBeenCalled();
    t.unmount();
  });

  it('keeps in-place text editing for a text layer', async () => {
    const t = await mount();
    t.doubleTap('text_headline');
    expect(t.setEditingTextLayerId).toHaveBeenCalledWith('text_headline');
    // Text never reaches the picker — the inline editor owns it.
    expect(t.handleEditLayer).not.toHaveBeenCalled();
    t.unmount();
  });

  it('displays the live editor without drawing the committed caption underneath', async () => {
    const t = await mount(false, ['text_headline'], 'text_headline');
    expect(canvas.props?.layerContentOverrides?.get('text_headline')).toBeNull();
    expect(canvas.props?.layerContentOverrides?.has('media_primary')).toBe(false);
    t.unmount();
  });

  it('cycles overlapped layers in multi-select mode instead of editing', async () => {
    const t = await mount(true);
    t.doubleTap('media_primary');
    expect(t.handleOverlapCycle).toHaveBeenCalledWith('media_primary');
    expect(t.handleEditLayer).not.toHaveBeenCalled();
    expect(t.setEditingTextLayerId).not.toHaveBeenCalled();
    t.unmount();
  });

  it('promotes the accessible primary while retaining every selected layer', async () => {
    const t = await mount(true, ['media_primary', 'text_headline']);
    t.accessibilitySelect('text_headline');
    expect(t.selectLayers).toHaveBeenCalledWith(['text_headline', 'media_primary']);
    t.unmount();
  });
});
