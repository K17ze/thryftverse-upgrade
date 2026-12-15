/**
 * SafeZoneOverlay — shared visual guide for reserved top/bottom UI areas.
 *
 * Per spec 05 (Poster Reconstruction): safe zone visibility should be
 * automatic while dragging near reserved top/bottom UI areas, manually
 * toggleable under More, not permanently visible.
 *
 * This is a visual guide only — `pointerEvents="none"` so it never
 * intercepts touch/gesture input on the canvas.
 *
 * The overlay renders two quiet bands (top chrome + tool dock) plus a dashed
 * content-safe boundary between them.
 *
 * On-media scrim grammar: the editor is a dark room in BOTH app themes, so a
 * guide that floats over media must never read from themed surface tokens that
 * flip light/dark (colors.brand / brandSubtle resolved to near-black in light
 * mode and warm-white in dark mode — the guide would invert over the media).
 * These values are fixed and theme-independent, per the ScrimChrome policy
 * (shared/scrimChrome.ts). They live here rather than in ScrimChrome because
 * this guide is their only consumer.
 */
import React from 'react';
import { View, StyleSheet, type ViewStyle } from 'react-native';
import { Stroke } from '../../theme/designTokens';
import { useAppTranslation } from '../../i18n/useAppTranslation';

// Reserved-region wash — a dark translucent fill that marks the area the top
// chrome / bottom tool dock will occlude. Reads over bright media (darkens it);
// over dark media the dashed edge carries the signal instead.
const SAFE_ZONE_WASH = 'rgba(0,0,0,0.30)';
// Safe-content boundary — a light dashed hairline. Reads over dark media and
// over the dark wash, so the usable region is always legible.
const SAFE_ZONE_EDGE = 'rgba(255,255,255,0.55)';

export interface SafeZoneOverlayProps {
  /** Whether the overlay is visible. When false, renders nothing. */
  visible: boolean;
  /** Height (px) of the top reserved chrome region. */
  topHeight: number;
  /** Height (px) of the bottom reserved tool dock region. */
  bottomHeight: number;
  /** Optional style override for the wrapping container. */
  style?: ViewStyle;
}

export function SafeZoneOverlay({ visible, topHeight, bottomHeight, style }: SafeZoneOverlayProps) {
  const { t } = useAppTranslation('creator');

  if (!visible || (topHeight <= 0 && bottomHeight <= 0)) return null;

  return (
    <View style={[styles.overlay, style]} pointerEvents="none">
      {topHeight > 0 && (
        <View
          style={[styles.topBand, { top: 0, height: topHeight, backgroundColor: SAFE_ZONE_WASH, borderBottomColor: SAFE_ZONE_EDGE }]}
          accessibilityLabel={t('safeZone.topA11y')}
          accessibilityHint={t('safeZone.hint')}
        />
      )}
      {bottomHeight > 0 && (
        <View
          style={[styles.bottomBand, { bottom: 0, height: bottomHeight, backgroundColor: SAFE_ZONE_WASH, borderTopColor: SAFE_ZONE_EDGE }]}
          accessibilityLabel={t('safeZone.bottomA11y')}
          accessibilityHint={t('safeZone.hint')}
        />
      )}
      {topHeight > 0 && bottomHeight > 0 && (
        <View
          style={[styles.contentBoundary, { top: topHeight, bottom: bottomHeight, borderColor: SAFE_ZONE_EDGE }]}
          accessibilityElementsHidden
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFill,
    zIndex: 45 },
  topBand: {
    position: 'absolute',
    left: 0,
    right: 0,
    borderBottomWidth: 1,
    borderStyle: 'dashed' },
  bottomBand: {
    position: 'absolute',
    left: 0,
    right: 0,
    borderTopWidth: 1,
    borderStyle: 'dashed' },
  contentBoundary: {
    position: 'absolute',
    left: 0,
    right: 0,
    borderWidth: Stroke.standard,
    borderStyle: 'dashed' } });
