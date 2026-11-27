import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { GestureDetector } from 'react-native-gesture-handler';
import { describe, expect, it, vi } from 'vitest';
import { LIGHT_COLORS } from '../../../constants/colors';
import { createEmptyDocument, createMediaLayer, validateDocument, type CreatorPage } from '../../core/projectStore/composition';
import { useHistoryStack } from '../../core/projectStore/useHistoryStack';
import { useLayerOps } from '../../core/session/useLayerOps';
import { getToneChannels } from './colorRecipeNodes';
import { ToneCurveEditor } from './ToneCurveEditor';
import { useToneCurvePreview } from './useToneCurvePreview';
import { evalCurve } from '../../../../modules/thryft-media-export/src/colorPipeline';

vi.mock('../../../theme/ThemeContext', () => ({ useAppTheme: () => ({ colors: LIGHT_COLORS, isDark: false }) }));
vi.mock('../../../hooks/useHaptic', () => ({ useHaptic: () => ({ selection: vi.fn() }) }));
vi.mock('../../../i18n/useAppTranslation', () => ({ useAppTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('../../../components/AnimatedPressable', () => ({ AnimatedPressable: (props: object) => React.createElement('curve-button', props) }));
vi.mock('../../shared/creatorAnalytics', () => ({ CreatorAnalytics: { layerTransform: vi.fn() } }));
vi.mock('@shopify/react-native-skia', () => ({
  Canvas: ({ children }: { children: React.ReactNode }) => children,
  Circle: () => null,
  Path: () => null,
  Skia: { Path: { Make: () => {
    const path = { moveTo: () => path, lineTo: () => path };
    return path;
  } } },
}));

const WIDTH = 300;
const start = (x: number, y: number) => ({ x, y, translationX: 0, translationY: 0 });
const gradeOf = (page: CreatorPage, index = 0) => {
  const layer = page.layers[index];
  return layer.type === 'media' ? getToneChannels(layer.payload.effects ?? []) : null;
};

function mount(type: 'look' | 'poster' = 'look') {
  const initial = createEmptyDocument(type);
  initial.pages[0].layers = [
    createMediaLayer({ uri: 'file:///one.jpg', kind: 'image' }),
    createMediaLayer({ uri: 'file:///two.jpg', kind: 'image' }),
  ];
  let current!: {
    document: typeof initial;
    curve: ReturnType<typeof useToneCurvePreview>;
    history: ReturnType<typeof useHistoryStack>;
    select: React.Dispatch<React.SetStateAction<number>>;
    showTool: React.Dispatch<React.SetStateAction<boolean>>;
    undo: () => void;
  };
  function Harness() {
    const [document, setDocumentState] = React.useState(initial);
    const [, setIsDirty] = React.useState(false);
    const [, setSelectedLayerId] = React.useState<string | null>(null);
    const [selected, select] = React.useState(0);
    const [isOpen, showTool] = React.useState(true);
    const history = useHistoryStack(initial);
    const layers = useLayerOps({ document, activePageIndex: 0, setDocumentState, pushHistory: history.push, setIsDirty, setSelectedLayerId });
    const page = document.pages[0];
    const curve = useToneCurvePreview(page, page.layers[selected], layers.updateLayer);
    current = { document, curve, history, select, showTool, undo: () => {
      const restored = history.undo();
      if (restored) setDocumentState(restored.document);
    } };
    return isOpen ? <ToneCurveEditor key={curve.editor.targetKey} {...curve.editor} /> : null;
  }
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => { tree = TestRenderer.create(<Harness />); });
  const graph = () => tree.root.findByProps({ accessibilityLabel: 'effects.curves.a11y' });
  const layout = () => act(() => graph().props.onLayout({ nativeEvent: { layout: { width: WIDTH } } }));
  layout();
  const gestures = () => tree.root.findByType(GestureDetector).props.gesture.gestures.map((gesture: { handler: () => unknown }) => gesture.handler());
  const button = (label: string) => tree.root.findAllByType('curve-button' as never).find(node =>
    node.findAllByProps({ children: label }).length > 0)!;
  return { read: () => current, tree, graph, layout, gestures, button, unmount: () => act(() => tree.unmount()) };
}

describe('Tone curves on the live canvas', () => {
  it.each(['look', 'poster'] as const)('commits anchored taps and the exact last drag position in %s', (type) => {
    const editor = mount(type);
    const [pan, tap] = editor.gestures();
    act(() => tap.onEnd({ x: 150, y: 53 }, true));
    expect(gradeOf(editor.read().document.pages[0])).toEqual({ master: [[0, 0], [1, 1], [0.5, 0.75]] });
    const first = editor.read().document;
    const points = gradeOf(first.pages[0])?.master;
    expect([0, 0.5, 1].map(input => evalCurve(points, input))).toEqual([0, 0.75, 1]);
    act(() => tap.onEnd({ x: 150, y: 53 }, true));
    expect(editor.read().document).toBe(first);
    act(() => {
      pan.onStart(start(150, 53));
      pan.onUpdate({ x: 170, y: 80 });
      pan.onEnd({ x: 219, y: 94 }, true);
    });
    const final = { master: [[0, 0], [1, 1], [0.75, 0.5]] };
    expect(gradeOf(editor.read().document.pages[0])).toEqual(final);
    expect(gradeOf(validateDocument(JSON.parse(JSON.stringify(editor.read().document))).pages[0])).toEqual(final);
    act(() => editor.read().undo());
    expect(editor.read().document).toBe(first);
    act(() => editor.read().undo());
    expect(gradeOf(editor.read().document.pages[0])).toBeNull();
    editor.unmount();
  });

  it('keeps compare and interrupted drags out of saves and history', () => {
    const editor = mount();
    const [pan, tap] = editor.gestures();
    act(() => tap.onEnd({ x: 150, y: 53 }, true));
    const committed = editor.read().document;
    act(() => editor.button('effects.curves.compare').props.onPress());
    expect(gradeOf(editor.read().curve.previewPage!)).toBeNull();
    expect(editor.read().document).toBe(committed);
    act(() => {
      pan.onStart(start(150, 53));
      pan.onUpdate({ x: 180, y: 94 });
    });
    expect(gradeOf(editor.read().curve.previewPage!)).not.toEqual(gradeOf(committed.pages[0]));
    expect(editor.read().document).toBe(committed);
    act(() => pan.onFinalize({}, false));
    expect(editor.read().curve.previewPage).toBe(committed.pages[0]);
    act(() => editor.button('effects.curves.compare').props.onPress());
    act(() => editor.read().showTool(false));
    act(() => tap.onEnd({ x: 210, y: 76 }, true));
    expect(editor.read().document).toBe(committed);
    expect(editor.read().curve.previewPage).toBe(committed.pages[0]);
    act(() => editor.read().undo());
    expect(gradeOf(editor.read().document.pages[0])).toBeNull();
    editor.unmount();
  });

  it('ignores delayed releases after changing to another layer', () => {
    const editor = mount();
    const [oldPan] = editor.gestures();
    act(() => {
      oldPan.onStart(start(150, 53));
      oldPan.onUpdate({ x: 200, y: 70 });
    });
    act(() => editor.read().select(1));
    act(() => oldPan.onEnd({ x: 200, y: 70 }, true));
    expect(editor.read().history.canUndo).toBe(false);
    expect(gradeOf(editor.read().document.pages[0], 0)).toBeNull();
    expect(gradeOf(editor.read().document.pages[0], 1)).toBeNull();
    editor.unmount();
  });

  it('exposes both axes of a curve point as screen-reader actions', () => {
    const editor = mount();
    const action = (name: string) => act(() => editor.graph().props.onAccessibilityAction({ nativeEvent: { actionName: name } }));
    action('addPoint');
    action('increment');
    action('moveRight');
    expect(gradeOf(editor.read().document.pages[0])).toEqual({ master: [[0, 0], [1, 1], [0.55, 0.55]] });
    action('previousPoint');
    action('increment');
    expect(gradeOf(editor.read().document.pages[0])?.master?.[0]).toEqual([0, 0.05]);
    editor.unmount();
  });
});
