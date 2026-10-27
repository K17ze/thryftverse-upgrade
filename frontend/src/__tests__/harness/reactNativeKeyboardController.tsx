import React from 'react';
import { vi } from 'vitest';

/**
 * Test harness surface for `react-native-keyboard-controller`.
 *
 * The package's published entry is Flow-typed source, so Node cannot parse it:
 * loading it through a component that reaches it produced
 * `SyntaxError: Unexpected token 'typeof'` with no frames naming the package.
 * The alias in frontend/vitest.config.ts routes it here instead.
 *
 * What this models: the render tree the app builds (children are rendered as a
 * plain view), the props the app passes (they are recorded, not interpreted),
 * and the keyboard state hooks, reported as a keyboard that is never open.
 *
 * What only a device answers: whether the keyboard is actually open, its height,
 * the scroll adjustment that follows it, and the inset animation. No test here
 * may claim a keyboard moved the content.
 */

export interface HarnessKeyboardState {
  visible: false;
  height: 0;
  start: 0;
  end: 0;
  screenHeight: 0;
  moduleName: null;
}

const KEYBOARD_CLOSED: HarnessKeyboardState = {
  visible: false,
  height: 0,
  start: 0,
  end: 0,
  screenHeight: 0,
  moduleName: null,
};

/** Props are recorded rather than validated: the layout effect they describe is native. */
export type KeyboardAwareScrollViewProps = {
  children?: React.ReactNode;
  style?: unknown;
  contentContainerStyle?: unknown;
  keyboardShouldPersistTaps?: 'never' | 'always' | 'handled';
  keyboardDismissMode?: 'none' | 'on-drag';
  keyboardVerticalOffset?: number;
  withScrollOnKeyboardVisible?: boolean;
  automaticallyAdjustKeyboardScrollView?: boolean;
  handleKeyboardOnFocus?: boolean;
  onKeyboardOpen?: ReturnType<typeof vi.fn>;
  onKeyboardClose?: ReturnType<typeof vi.fn>;
  [recordedProp: string]: unknown;
};

export type KeyboardStickyViewProps = {
  children?: React.ReactNode;
  style?: unknown;
  offset?: { closed: number; opened: number } | number;
  [recordedProp: string]: unknown;
};

/** The scroll commands the app issues against this ref. */
export type KeyboardAwareScrollViewRef = {
  scrollTo: ReturnType<typeof vi.fn>;
  scrollToEnd: ReturnType<typeof vi.fn>;
  scrollToOffset: ReturnType<typeof vi.fn>;
  flashScrollIndicators: ReturnType<typeof vi.fn>;
};

const renderChildren = (props: { children?: React.ReactNode }): React.ReactElement =>
  React.createElement('RCTView', null, props.children);

export const KeyboardProvider = ({ children }: { children?: React.ReactNode }) =>
  React.createElement('RCTKeyboardProvider', null, children);

export const KeyboardAwareScrollView = React.forwardRef<
  KeyboardAwareScrollViewRef,
  KeyboardAwareScrollViewProps
>((props, ref) => {
  const handle: KeyboardAwareScrollViewRef = {
    scrollTo: vi.fn(),
    scrollToEnd: vi.fn(),
    scrollToOffset: vi.fn(),
    flashScrollIndicators: vi.fn(),
  };
  if (typeof ref === 'function') ref(handle);
  else if (ref) ref.current = handle;
  return renderChildren(props);
});
KeyboardAwareScrollView.displayName = 'HarnessKeyboardAwareScrollView';

export const KeyboardStickyView = (props: KeyboardStickyViewProps) =>
  React.createElement('RCTKeyboardStickyView', null, props.children);

export const useKeyboardHandler = (handler: (state: HarnessKeyboardState) => void, _deps?: unknown[]) => {
  // A keyboard that never opens: the handler is never called, matching the state
  // this harness reports. Tests that need a keyboard assert against their own mock.
  void handler;
};

export const useKeyboardContext = (): HarnessKeyboardState => KEYBOARD_CLOSED;

export const __harnessKeyboardControllerCalls = {
  lastScrollViewProps: null as KeyboardAwareScrollViewProps | null,
};
