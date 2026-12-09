import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../../surfaces/CreatorPreviewOverlay', () => ({ CreatorPreviewOverlay: () => null }));
vi.mock('../../../surfaces/CreatorLayersSheet', () => ({ CreatorLayersSheet: () => null }));
vi.mock('../../../publish/CreatorPublishSheet', () => ({ CreatorPublishSheet: () => null }));
vi.mock('../../../surfaces/InstantCutSheet', () => ({ InstantCutSheet: () => null }));
vi.mock('../../../surfaces/CreatorSettingsSheet', () => ({ CreatorSettingsSheet: () => null }));
vi.mock('../../../surfaces/HelpShortcutsSheet', () => ({ HelpShortcutsSheet: () => null }));
vi.mock('../../BackgroundSheet', () => ({ BackgroundSheet: () => null }));
vi.mock('../../../tools/effects/AIEffectBrowserSheet', () => ({ AIEffectBrowserSheet: () => null }));
vi.mock('../../../surfaces/AccessibilityMoveSheet', () => ({ AccessibilityMoveSheet: () => null }));
vi.mock('../../../surfaces/AccessibilityZOrderSheet', () => ({ AccessibilityZOrderSheet: () => null }));
vi.mock('../../../surfaces/AccessibilityTransformSheet', () => ({ AccessibilityTransformSheet: () => null }));
vi.mock('../../../surfaces/CreatorTemplateBrowser', () => ({ CreatorTemplateBrowser: () => null }));
vi.mock('../../../surfaces/CreatorCropSheet', () => ({ CreatorCropSheet: () => null }));
vi.mock('../../CreatorCutoutSheet', () => ({ CreatorCutoutSheet: () => null }));
vi.mock('../../../surfaces/CutoutPreviewSheet', () => ({ CutoutPreviewSheet: () => null }));
vi.mock('../../../surfaces/CreatorAssetPicker', () => ({ CreatorAssetPicker: () => null }));
vi.mock('../../../../components/ConfirmationSheet', () => ({ ConfirmationSheet: () => null }));
vi.mock('../../../surfaces/cropSheet/cropSheetShared', () => ({
  buildCropCommit: vi.fn(),
  cropSourceHasAlpha: vi.fn(() => false),
}));
vi.mock('../../../core/cutout/cutoutSticker', () => ({
  buildCutoutStickerLayer: vi.fn(),
  cutoutContentAspect: vi.fn(),
}));
vi.mock('../../../core/cutout/CutoutService', () => ({ CutoutResult: {} }));
vi.mock('../../../shared/layerUtils', () => ({ layerTypeLabel: vi.fn(() => 'Text') }));
vi.mock('../../../../hooks/useHaptic', () => ({
  useHaptic: () => ({ light: vi.fn(), selection: vi.fn() }),
}));
vi.mock('../../../../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors: {
    textPrimary: '#111111',
    textSecondary: '#666666',
    textMuted: '#999999',
    brand: '#2D68FF',
    surface: '#FFFFFF',
    surfaceElevated: '#EEEEEE',
    border: '#E5E5E5',
    overlay: 'rgba(0,0,0,0.4)',
  }, isDark: false }),
}));

vi.mock('../../../color', () => ({
  CreatorColorPicker: (props: Record<string, unknown>) => React.createElement('CreatorColorPicker', props),
  toHexString: vi.fn(() => '#FFFFFF'),
}));

vi.mock('../../../../components/AnimatedPressable', () => ({
  AnimatedPressable: ({ children, ...props }: { children?: React.ReactNode; [key: string]: unknown }) =>
    React.createElement('AnimatedPressable', props, children),
}));

vi.mock('../../../shared/CreatorAnimations', () => ({
  SheetContainer: ({ children, onClose, ...props }: { children?: React.ReactNode; onClose: () => void; [key: string]: unknown }) =>
    React.createElement(
      'SheetSurface',
      { ...props, onClose, accessibilityViewIsModal: true },
      React.createElement('Pressable', {
        accessibilityLabel: 'Done',
        accessibilityRole: 'button',
        onPress: onClose,
      }),
      children,
    ),
}));

vi.mock('../../../../components/common/AppIcon', () => ({ AppIcon: () => null }));
vi.mock('../../../color/SVPlane', () => ({ SVPlane: () => null }));
vi.mock('../../../color/HueSlider', () => ({ HueSlider: () => null }));
vi.mock('../../../color/AlphaSlider', () => ({ AlphaSlider: () => null }));
vi.mock('../../../color/HexColorField', () => ({ HexColorField: () => null }));
vi.mock('../../../color/NumericColorFields', () => ({ NumericColorFields: () => null }));
vi.mock('../../../color/Eyedropper', () => ({ Eyedropper: () => null }));
vi.mock('../../../color/RecentColors', () => ({ RecentColors: () => null }));
vi.mock('../../../color/ProjectPalette', () => ({ ProjectPalette: () => null }));
import { LookSheetHost } from '../LookSheetHost';
import { CreatorColorPicker } from '../../../color/CreatorColorPicker';
import { baseLayer } from '../../../core/projectStore/composition/baseLayer';

const color = { space: 'srgb' as const, r: 1, g: 0, b: 0, a: 1 };
// The same fixture every other composer test builds its layers from, so the
// layer the host receives carries the geometry a real layer carries.
type TextLayer = Extract<
  NonNullable<React.ComponentProps<typeof LookSheetHost>['selectedLayer']>,
  { type: 'text' }
