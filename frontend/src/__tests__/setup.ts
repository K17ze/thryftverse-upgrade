import { vi } from 'vitest';

(globalThis as any).__DEV__ = true;
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('@react-native-async-storage/async-storage', () => {
  return {
    default: {
      setItem: vi.fn(() => Promise.resolve()),
      getItem: vi.fn(() => Promise.resolve(null)),
      removeItem: vi.fn(() => Promise.resolve()),
      clear: vi.fn(() => Promise.resolve()),
      getAllKeys: vi.fn(() => Promise.resolve([])),
      multiGet: vi.fn(() => Promise.resolve([])),
      multiSet: vi.fn(() => Promise.resolve()),
      multiRemove: vi.fn(() => Promise.resolve()),
    },
  };
});

// Store tests exercise real Zustand actions, but analytics is an external
// observer of those actions. Mock the app-owned analytics boundary so a store
// import does not eagerly load PostHog and React Navigation's native runtime.
vi.mock('../analytics', () => ({
  identifyUser: vi.fn(),
  resetIdentity: vi.fn(),
}));

// react-native-mmkv loads React Native's Flow source through CommonJS when
// externalized by Vitest. Node cannot parse RN's `import typeof` syntax, and
// vi.mock('react-native') cannot intercept that nested CommonJS require. This
// in-memory adapter preserves the storage/listener contract used by Zustand.
vi.mock('react-native-mmkv', () => {
  type StoredValue = boolean | string | number | ArrayBuffer;
  const stores = new Map<string, Map<string, StoredValue>>();
  const listeners = new Map<string, Set<(key: string) => void>>();

  const createMMKV = ({ id = 'default' }: { id?: string } = {}) => {
    const store = stores.get(id) ?? new Map<string, StoredValue>();
    const storeListeners = listeners.get(id) ?? new Set<(key: string) => void>();
    stores.set(id, store);
    listeners.set(id, storeListeners);

    const notify = (key: string) => storeListeners.forEach((listener) => listener(key));
    return {
      id,
      set: (key: string, value: StoredValue) => {
        store.set(key, value);
        notify(key);
      },
      getBoolean: (key: string) => {
        const value = store.get(key);
        return typeof value === 'boolean' ? value : undefined;
      },
      getString: (key: string) => {
        const value = store.get(key);
        return typeof value === 'string' ? value : undefined;
      },
      getNumber: (key: string) => {
        const value = store.get(key);
        return typeof value === 'number' ? value : undefined;
      },
      contains: (key: string) => store.has(key),
      remove: (key: string) => {
        const removed = store.delete(key);
        if (removed) notify(key);
        return removed;
      },
      getAllKeys: () => Array.from(store.keys()),
      clearAll: () => {
        const keys = Array.from(store.keys());
        store.clear();
        keys.forEach(notify);
      },
      addOnValueChangedListener: (listener: (key: string) => void) => {
        storeListeners.add(listener);
        return { remove: () => storeListeners.delete(listener) };
      },
    };
  };

  return {
    createMMKV,
    MMKV: class {
      private readonly storage;

      constructor(configuration?: { id?: string }) {
        this.storage = createMMKV(configuration);
      }

      getString(key: string) {
        return this.storage.getString(key);
      }

      getBoolean(key: string) {
        return this.storage.getBoolean(key);
      }

      getNumber(key: string) {
        return this.storage.getNumber(key);
      }

      contains(key: string) {
        return this.storage.contains(key);
      }

      set(key: string, value: StoredValue) {
        this.storage.set(key, value);
      }

      remove(key: string) {
        return this.storage.remove(key);
      }

      getAllKeys() {
        return this.storage.getAllKeys();
      }

      clearAll() {
        this.storage.clearAll();
      }

      addOnValueChangedListener(listener: (key: string) => void) {
        return this.storage.addOnValueChangedListener(listener);
      }
    },
  };
});

// The React Native surface every app module is tested against lives in
// reactNativeTestSurface.ts as a real module, so the module runner and any
// dependency it processes reach one and the same object rather than two
// objects that look alike. Returning the module namespace also carries a
// `default` export, which compiled CommonJS interop expects from a bare
// require('react-native').
vi.mock('react-native', () => import('./reactNativeTestSurface'));

vi.mock('react-native-safe-area-context', () => {
  const React = require('react');
  return {
    SafeAreaView: React.forwardRef((props: any, ref: any) =>
      React.createElement('SafeAreaView', { ref, ...props })
    ),
    useSafeAreaInsets: () => ({ top: 44, bottom: 34, left: 0, right: 0 }),
  };
});

