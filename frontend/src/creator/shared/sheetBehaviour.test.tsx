import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { BackHandler, StyleSheet } from 'react-native';

/**
 * The surface this harness resolves `react-native` to carries two members the
 * published React Native type does not: `listenerCount` and `pressHardwareBack`.
 * They are reached through this narrow type because they belong to the harness,
 * not to the platform.
 */
const backPressHarness = BackHandler as typeof BackHandler & {
  listenerCount: () => number;
  pressHardwareBack: () => boolean;
};

const sheetHarness = vi.hoisted(() => ({
  window: { width: 390, height: 812 },
  runOnJS: vi.fn((fn: (...args: any[]) => unknown) => fn),
}));

// The React Native surface is used unchanged for BackHandler: which sheet owns
// the hardware back press, and whether it lets go, is behaviour worth testing
// against the real subscription contract rather than a stub written here.
vi.mock('react-native', async () => {
  const actual = await import('../../__tests__/reactNativeTestSurface');
  const useWindowDimensions = () => ({
    ...sheetHarness.window,
    scale: 3,
    fontScale: 1,
  });
  const defaultSurface = {
    ...actual.default,
    useWindowDimensions,
  };
  return {
    ...actual,
    default: defaultSurface,
    useWindowDimensions,
  };
});

vi.mock('react-native-reanimated', async () => {
  const ReactRuntime = await import('react');
  const React = ReactRuntime.default;
  const createMock = (name: string) =>
    React.forwardRef((props: Record<string, unknown>, ref: unknown) =>
      React.createElement(name, { ref, ...props }),
    );

  return {
    default: {
      View: createMock('ReanimatedView'),
      createAnimatedComponent: (Component: unknown) => Component,
    },
    // SheetContainer's rows are AnimatedPressable controls, which cancel their press
    // animations in their unmount cleanup.
    cancelAnimation: (_value: unknown) => {},
    useSharedValue: (initial: unknown) => React.useRef({ value: initial }).current,
    useAnimatedStyle: () => ({}),
    withTiming: (value: unknown, _config?: unknown, completion?: (finished: boolean) => void) => {
      completion?.(true);
      return value;
    },
    withSpring: (value: unknown) => value,
    runOnJS: sheetHarness.runOnJS,
    Easing: {
      ease: (value: number) => value,
      in: (fn: unknown) => fn,
      out: (fn: unknown) => fn,
      inOut: (fn: unknown) => fn,
      cubic: (value: number) => value,
      quad: (value: number) => value,
      bezier: () => (value: number) => value,
    },
  };
});

vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock('../../hooks/useReducedMotion', () => ({ useReducedMotion: () => false }));
vi.mock('../../theme/ThemeContext', () => ({
  useAppTheme: () => ({
    colors: {
      overlay: '#000000',
      surfaceElevated: '#FFFFFF',
      border: '#DDDDDD',
      textMuted: '#777777',
      textPrimary: '#111111',
      brand: '#2255CC',
    },
  }),
}));
import '../../i18n/i18n'; // module-level initI18n() resolves real English under the RN test surface
import { SheetContainer } from './CreatorAnimations';
import { SheetChrome } from './sheetChrome';

type RenderedTree = TestRenderer.ReactTestRenderer;

function styleOf(node: TestRenderer.ReactTestInstance) {
  return (StyleSheet.flatten(node.props.style) ?? {}) as Record<string, unknown>;
}

function nodesOfType(tree: RenderedTree, typeName: string) {  return tree.root.findAll((node) => String(node.type) === typeName);
}

function sheetSurface(tree: RenderedTree) {
  // The sheet surface is the reanimated view that owns the closed-state a11y
  // hiding; the backdrop carries accessibilityElementsHidden too, so the pair of
  // props is what identifies the surface.
  return nodesOfType(tree, 'ReanimatedView').find(
    (node) => 'importantForAccessibility' in node.props && 'accessibilityElementsHidden' in node.props,
  )!;
}

