import React from 'react';
import { vi } from 'vitest';

/**
 * The React Native surface this test harness resolves `react-native` to.
 *
 * It is a real module rather than an anonymous factory inside `vi.mock` for
 * one reason: identity. Vitest applies `resolve.alias` only to modules its own
 * runner loads, so a React Native library that is kept external is loaded by
 * Node's CommonJS loader, and its `require('react-native')` reaches React
 * Native's real Flow source instead of anything this file says. A dependency
 * that is inlined is resolved through the alias, and the alias and the mock
 * must therefore point at the same module instance, not at two objects that
 * merely look alike: a gesture library that built react-native-web elements
 * while the app rendered harness elements would test an interface no device has.
 *
 * `default` is exported alongside the named bindings because compiled CommonJS
 * interop reads `.default` for a bare `require('react-native')`.
 *
 * The dimensions and density match the device the app is built for in tests:
 * 375 x 812 logical points at scale 3, font scale 1. Tests that need another
 * size say so in the test.
 */

const createMock = (name: string) =>
  React.forwardRef((props: Record<string, unknown>, ref: unknown) =>
    React.createElement(name, { ref, ...props }),
  );

const View = createMock('View');
const Text = createMock('Text');
const TextInput = createMock('TextInput');
const ScrollView = createMock('ScrollView');
const FlatList = createMock('FlatList');
const Pressable = createMock('Pressable');
const TouchableOpacity = createMock('TouchableOpacity');
const KeyboardAvoidingView = createMock('KeyboardAvoidingView');
const SafeAreaView = createMock('SafeAreaView');
const StatusBar = createMock('StatusBar');
const ActivityIndicator = createMock('ActivityIndicator');
const RefreshControl = createMock('RefreshControl');
const Modal = createMock('Modal');

// Native styles may be nested arrays with disabled entries. Preserve their
// ordering so geometry assertions inspect the style the device would receive.
function flattenStyle<T extends object>(style: import('react-native').StyleProp<T>): T | undefined {
  if (!style || typeof style !== 'object') return undefined;
  if (!Array.isArray(style)) return style as T;
  const flattened: Partial<T> = {};
  for (const child of style) {
    const value = flattenStyle<T>(child as import('react-native').StyleProp<T>);
    if (value) Object.assign(flattened, value);
  }
  return flattened as T;
}

// One density number for the whole surface. The window, the pixel ratio and
// the hairline are the same fact about a device, and a surface that states it
// three times lets them disagree.
const DEVICE_PIXEL_RATIO = 3;

// RN's hairline is the thinnest line the device can draw: one device pixel,
// i.e. 1 / pixelRatio. It is NOT the app's `Stroke.hairline` token (0.5pt) —
// production code uses both, and a test surface that leaves this undefined
// silently drops every separator in the app, because `borderWidth:
// StyleSheet.hairlineWidth` becomes `borderWidth: undefined`.
const hairlineWidth = 1 / DEVICE_PIXEL_RATIO;

// `absoluteFill` is the platform's inset-every-edge style. Production code
// reaches for it hundreds of times (card overlays, media stages, camera
// veils, chat bubbles). As an undefined value it deletes the layer it is
// applied to, so tests of an overlay measured no overlay at all.
const absoluteFillObject = {
  position: 'absolute' as const,
  left: 0,
  right: 0,
  top: 0,
  bottom: 0,
};

const StyleSheet = {
  create: <T extends object>(styles: T): T => styles,
  flatten: flattenStyle,
  hairlineWidth,
  absoluteFill: absoluteFillObject,
  absoluteFillObject,
};

const Platform = {
  OS: 'ios' as const,
  select: <T>(selection: { ios?: T; android?: T; default?: T }): T | undefined =>
    selection.ios ?? selection.default,
};

const windowSize = () => ({ width: 375, height: 812, scale: 3, fontScale: 1 });

const Dimensions = { get: windowSize };
const useWindowDimensions = windowSize;

// PixelRatio is part of the same density contract as Dimensions. Without it a
// library that reads density fails to load at all, which presents as a missing
// export rather than as an incomplete test surface. `get` is the long-standing
// name for the same value and is the one third-party code calls.
const PixelRatio = {
  get: () => DEVICE_PIXEL_RATIO,
  getDevicePixelRatio: () => DEVICE_PIXEL_RATIO,
  getPixelRatioForLength: (length?: number) => (length === undefined ? DEVICE_PIXEL_RATIO : 1),
  getFontScale: () => 1,
};

// App state and the device event emitter are how a foreground/background
// transition is observed. The harness reports 'active' and delivers listeners
// without a native emitter behind them; a test that needs a background event
// dispatches it through the same listener list.
const appStateListeners = new Set<(state: string) => void>();
const AppState = {
  currentState: 'active' as const,
  addEventListener: (_eventType: string, listener: (state: string) => void) => {
    appStateListeners.add(listener);
    return { remove: () => appStateListeners.delete(listener) };
  },
  removeEventListener: (_eventType: string, listener: (state: string) => void) => {
    appStateListeners.delete(listener);
  },
  getInitialState: () => 'active',
  _listeners: appStateListeners,
};

const deviceEventListeners = new Map<string, Set<(payload: unknown) => void>>();
const DeviceEventEmitter = {
  addListener: (event: string, listener: (payload: unknown) => void) => {
    const listeners = deviceEventListeners.get(event) ?? new Set();
    listeners.add(listener);
    deviceEventListeners.set(event, listeners);
    return { remove: () => listeners.delete(listener) };
  },
  removeListener: (event: string, listener: (payload: unknown) => void) => {
    deviceEventListeners.get(event)?.delete(listener);
  },
  removeAllListeners: (event: string) => {
    deviceEventListeners.delete(event);
  },
  emit: (event: string, payload?: unknown) => {
    deviceEventListeners.get(event)?.forEach((listener) => listener(payload));
  },
  addSubscription: (subscription: { remove?: () => void }) => subscription,
  listenerCount: (event: string) => deviceEventListeners.get(event)?.size ?? 0,
};