vi.mock('react-native-reanimated', () => {
  const React = require('react');
  const createMock = (name: string) =>
    React.forwardRef((props: any, ref: any) =>
      React.createElement(name, { ref, ...props })
    );
  return {
    default: {
      View: createMock('ReanimatedView'),
      ScrollView: createMock('ReanimatedScrollView'),
      Text: createMock('ReanimatedText'),
      createAnimatedComponent: (Comp: any) => Comp,
    },
    useSharedValue: (v: any) => ({ value: v }),
    // Derived shared values (AppSwitch thumb travel, AppCheckbox check
    // scale): the mock computes once — render assertions only need the
    // value shape, not reactivity.
    useDerivedValue: (fn: any) => ({ value: fn() }),
    useAnimatedStyle: () => ({}),
    useAnimatedReaction: () => {},
    // UI-thread text readouts (Playhead scrub bubble, ClipThumb live
    // trim/slip badge) drive TextInput props through this hook.
    useAnimatedProps: () => ({}),
    useAnimatedScrollHandler: () => ({}),
    interpolate: () => 0,
    interpolateColor: () => 'black',
    Extrapolation: { CLAMP: 'clamp' },
    FadeInDown: { duration: () => ({ delay: () => ({}) }) },
    FadeIn: { duration: () => ({}) },
    FadeOut: { duration: () => ({}) },
    FadeInUp: { duration: () => ({}) },
    SlideInRight: { duration: () => ({}) },
    ZoomIn: { duration: () => ({}) },
    withSpring: (v: any) => v,
    withTiming: (v: any) => v,
    cancelAnimation: () => {},
    withSequence: (...args: any[]) => args,
    withDelay: (_d: any, v: any) => v,
    // The shared skeleton shimmer loops a sequence through this. Omitting it makes
    // every test that renders a loading state fail at mount, which reads as a
    // screen defect rather than a missing builder in the mock.
    withRepeat: (animation: any, _count?: number, _reverse?: boolean) => animation,
    withDecay: (options: any) => options,
    runOnJS: (fn: any) => fn,
    useReducedMotion: () => false,
    Easing: {
      inOut: (f: any) => f,
      out: (f: any) => f,
      in: (f: any) => f,
      ease: (t: any) => t,
      cubic: (t: any) => t,
      // Reanimated ships two bezier builders: `bezier` returns an
      // `EasingFunctionFactory` ({ factory() }) and `bezierFn` returns the
      // callable curve. `quad` exists because `easeOut` is built from it. A
      // mock that omits a builder turns a module-scope token definition into an
      // import-time crash for every test that touches it, so all of the shapes
      // `motionTokens.ts` probes are modelled here.
      bezier: () => (t: any) => t,
      bezierFn: (_x1: number, _y1: number, _x2: number, _y2: number) => (t: any) => t,
      quad: (t: any) => t,
      linear: (t: any) => t,
      // The rest of the curve family, modelled with the shape the real module
      // has: `poly`, `elastic` and `back` take a parameter and return the
      // curve; the others are the curve itself. A file that needs one of them
      // should not have to keep a private copy of this whole mock — a missing
      // builder presents as an import-time crash in every test that loads the
      // motion tokens, not as one file's failure.
      poly: (_n: number) => (t: any) => t,
      sin: (t: any) => t,
      circle: (t: any) => t,
      exp: (t: any) => t,
      bounce: (t: any) => t,
      elastic: (_n: number) => (t: any) => t,
      back: (_n: number) => (t: any) => t,
    },
  };
});

vi.mock('@expo/vector-icons', async () => {
  const { Ionicons, MaterialCommunityIcons } = await import('./harness/expoVectorIcons');
  return { Ionicons, MaterialCommunityIcons };
});

vi.mock('@expo/vector-icons/Ionicons', () => {
  const React = require('react');
  return {
    default: React.forwardRef((props: any, ref: any) =>
      React.createElement('Ionicons', { ref, ...props })
    ),
  };
});

vi.mock('@sentry/react-native', () => ({
  init: vi.fn(),
  setTag: vi.fn(),
  captureException: vi.fn(),
  captureMessage: vi.fn(),
  addBreadcrumb: vi.fn(),
  setUser: vi.fn(),
  setContext: vi.fn(),
  withScope: vi.fn(),
}));

