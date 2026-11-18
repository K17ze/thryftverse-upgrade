import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { TextEditorSheet } from './TextEditorSheet';
import { SheetScrollView as KeyboardAwareScrollView } from '../../shared/SheetScrollView';
import { KeyboardStickyView } from '../../../platform/keyboard/KeyboardProvider';

const editor = vi.hoisted(() => ({ canConfirm: true, confirm: vi.fn() }));

vi.mock('react-native', () => ({ View: 'View', Text: 'Text', TextInput: 'TextInput' }));
vi.mock('../../../components/common/AppIcon', () => ({ AppIcon: 'AppIcon' }));
vi.mock('../../../theme/ThemeContext', () => ({ useAppTheme: () => ({ colors: {
  textPrimary: '#111', textMuted: '#888', textSecondary: '#555', border: '#ddd', borderSubtle: '#eee',
  surfaceElevated: '#fff', surfaceAlt: '#f5f5f5', brand: '#00f', textInverse: '#fff',
} }) }));
vi.mock('../../../i18n/useAppTranslation', () => ({ useAppTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('../../../theme/designTokens', () => ({ HitSlop: { around: () => ({}) } }));
vi.mock('../../shared/CreatorAnimations', () => ({
  SheetContainer: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock('../../shared/SheetScrollView', () => ({ SheetScrollView: 'KeyboardAwareScrollView' }));
vi.mock('./FontChooserRail', () => ({ FontChooserRail: 'FontChooserRail' }));
vi.mock('./FontRegistry', () => ({ fontChoices: () => [] }));
vi.mock('../../color', () => ({ CreatorColorPicker: 'CreatorColorPicker' }));
vi.mock('./useTextEditorState', () => ({
  useTextEditorState: ({ initialText }: { initialText: string }) => ({
    inputRef: { current: null }, recents: [], addRecent: vi.fn(), text: initialText, setText: vi.fn(),
    fontId: 'clean', setFontId: vi.fn(), fillColor: '#fff', setFillColor: vi.fn(),
    strokeEnabled: false, setStrokeEnabled: vi.fn(), strokeWidth: 1, setStrokeWidth: vi.fn(), strokeColor: '#000', setStrokeColor: vi.fn(),
    shadowEnabled: false, setShadowEnabled: vi.fn(), shadowBlur: 0, setShadowBlur: vi.fn(), shadowOffsetX: 0, setShadowOffsetX: vi.fn(),
    shadowOffsetY: 0, setShadowOffsetY: vi.fn(), shadowColor: '#000', setShadowColor: vi.fn(), bgEnabled: false, setBgEnabled: vi.fn(),
    bgRadius: 0, setBgRadius: vi.fn(), bgPaddingX: 0, setBgPaddingX: vi.fn(), bgPaddingY: 0, setBgPaddingY: vi.fn(), bgColor: '#000',
    setBgColor: vi.fn(), bgStyle: 'block', setBgStyle: vi.fn(), animation: 'none', setAnimation: vi.fn(), treatment: 'plain',
    setTreatment: vi.fn(), expandedColor: null, alignment: 'left', setAlignment: vi.fn(), bold: false, setBold: vi.fn(),
    italic: false, setItalic: vi.fn(), underline: false, setUnderline: vi.fn(), boldAvailable: true, italicAvailable: true,
    setLetterSpacing: vi.fn(), setLineHeight: vi.fn(), letterSpacingValue: 0, lineHeightValue: 1, alignmentLayouts: [],
    alignmentUnderlineLeft: 0, alignmentUnderlineWidth: 0, animLayouts: [], animUnderlineLeft: 0, animUnderlineWidth: 0,
    animateUnderline: false, handleFillCommit: vi.fn(), handleStrokeCommit: vi.fn(), handleShadowCommit: vi.fn(), handleBgCommit: vi.fn(),
    toggleColorSection: vi.fn(), handleConfirm: editor.confirm, canConfirm: editor.canConfirm, previewTextBase: [],
    previewColorRanges: [], previewShadow: null, strokeOffsets: [], previewText: initialText,
  }),
}));
vi.mock('./textEditorStyles', () => ({ useEditorStyles: () => new Proxy({}, { get: (_target, key) => String(key) }) }));
vi.mock('../../../hooks/useHaptic', () => ({ useHaptic: () => ({ selection: vi.fn() }) }));
vi.mock('./textEditorPreview', () => ({ TextEditorPreview: 'TextEditorPreview' }));
vi.mock('./TextTreatmentRail', () => ({ TextTreatmentRail: 'TextTreatmentRail' }));
vi.mock('./textEditorTabs', () => ({ AlignmentTabBar: 'AlignmentTabBar', AnimationTabBar: 'AnimationTabBar' }));
vi.mock('./textEditorControls', () => ({ MiniSlider: 'MiniSlider', EmphasisRow: 'EmphasisRow', EffectSectionHeader: 'EffectSectionHeader', EffectColorRow: 'EffectColorRow' }));
vi.mock('../../../components/AnimatedPressable', () => ({ AnimatedPressable: 'AnimatedPressable' }));
vi.mock('../../../platform/keyboard/KeyboardProvider', () => ({ KeyboardStickyView: 'KeyboardStickyView' }));

describe('TextEditorSheet commit footer', () => {
  it('shows the text limit beside the content field', () => {
    let tree!: TestRenderer.ReactTestRenderer;
    act(() => { tree = TestRenderer.create(<TextEditorSheet visible onClose={vi.fn()} initialText="Caption" onConfirm={vi.fn()} />); });

    // 'TextInput' is a string host type under the react-native mock, so
    // findByType's ElementType signature rejects it — match on node.type.
    const input = tree.root.findAll((node) => (node.type as unknown) === 'TextInput')[0];
    expect(input.props.maxLength).toBe(200);
    // useAppTranslation is mocked to echo keys, so the count label arrives
    // as its catalogue key with interpolation already applied upstream.
    const count = tree.root.findByProps({ accessibilityLabel: 'text.charCountA11y' });
    expect(count.props.children.join('')).toBe('7/200');
    act(() => tree.unmount());
  });

  it('keeps Done outside the scrolling controls and disables it for blank text', () => {
    editor.canConfirm = false;
    editor.confirm.mockClear();
    let tree!: TestRenderer.ReactTestRenderer;
    act(() => { tree = TestRenderer.create(<TextEditorSheet visible onClose={vi.fn()} initialText="   " onConfirm={vi.fn()} />); });

    const scroll = tree.root.findByType(KeyboardAwareScrollView);
    const footer = tree.root.findByType(KeyboardStickyView);
    const done = footer.findByProps({ accessibilityLabel: 'common:buttons.done' });
    expect(footer.parent).toBe(scroll.parent);
    expect(scroll.findAllByProps({ accessibilityLabel: 'common:buttons.done' })).toHaveLength(0);
    expect(done.props.disabled).toBe(true);
    expect(done.props.accessibilityState.disabled).toBe(true);
    expect(editor.confirm).not.toHaveBeenCalled();
    act(() => tree.unmount());
  });

  it('invokes confirm once when Done is pressed for valid text', () => {
    editor.canConfirm = true;
    editor.confirm.mockClear();
    let tree!: TestRenderer.ReactTestRenderer;
    act(() => { tree = TestRenderer.create(<TextEditorSheet visible onClose={vi.fn()} initialText="Caption" onConfirm={vi.fn()} />); });

    const done = tree.root.findByProps({ accessibilityLabel: 'common:buttons.done' });
    act(() => done.props.onPress());
    expect(editor.confirm).toHaveBeenCalledOnce();
    act(() => tree.unmount());
  });
});
