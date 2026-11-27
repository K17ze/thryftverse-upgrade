import React from 'react';
import type { View } from 'react-native';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { useSharedValue } from 'react-native-reanimated';
import { LIGHT_COLORS } from '../../../../constants/colors';
import { useHaptic } from '../../../../hooks/useHaptic';
import { goldenLookFixture, type CreatorPage } from '../../../core/projectStore/composition';
import type { CreatorCanvasProps, VideoPlayerRef } from '../../../canvas/CreatorCanvas';
import { LookCanvasStage } from '../LookCanvasStage';

const player: VideoPlayerRef = {
  play: vi.fn(), pause: vi.fn(), seekBy: vi.fn(), replay: vi.fn(),
  currentTime: 1, duration: 5, muted: false, loop: true, volume: 1,
  playbackRate: 1, playing: true, status: 'readyToPlay',
};
const canvas = vi.hoisted(() => ({ props: null as CreatorCanvasProps | null }));

vi.mock('../../../canvas/CreatorCanvas', () => ({
  CreatorCanvas: (props: CreatorCanvasProps) => {
    canvas.props = props;
    const { videoPlayerRef } = props;
    React.useEffect(() => {
      if (videoPlayerRef) videoPlayerRef.current = player;
      return () => { if (videoPlayerRef) videoPlayerRef.current = null; };
    }, [videoPlayerRef]);
    return null;
  },
}));
vi.mock('../../../controls/LayerFloatingMenu', () => ({ LayerFloatingMenu: () => null }));
vi.mock('../../../surfaces/TrashZone', () => ({ TrashZone: () => null }));
vi.mock('../../../tools/text/InlineTextEditor', () => ({ InlineTextEditor: () => null }));

describe('Look canvas playback ownership', () => {
  it('lets the export owner pause the canvas player and releases its ref on unmount', async () => {
    const ref: React.MutableRefObject<VideoPlayerRef | null> = { current: null };
    const document = goldenLookFixture();
    function Probe({ previewPage }: { previewPage?: CreatorPage }) {
      const haptic = useHaptic();
      const manipulation = useSharedValue(0);
      const trash = useSharedValue(0);
      return <LookCanvasStage
        canvasVerticalOffset={0} canvasHorizontalOffset={0} canvasViewRef={React.createRef<View>()}
        document={document} page={document.pages[0]} canvasWidth={320} canvasHeight={400}
        layoutPreviewPage={previewPage}
        selectedLayerId={null} selectedLayerIds={[]} handleLayerPress={vi.fn()}
        handleCanvasPress={vi.fn()} commitLayerTransform={vi.fn()} multiSelectMode={false}
        videoPlayerRef={ref} handleOverlapCycle={vi.fn()} handleEditLayer={vi.fn()} setEditingTextLayerId={vi.fn()}
        haptic={haptic} setMultiSelectMode={vi.fn()} selectLayers={vi.fn()}
        handleMultiDragStart={vi.fn()} handleMultiDragCommit={vi.fn()} removeLayer={vi.fn()}
        showSafeZone={false} insets={{ top: 0, bottom: 0, left: 0, right: 0 }}
        manipulationActiveSV={manipulation} setIsManipulating={vi.fn()} isInTrashZoneSV={trash}
        floatingMenuVisible={false} isManipulating={false} floatingMenuActions={[]}
        floatingMenuPos={{ x: 0, y: 0 }} editingTextLayerId={null} updateLayer={vi.fn()} addLayer={vi.fn()}
        screenWidth={390} screenHeight={844} isLoadingSourceLook={false} isLoadingDraft={false}
        draftError={null} sourceLookError={false} handleRetrySourceLook={vi.fn()} colors={LIGHT_COLORS}
      />;
    }
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => { renderer = TestRenderer.create(<Probe />); });
    expect(ref.current).toBe(player);
    ref.current?.pause();
    expect(player.pause).toHaveBeenCalledOnce();
    const preview = { ...document.pages[0], layers: [] };
    await act(async () => renderer.update(<Probe previewPage={preview} />));
    expect(canvas.props?.page).toBe(preview);
    expect(canvas.props?.mode).toBe('preview');
    expect(canvas.props?.document).toBe(document);
    await act(async () => renderer.update(<Probe />));
    expect(canvas.props?.page).toBe(document.pages[0]);
    expect(canvas.props?.mode).toBe('edit');
    await act(async () => renderer.unmount());
    expect(ref.current).toBeNull();
  });
});
