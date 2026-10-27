import React from 'react';

/**
 * Test harness surface for `@callstack/liquid-glass`.
 *
 * The package publishes Metro-style ESM: `lib/module/index.js` imports
 * `./LiquidGlassView` with no extension and the iOS implementation as
 * `./LiquidGlassView.ios.js`. Metro resolves that; Node and Vitest cannot, so a
 * component that reaches the package fails to load with
 * "Cannot find module …/lib/module/LiquidGlassView". The alias in
 * frontend/vitest.config.ts routes it here instead.
 *
 * What this models: a view that renders its children, so the overlay content a
 * test wants to assert on is still reachable.
 *
 * What only a device answers: whether the installed build carries Apple's
 * Liquid Glass material. `isLiquidGlassSupported` is a native capability constant
 * in the real package, and no Node runtime can read it, so this harness reports
 * it as unavailable — the same answer a device without the material gives. Tests
 * therefore exercise the documented fallback path, and none may claim the glass
 * material was drawn.
 */

export type LiquidGlassViewProps = {
  children?: React.ReactNode;
  style?: unknown;
  interactive?: boolean;
  effect?: 'clear' | 'regular' | 'none';
  colorScheme?: 'light' | 'dark' | 'system';
  animationDuration?: number;
  tintColor?: string;
  [recordedProp: string]: unknown;
};

export const isLiquidGlassSupported = false;

export const LiquidGlassView = ({ children }: LiquidGlassViewProps) =>
  React.createElement('RCTLiquidGlassViewUnavailable', null, children);