>;
const textLayer: TextLayer = {
  ...baseLayer('text-1', 1),
  type: 'text',
  payload: {
    text: 'Colour test',
    textStyle: 'clean',
    textColor: '#FF0000',
    alignment: 'center',
    opacity: 1,
  },
};

function hostProps(showTextColorPicker: boolean, setShowTextColorPicker: (show: boolean) => void) {
  return {
    state: { mode: { type: 'idle' }, showSafeZone: false, showOverflow: false },
    setShowPreview: vi.fn(),
    setShowPublish: vi.fn(),
    setShowLayers: vi.fn(),
    setShowSettings: vi.fn(),
    setShowHelp: vi.fn(),
    setShowTemplates: vi.fn(),
    setShowBackground: vi.fn(),
    setShowAIEffects: vi.fn(),
    setShowA11yMove: vi.fn(),
    setShowA11yZOrder: vi.fn(),
    setShowA11yTransform: vi.fn(),
    editingLookId: null,
    instantCutVisible: false,
    setInstantCutVisible: vi.fn(),
    mediaAssetUris: [],
    handleLayoutSelect: vi.fn(),
    document: { canvas: { background: null }, pages: [] } as never,
    mediaLayers: [],
    updateCanvas: vi.fn(),
    applyTemplateDocument: vi.fn(),
    activeAIEffectId: null,
    effectsSourceUri: null as never,
    handleAIEffectApply: vi.fn(),
    handleAIEffectRemove: vi.fn(),
    selectedLayerId: textLayer.id,
    selectedLayer: textLayer,
    updateLayer: vi.fn(),
    updateLayerLive: vi.fn(),
    page: {} as never,
    reorderLayer: vi.fn(),
    cropTarget: null,
    setCropTarget: vi.fn(),
    cutoutTarget: null,
    setCutoutTarget: vi.fn(),
    cutoutPreviewTarget: null,
    setCutoutPreviewTarget: vi.fn(),
    showTextColorPicker,
    setShowTextColorPicker,
    colorRecents: [],
    commitRecentColor: vi.fn(),
    haptic: { light: vi.fn() } as never,
    pickerMode: null,
    editingLayer: null,
    setPickerMode: vi.fn(),
    setEditingLayer: vi.fn(),
    swapLookAsset: vi.fn(),
    addLayer: vi.fn(),
    addLookMedia: vi.fn(),
    confirmSheet: { visible: false, title: '', message: '', onConfirm: vi.fn() },
    setConfirmSheet: vi.fn(),
  } as React.ComponentProps<typeof LookSheetHost>;
}

function findByTypeName(tree: TestRenderer.ReactTestRenderer, name: string) {
  return tree.root.findAll((node) => String(node.type) === name);
}

describe('Look colour surface ownership', () => {
  it('drives the hosted surface from the host prop and exposes a labelled modal close affordance', () => {
    let setVisible!: React.Dispatch<React.SetStateAction<boolean>>;

    function Harness() {
      const [visible, setVisibleState] = React.useState(true);
      setVisible = setVisibleState;
      return <LookSheetHost {...hostProps(visible, setVisibleState)} />;
    }

    let tree!: TestRenderer.ReactTestRenderer;
    act(() => { tree = TestRenderer.create(<Harness />); });

    let surface = findByTypeName(tree, 'SheetSurface')[0];
    expect(surface.props.visible).toBe(true);
    expect(surface.props.accessibilityViewIsModal).toBe(true);
    expect(findByTypeName(tree, 'CreatorColorPicker')[0].props.expanded).toBe(true);

    const close = tree.root.findAll((node) => node.props.accessibilityLabel === 'Done')[0];
    act(() => { close.props.onPress(); });
    surface = findByTypeName(tree, 'SheetSurface')[0];
    expect(surface.props.visible).toBe(false);

    act(() => { setVisible(true); });
    expect(findByTypeName(tree, 'SheetSurface')[0].props.visible).toBe(true);
  });

  it('keeps expanded mode controlled instead of rendering an independent collapse state', () => {
    const props = {
      color,
      onChange: vi.fn(),
      onCommit: vi.fn(),
      mode: 'expanded' as const,
      expanded: true,
    };

    let tree!: TestRenderer.ReactTestRenderer;
    act(() => { tree = TestRenderer.create(<CreatorColorPicker {...props} />); });
    expect(tree.root.findAll((node) => node.props.accessibilityLabel === 'Collapse color picker')).toHaveLength(0);

    act(() => { tree.update(<CreatorColorPicker {...props} expanded={false} />); });
    expect(tree.root.findAll((node) => node.props.accessibilityLabel === 'Expand color picker')).not.toHaveLength(0);
  });

  it('keeps compact callers uncontrolled so their inline expand button still works', () => {
    let tree!: TestRenderer.ReactTestRenderer;
    act(() => {
      tree = TestRenderer.create(
        <CreatorColorPicker
          color={color}
          onChange={vi.fn()}
          onCommit={vi.fn()}
          mode="compact"
        />,
      );
    });

    const expand = tree.root.findAll((node) => node.props.accessibilityLabel === 'Expand color picker')[0];
    act(() => { expand.props.onPress(); });
    expect(tree.root.findAll((node) => node.props.accessibilityLabel === 'Collapse color picker')).not.toHaveLength(0);
  });
});