const NativeEventEmitter = class {
  addListener(_event: string, listener: (payload: unknown) => void) {
    return DeviceEventEmitter.addListener(_event, listener);
  }
  removeAllListeners(_event: string) {
    DeviceEventEmitter.removeAllListeners(_event);
  }
};

const I18nManager = {
  isRTL: false,
  forceRTL: vi.fn(),
  allowRTL: vi.fn(),
  swapLeftAndRightInRTL: vi.fn(),
};

const Appearance = {
  getColorScheme: () => 'light' as const,
  addChangeListener: () => ({ remove: () => {} }),
};

// PanResponder.create returns the configuration back as panHandlers so a test
// can call the responder callbacks directly instead of driving a gesture.
const PanResponder = {
  create: (config: object) => ({ panHandlers: { ...config } }),
};

const AccessibilityInfo = {
  announceForAccessibility: vi.fn(() => Promise.resolve()),
  isReduceMotionEnabled: vi.fn(() => Promise.resolve(false)),
  isReduceTransparencyEnabled: vi.fn(() => Promise.resolve(false)),
  isScreenReaderEnabled: vi.fn(() => Promise.resolve(false)),
  isBoldTextEnabled: vi.fn(() => Promise.resolve(false)),
  isGrayscaleEnabled: vi.fn(() => Promise.resolve(false)),
  isInvertColorsEnabled: vi.fn(() => Promise.resolve(false)),
  addEventListener: vi.fn(() => ({ remove: () => {} })),
  removeEventListener: vi.fn(),
  setAccessibilityFocus: vi.fn(),
  sendAccessibilityEvent: vi.fn(),
};

const UIManager = {
  setLayoutAnimationEnabledExperimental: vi.fn(),
};

const LayoutAnimation = {
  configureNext: vi.fn(),
  create: vi.fn(),
  Types: { easeInEaseOut: 'easeInEaseOut', linear: 'linear', spring: 'spring' },
  Properties: { opacity: 'opacity', scaleX: 'scaleX', scaleY: 'scaleY', scaleXY: 'scaleXY' },
  Presets: { easeInEaseOut: {}, linear: {}, spring: {} },
};

// findNodeHandle identifies a mounted native view. There is no native view
// here, so a mounted ref is given a stable id and an unmounted ref reports null
// the way React Native does. Libraries that wrap a native view - a shared-hero
// transition, a canvas, a video surface - fail to load at all without it.
const nodeHandles = new WeakMap<object, number>();
let nextNodeHandle = 1;

const findNodeHandle = (component?: unknown): number | null => {
  if (!component || (typeof component !== 'object' && typeof component !== 'function')) return null;
  const existing = nodeHandles.get(component as object);
  if (existing !== undefined) return existing;
  const handle = nextNodeHandle++;
  nodeHandles.set(component as object, handle);
  return handle;
};

const findDOMNode = (component?: unknown) => component ?? null;

const dispatchViewManagerCommand = vi.fn();

/**
 * The hardware back affordance. Node has no back button, so this models the
 * subscription contract React Native defines — the most recently added listener
 * is asked first, and a listener that returns true consumes the press — and adds
 * `pressHardwareBack`, so a test can drive the affordance the way a device would
 * rather than only checking that a sheet has a close button.
 */
type BackPressListener = () => boolean | undefined | void;
const backPressListeners: BackPressListener[] = [];

const BackHandler = {
  addEventListener: (_eventName: 'hardwareBackPress', listener: BackPressListener) => {
    backPressListeners.push(listener);
    return { remove: () => BackHandler.removeEventListener('hardwareBackPress', listener) };
  },
  removeEventListener: (_eventName: 'hardwareBackPress', listener: BackPressListener) => {
    const index = backPressListeners.lastIndexOf(listener);
    if (index !== -1) backPressListeners.splice(index, 1);
  },
  pressHardwareBack: (): boolean => {
    for (let index = backPressListeners.length - 1; index >= 0; index -= 1) {
      if (backPressListeners[index]() === true) return true;
    }
    return false;
  },
  listenerCount: (): number => backPressListeners.length,
};

const surface = {
  View,
  Text,
  TextInput,
  ScrollView,
  FlatList,
  Pressable,
  TouchableOpacity,
  KeyboardAvoidingView,
  SafeAreaView,
  StatusBar,
  ActivityIndicator,
  RefreshControl,
  Modal,
  StyleSheet,
  Platform,
  Dimensions,
  useWindowDimensions,
  PixelRatio,
  AppState,
  DeviceEventEmitter,
  NativeEventEmitter,
  I18nManager,
  Appearance,
  PanResponder,
  AccessibilityInfo,
  UIManager,
  LayoutAnimation,
  findNodeHandle,
  findDOMNode,
  dispatchViewManagerCommand,
  BackHandler,
};

export {
  View,
  Text,
  TextInput,
  ScrollView,
  FlatList,
  Pressable,
  TouchableOpacity,
  KeyboardAvoidingView,
  SafeAreaView,
  StatusBar,
  ActivityIndicator,
  RefreshControl,
  Modal,
  StyleSheet,
  Platform,
  Dimensions,
  useWindowDimensions,
  PixelRatio,
  AppState,
  DeviceEventEmitter,
  NativeEventEmitter,
  I18nManager,
  Appearance,
  PanResponder,
  AccessibilityInfo,
  UIManager,
  LayoutAnimation,
  findNodeHandle,
  findDOMNode,
  dispatchViewManagerCommand,
  BackHandler,
};

export default surface;
