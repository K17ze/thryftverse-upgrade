import React, { useMemo } from 'react';
import { View, StyleSheet } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space } from '../../theme/designTokens';
import { FlagshipState } from '../flagship/FlagshipState';

/** Full-screen loading state — first sync with an empty cache. An area
 *  load, so the shared loading surface owns the grammar (shimmer + live
 *  region) instead of a bare ActivityIndicator. */
export function OutfitBuilderLoadingState() {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <View style={styles.stateContainer}>
      <FlagshipState variant="loading" title="Loading your closet…" />
    </View>
  );
}

export interface OutfitBuilderErrorStateProps {
  lastError: string | null;
  onRetry: () => void;
}

/** Full-screen error state — sync failed with nothing cached to show.
 *  An area-level failure, so the canonical error surface owns the anatomy
 *  (assertive live region, non-re-entrant retry) rather than the legacy
 *  empty-state adapter. */
export function OutfitBuilderErrorState({ lastError, onRetry }: OutfitBuilderErrorStateProps) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <View style={styles.stateContainer}>
      <FlagshipState
        variant="error"
        icon="cloud-offline-outline"
        title="Couldn't load items"
        subtitle={lastError ?? 'Check your connection and try again.'}
        actionLabel="Retry"
        onAction={onRetry}
      />
    </View>
  );
}

export interface OutfitBuilderEmptyStateProps {
  onBack: () => void;
}

/** Full-screen empty state — closet has no listings to compose from.
 *  The canonical empty surface owns the anatomy (same grammar as the
 *  loading and error states above it). */
export function OutfitBuilderEmptyState({ onBack }: OutfitBuilderEmptyStateProps) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <View style={styles.stateContainer}>
      <FlagshipState
        variant="empty"
        icon="shirt-outline"
        title="Your closet is empty"
        subtitle="Add listings to your shop to start building outfits from your items."
        actionLabel="Go back"
        onAction={onBack}
      />
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
  stateContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: Space.md } });
}
