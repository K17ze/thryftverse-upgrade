import React from 'react';
import { vi } from 'vitest';

/**
 * Test harness surface for `@react-navigation/core` and `@react-navigation/
 * routers`.
 *
 * Both are imported for their types - `PartialState`, ` getStateFromPath` for a
 * deep-link configuration that only the real navigator interprets. The app's
 * route table is validated by the route-registry tests, not here.
 */

export const getStateFromPath = vi.fn(() => undefined);
export const getPathFromState = vi.fn(() => '/');
export const getActionFromState = vi.fn(() => undefined);
export const createNavigatorFactory =
  (Navigator: unknown) =>
  () =>
    ({ children }: { children?: React.ReactNode }) =>
      children ?? (Navigator ? null : null);

export const StackRouter = { type: 'stack' };
export const TabRouter = { type: 'tab' };
export const CommonActions = {
  navigate: vi.fn(() => ({ type: 'NAVIGATE' })),
  back: vi.fn(() => ({ type: 'GO_BACK' })),
  reset: vi.fn(() => ({ type: 'RESET' })),
};
