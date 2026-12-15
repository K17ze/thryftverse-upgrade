import React, { useEffect, useRef, useState } from 'react';
import { View, Text, Image, ScrollView, StyleSheet } from 'react-native';
import { AppIcon } from '../../../components/common/AppIcon';
import { AnimatedPressable } from '../../../components/AnimatedPressable';
import { useAppTheme } from '../../../theme/ThemeContext';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import { HitSlop, Radius, Space } from '../../../theme/designTokens';
import type { CreatorInitialMedia } from '../../../navigation/types';
import { styles } from '../CreatorCameraStyles';
import { IconSize } from '../../../theme/iconTokens';

// ── Multi-snap staging tray ──────────────────────────────────────────
// Whenever captures exist, a persistent horizontal row of captured
// thumbnails is visible on the camera surface so the user sees their
// sequence accumulate while shooting. A Done button at the end lets the
// user finish and enter the editor. The tray is visible whenever
// captures exist, regardless of the multi-capture toggle, so
// accumulated captures are never hidden.
//
// Segment grammar mirrors Snap's composer timeline
// (camera/core/composer TimelineActionHandling: onConfirm /
// onRemoveSegment are separate actions): tapping a thumbnail SELECTS
// the segment — it does not delete. Removal is a separate deliberate
// action on the armed segment (the × badge). Before this, the whole
// 36pt thumb was a one-tap delete: a mistap while shooting destroyed a
// capture irreversibly. Snap taps a segment to preview it; this surface
// has no per-segment preview, so selection arms removal instead of
// doing nothing.
//
// Ordering: tray order is capture order (the import container appends
// — TimelineCameraImportContainerView), badges renumber on removal.

/** Tapping a thumb toggles its armed state — select to arm, select
 *  again to disarm. Never deletes: removal is the × badge's action. */
export function nextTraySelection(selectedId: string | null, tappedId: string): string | null {
  return selectedId === tappedId ? null : tappedId;
}

/** A selection only lives while its capture does — clearing the tray or
 *  removing the armed frame must not leave a stale armed id. */
export function resolveTraySelection(
  captures: readonly Pick<CreatorInitialMedia, 'id'>[],
  selectedId: string | null,
): string | null {
  return selectedId && captures.some((c) => c.id === selectedId) ? selectedId : null;
}

export interface CaptureStagingTrayProps {
  captures: CreatorInitialMedia[];
  top: number;
  onRemoveCapture: (captureId: string) => void;
  onDone: () => void;
}