vi.mock('@react-native-community/netinfo', () => ({
  default: {
    addEventListener: () => () => {},
    // useConnectivity seeds an initial snapshot with fetch() so the first render is not stuck on the
    // optimistic "online" default. The harness mock must cover the surface the hook actually uses,
    // or a component that calls it correctly reads as broken.
    fetch: async () => ({ isConnected: true, isInternetReachable: true, type: 'wifi' }),
  },
}));

vi.mock('expo-constants', () => ({
  default: {
    expoConfig: {
      extra: {},
      version: '1.0.0',
    },
  },
}));

vi.mock('expo-image-picker', () => ({
  launchImageLibraryAsync: vi.fn(),
  launchCameraAsync: vi.fn(),
  requestMediaLibraryPermissionsAsync: vi.fn(() => Promise.resolve({ status: 'granted' })),
  requestCameraPermissionsAsync: vi.fn(() => Promise.resolve({ status: 'granted' })),
  MediaTypeOptions: { Images: 'Images', Videos: 'Videos', All: 'All' },
  cameraType: { back: 'back', front: 'front' },
}));

// The real module resolves a Promise from every haptic call, and the app's
// haptic wrapper chains `.catch()` onto it (hooks/useHaptic.ts). A mock that
// returns undefined makes the first press of any AnimatedPressable throw
// inside the haptic wrapper, which reads as a crash in the control under test
// rather than as an incomplete mock.
vi.mock('expo-haptics', () => {
  const resolved = vi.fn(() => Promise.resolve());
  return {
    impactAsync: resolved,
    notificationAsync: resolved,
    selectionAsync: resolved,
    ImpactFeedbackStyle: { Light: 'Light', Medium: 'Medium', Heavy: 'Heavy' },
    NotificationFeedbackType: { Success: 'Success', Warning: 'Warning', Error: 'Error' },
  };
});

vi.mock('expo-image', () => {
  const React = require('react');
  return {
    default: React.forwardRef((props: any, ref: any) =>
      React.createElement('Image', { ref, ...props })
    ),
  };
});

vi.mock('expo-modules-core', () => {
  const React = require('react');
  return {
    Platform: { OS: 'ios', select: (obj: any) => obj.ios },
    EventEmitter: class {
      addListener() { return { remove: () => {} }; }
      emit() {}
      removeAllListeners() {}
    },
    requireNativeModule: () => ({
      addListener: () => ({ remove: () => {} }),
      removeListener: () => {},
    }),
    requireOptionalNativeModule: () => null,
    requireNativeViewManager: (name: string) =>
      React.forwardRef((props: any, ref: any) =>
        React.createElement(name, { ref, ...props })
      ),
    NativeModule: class {},
  };
});

vi.mock('expo-localization', () => ({
  getLocales: () => [{ languageCode: 'en', regionCode: 'GB', languageTag: 'en-GB' }],
  getCalendars: () => [{ calendar: 'gregorian', timeZone: 'Europe/London' }],
}));

vi.mock('expo-network', () => ({
  getNetworkStateAsync: vi.fn(() => Promise.resolve({ isConnected: true, type: 'wifi' })),
  addEventListener: () => () => {},
}));

vi.mock('expo-secure-store', () => ({
  getItemAsync: vi.fn(() => Promise.resolve(null)),
  setItemAsync: vi.fn(() => Promise.resolve()),
  deleteItemAsync: vi.fn(() => Promise.resolve()),
}));

vi.mock('expo-notifications', () => ({
  getPermissionsAsync: vi.fn(() =>
    Promise.resolve({ status: 'granted', canAskAgain: true, expires: 'never', granted: true }),
  ),
  requestPermissionsAsync: vi.fn(() =>
    Promise.resolve({ status: 'granted', canAskAgain: true, expires: 'never', granted: true }),
  ),
  setNotificationChannelAsync: vi.fn(() => Promise.resolve()),
  AndroidImportance: { MAX: 'max', HIGH: 'high', DEFAULT: 'default', LOW: 'low', MIN: 'min' },
  addNotificationReceivedListener: () => ({ remove: () => {} }),
  addNotificationResponseReceivedListener: () => ({ remove: () => {} }),
  getLastNotificationResponseAsync: vi.fn(() => Promise.resolve(null)),
  setNotificationHandler: vi.fn(),
}));

vi.mock('expo-image-manipulator', () => ({
  manipulateAsync: vi.fn(async (uri: string) => ({
    uri,
    width: 1080,
    height: 1080,
  })),
  SaveFormat: {
    JPEG: 'jpeg',
    PNG: 'png',
    WEBP: 'webp',
  },
  ActionResize: {},
  ActionCrop: {},
  ActionRotate: {},
  ActionFlip: {},
}));

