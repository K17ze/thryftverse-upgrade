import React from 'react';
import { View, StyleSheet } from 'react-native';
import { useAppTheme } from '../../../theme/ThemeContext';
import { Radius, Space } from '../../../theme/designTokens';

/**
 * Funding progress — the pool's one honest object. The fill reads against
 * the canvas; the track is a quiet surface tone. Two rungs, one grammar:
 *
 *  - 'list'  (3px) — the discovery row's progress strip.
 *  - 'hero'  (6px) — the pool detail's dominant funding block, where the
 *    meter IS the object and must carry weight against the numerals.
 *
 * The percentage is always derived from pool math (syndicateDomain), never
 * a stored flag, so the meter can never claim funding the escrow doesn't
 * hold. Grounding: neither reference APK ships a group-buy pool (REA
 * 2026-12-15 — Robinhood's JADX class inventory is unreadable; Coinbase's
 * is complete at 39,748 classes with zero pool/vault/contribution classes),
 * so the funding-progress grammar follows this repo's decoded reference
 * row contracts (designTokens ThumbSize.row evidence) and Design.md's
 * "one dominant object" rule: numbers state the fact, one meter shows it.
 */
export function PoolMeter({ pct, variant = 'list' }: { pct: number; variant?: 'list' | 'hero' }) {
  const { colors } = useAppTheme();
  const clamped = Math.max(0, Math.min(100, pct));
  return (
    <View
      style={[
        styles.track,
        variant === 'hero' ? styles.trackHero : null,
        { backgroundColor: colors.surfaceAlt },
      ]}
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, max: 100, now: Math.round(clamped) }}
      accessibilityLabel={`${Math.round(clamped)}% funded`}
    >
      {clamped > 0 ? (
        <View style={[styles.fill, { width: `${clamped}%`, backgroundColor: colors.brand }]} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    height: Space.xxsXs,
    borderRadius: Radius.full,
    overflow: 'hidden',
  },
  trackHero: {
    height: Space.xsSm,
  },
  fill: {
    height: '100%',
    borderRadius: Radius.full,
  },
});