function sheetLayer(tree: RenderedTree) {
  // Modal isolation lives on the overlay layer, whose siblings are the screen
  // content the sheet is covering.
  return tree.root.findAll(
    (node) => String(node.type) === 'View' && 'accessibilityViewIsModal' in node.props,
  )[0];
}

function backdropNode(tree: RenderedTree) {
  return nodesOfType(tree, 'ReanimatedView').find(
    (node) => 'accessibilityElementsHidden' in node.props,
  )!;
}

function closeButton(tree: RenderedTree) {
  return tree.root.findAll(
    (node) => String(node.type) === 'Pressable' && node.props.accessibilityLabel === 'Close sheet',
  )[0];
}

function renderSheet({
  width = 390,
  title,
  visible = true,
  onClose = vi.fn(),
}: {
  width?: number;
  title?: string;
  visible?: boolean;
  onClose?: () => void;
} = {}) {
  sheetHarness.window.width = width;
  let tree!: RenderedTree;
  act(() => {
    tree = TestRenderer.create(
      <SheetContainer visible={visible} onClose={onClose} title={title}>
        <React.Fragment>Body</React.Fragment>
      </SheetContainer>,
    );
  });
  return { tree, onClose };
}

describe('SheetContainer rendered behavior', () => {
  it('follows visible for modal isolation and hides the backdrop from accessibility when closed', () => {
    let setVisible!: React.Dispatch<React.SetStateAction<boolean>>;

    function Harness() {
      const [visible, setVisibleState] = React.useState(true);
      setVisible = setVisibleState;
      return <SheetContainer visible={visible} onClose={vi.fn()}>Body</SheetContainer>;
    }

    let tree!: RenderedTree;
    act(() => { tree = TestRenderer.create(<Harness />); });
    expect(sheetLayer(tree).props.accessibilityViewIsModal).toBe(true);
    expect(backdropNode(tree).props.accessibilityElementsHidden).toBe(false);

    act(() => { setVisible(false); });
    // Isolation is released with the sheet, and the sheet's own subtree leaves
    // the accessibility tree so its off-screen controls stop being announced.
    expect(sheetLayer(tree).props.accessibilityViewIsModal).toBe(false);
    expect(sheetSurface(tree).props.accessibilityElementsHidden).toBe(true);
    expect(sheetSurface(tree).props.importantForAccessibility).toBe('no-hide-descendants');
    expect(backdropNode(tree).props.accessibilityElementsHidden).toBe(true);
    tree.unmount();
  });

  it('does not expose the grabber as an action', () => {
    const { tree } = renderSheet();
    const grabber = nodesOfType(tree, 'View').find((node) => {
      const style = styleOf(node);
      return style.width === SheetChrome.grabber.width && style.height === SheetChrome.grabber.height;
    })!;
    const grabBand = nodesOfType(tree, 'View').find(
      (node) => node.props.accessible === false && node.props.importantForAccessibility === 'no-hide-descendants',
    )!;

    expect(grabber.props.accessibilityRole).toBeUndefined();
    expect(grabber.props.accessibilityLabel).toBeUndefined();
    expect(grabBand.props.accessibilityRole).toBeUndefined();
    expect(grabBand.props.accessibilityLabel).toBeUndefined();
    tree.unmount();
  });

  it('renders the title header and Done control from the shared geometry authority', () => {
    const { tree } = renderSheet({ title: 'Edit look' });
    const header = nodesOfType(tree, 'View').find(
      (node) => styleOf(node).minHeight === SheetChrome.header.minHeight,
    )!;
    // The Done control is an AnimatedPressable — the pressable itself carries
    // the done-button geometry now that the scale-only PressScale wrapper is gone.
    const doneControl = tree.root.findAll(
      (node) => String(node.type) === 'Pressable' && node.props.accessibilityLabel === 'Done',
    )[0]!;
    const headerStyle = styleOf(header);

    expect(headerStyle.minHeight).toBe(SheetChrome.header.minHeight);
    expect(styleOf(doneControl).minWidth).toBe(SheetChrome.done.minWidth);
    expect(styleOf(doneControl).minHeight).toBe(SheetChrome.done.minHeight);
    expect((headerStyle.paddingVertical as number) * 2 + SheetChrome.done.minHeight)
      .toBeLessThanOrEqual(SheetChrome.header.minHeight);
    expect(tree.root.findAll(
      (node) => String(node.type) === 'Pressable' && node.props.accessibilityLabel === 'Done',
    )).toHaveLength(1);
    tree.unmount();
  });

  it('does not add a header or Done control when the caller omits a title', () => {
    const { tree } = renderSheet();

    expect(nodesOfType(tree, 'View').filter(
      (node) => styleOf(node).minHeight === SheetChrome.header.minHeight,
    )).toHaveLength(0);
    expect(tree.root.findAll(
      (node) => String(node.type) === 'Pressable' && node.props.accessibilityLabel === 'Done',
    )).toHaveLength(0);
    tree.unmount();
  });

  it.each([
    { width: 800, expected: { width: 640, left: 80, right: 80 } },
    { width: 390, expected: { width: 390, left: 0, right: 0 } },
  ])('renders the component frame for a $width point window', ({ width, expected }) => {
    const { tree } = renderSheet({ width });
    const style = styleOf(sheetSurface(tree));

    expect({ width: style.width, left: style.left, right: style.right }).toEqual(expected);
    tree.unmount();
  });

  it('dismisses through the backdrop once and ignores a second attempt while closing', () => {
    const onClose = vi.fn();
    const { tree } = renderSheet({ onClose });
    const firstBackdrop = closeButton(tree);

    act(() => { firstBackdrop.props.onPress(); });
    expect(sheetHarness.runOnJS).toHaveBeenCalledWith(onClose);
    expect(onClose).toHaveBeenCalledTimes(1);

    act(() => { closeButton(tree).props.onPress(); });
    expect(onClose).toHaveBeenCalledTimes(1);
    tree.unmount();
  });

  it('renders the grabber at 32 by 4 points with a 48 point band and 20 points below it', () => {
    const { tree } = renderSheet();
    const grabber = nodesOfType(tree, 'View').find((node) => {
      const style = styleOf(node);
      return style.width === SheetChrome.grabber.width && style.height === SheetChrome.grabber.height;
    })!;
    const grabBand = nodesOfType(tree, 'View').find(
      (node) => node.props.accessible === false && node.props.importantForAccessibility === 'no-hide-descendants',
    )!;

    expect(styleOf(grabber)).toMatchObject({ width: 32, height: 4 });
    expect(styleOf(grabBand)).toMatchObject({
      height: SheetChrome.handle.touchHeight,
      marginBottom: SheetChrome.handle.bottomPadding,
    });
    tree.unmount();
  });

  it('owns the hardware back press while it is open and releases it when it closes', () => {
    const onClose = vi.fn();
    const { tree } = renderSheet({ onClose });

    // The sheet registers last, which is the position React Native asks first:
    // while it is open a back press is answered here and never reaches the
    // navigator behind it.
    expect(backPressHarness.listenerCount()).toBe(1);
    let consumed!: boolean;
    act(() => { consumed = backPressHarness.pressHardwareBack(); });
    expect(consumed).toBe(true);
    expect(onClose).toHaveBeenCalledTimes(1);

    act(() => { tree.unmount(); });
    expect(backPressHarness.listenerCount()).toBe(0);
    let afterClose!: boolean;
    act(() => { afterClose = backPressHarness.pressHardwareBack(); });
    expect(afterClose).toBe(false);
  });

  it('does not hold the back press while it is closed', () => {
    const { tree } = renderSheet({ visible: false });
    expect(backPressHarness.listenerCount()).toBe(0);
    let consumed!: boolean;
    act(() => { consumed = backPressHarness.pressHardwareBack(); });
    expect(consumed).toBe(false);
    tree.unmount();
  });
});
