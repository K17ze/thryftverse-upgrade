import React from 'react';
import { RefreshControl, type RefreshControlProps } from 'react-native';

import { useHaptic } from '../hooks/useHaptic';

/**
 * AppRefreshControl — the canonical pull-to-refresh control.
 *
 * Drop-in replacement for RN `RefreshControl`: every pull-to-refresh in the
 * app fires the grammar's `patterns.refresh()` medium impact at the moment
 * the gesture triggers the refresh (AGENTS.md §13 — "Fire a `medium` impact
 * when refresh is triggered"). Owning the haptic here — inside the control
 * that only invokes `onRefresh` on a real user pull — keeps the tactile
 * signal honest: silent/programmatic refetches (focus reloads, mutation
 * invalidation, mount loads) never fire it, and no screen can forget it.
 *
 * Reduced-motion and platform gating live inside the haptic layer
 * (`useHaptic`/`hapticPatterns`), so this wrapper stays a pure pass-through
 * for every other `RefreshControl` prop.
 */
export function AppRefreshControl({ onRefresh, ...rest }: RefreshControlProps) {
  const haptic = useHaptic();

  const handleRefresh = React.useCallback(() => {
    haptic.patterns.refresh();
    onRefresh?.();
  }, [haptic, onRefresh]);

  return <RefreshControl {...rest} onRefresh={handleRefresh} />;
}