export function CaptureStagingTray({ captures, top, onRemoveCapture, onDone }: CaptureStagingTrayProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('creator');
  const scrollRef = useRef<ScrollView>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const armedId = resolveTraySelection(captures, selectedId);
  useEffect(() => {
    if (armedId !== selectedId) setSelectedId(armedId);
  }, [armedId, selectedId]);
  return (
    <View
      style={[styles.stagingTray, { top }]}
      pointerEvents="box-none"
    >
      <ScrollView
        ref={scrollRef}
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={[styles.stagingTrayContent, localStyles.trayContentPad]}
        // Keep the newest capture in view — the sequence grows rightward
        // and Snap's timeline keeps the tail visible while shooting.
        onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: true })}
      >
        {captures.map((cap, i) => {
          const armed = cap.id === armedId;
          return (
            <View key={cap.id} style={styles.stagingThumbWrap}>
              <AnimatedPressable
                onPress={() => setSelectedId(nextTraySelection(armedId, cap.id))}
                hitSlop={HitSlop.around(IconSize.micro)}
                accessibilityLabel={t('capture.stagingFrame', { index: i + 1, count: captures.length })}
                accessibilityHint={armed ? t('capture.stagingDeselectHint') : t('capture.stagingSelectHint')}
                accessibilityRole="button"
                accessibilityState={{ selected: armed }}
              >
                {cap.kind === 'video' ? (
                  // RN Image cannot decode a local .mp4 — render a truthful
                  // video tile (play glyph + duration) instead of a blank.
                  // Selection is an on-media opacity hierarchy, never colors.brand
                  // (which flipped light/dark over the viewfinder): the armed
                  // segment carries a full-white 2pt ring, unselected segments
                  // recede to the 60% scrim white. The × remove badge is the
                  // explicit armed signal; the ring hierarchy reinforces it.
                  <View style={[styles.stagingThumb, styles.stagingThumbVideo, { borderColor: armed ? colors.scrimTextPrimary : colors.scrimTextTertiary, backgroundColor: colors.mediaOverlayScrim }]}>
                    <AppIcon name="play" variant="filled" size="micro" color="scrimTextPrimary" decorative />
                    {cap.durationMs ? (
                      <Text style={[styles.stagingThumbDuration, { color: colors.scrimTextPrimary }]}>
                        {`${Math.max(1, Math.round(cap.durationMs / 1000))}s`}
                      </Text>
                    ) : null}
                  </View>
                ) : (
                  <Image source={{ uri: cap.uri }} style={[styles.stagingThumb, { borderColor: armed ? colors.scrimTextPrimary : colors.scrimTextTertiary }]} />
                )}
                {/* Order index — bottom-left, the verified multi-select pattern */}
                <View style={[styles.stagingOrderBadge, { backgroundColor: colors.mediaOverlayScrim }]}>
                  <Text style={[styles.stagingOrderText, { color: colors.scrimTextPrimary }]}>{i + 1}</Text>
                </View>
              </AnimatedPressable>
              {/* Remove — Snap's onRemoveSegment: a separate deliberate
                  action on the armed segment, not the thumb tap itself. */}
              {armed && (
                <AnimatedPressable
                  style={[localStyles.stagingRemoveBadge, { backgroundColor: colors.danger }]}
                  onPress={() => onRemoveCapture(cap.id)}
                  hitSlop={HitSlop.around(IconSize.xs)}
                  accessibilityLabel={t('capture.stagingRemove', { index: i + 1 })}
                  accessibilityHint={t('capture.stagingRemoveHint')}
                  accessibilityRole="button"
                >
                  <AppIcon concept="close" size="micro" color="scrimTextPrimary" decorative />
                </AnimatedPressable>
              )}
            </View>
          );
        })}
        {/* Done button — finish multi-capture and enter the editor
            with the full batch. The commit pill sits on the media, so it takes
            the dark on-media scrim (mediaOverlayScrim) behind its white glyph +
            label — the same chip the order badges use. It must not use
            colors.scrimTextTertiary as a fill: that is a white *ink* token, and
            white text on a 60%-white pill is illegible over any media. */}
        <AnimatedPressable
          style={[styles.stagingDoneBtn, { backgroundColor: colors.mediaOverlayScrim }]}
          onPress={onDone}
          hitSlop={HitSlop.around(IconSize.micro)}
          accessibilityLabel={t('capture.stagingDoneA11y', { count: captures.length })}
          accessibilityHint={t('capture.stagingDoneHint')}
          accessibilityRole="button"
        >
          <AppIcon concept="check" size="micro" color="scrimTextPrimary" decorative />
          <Text style={[styles.stagingDoneText, { color: colors.scrimTextPrimary }]}>{t('capture.stagingDone', { count: captures.length })}</Text>
        </AnimatedPressable>
      </ScrollView>
    </View>
  );
}

const localStyles = StyleSheet.create({
  // The tray's right end scrolls beneath the side-rail column (44pt at
  // the screen edge, zIndex 20 > the tray's 15) — trailing thumbs and
  // the Done pill would hide under untappable rail chrome. Padding the
  // content keeps the tail of the sequence clear of the rail, the same
  // way Snap's TimelineCameraImportContainerView is a bounded container
  // rather than a full-bleed strip under the edge controls.
  trayContentPad: {
    paddingRight: 56 },
  // × remove badge — 16pt circle overlapping the armed thumb's top-right
  // corner (Snap's per-segment remove affordance position).
  stagingRemoveBadge: {
    position: 'absolute',
    top: -Space.xsSm,
    right: -Space.xsSm,
    width: 16,
    height: 16,
    // 16px circle — the named full-runge idiom the whole app uses for
    // fixed-size round chips (a half-width magic number is how circles drift).
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center' },
});
