import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, StyleSheet, Pressable, Image, ActivityIndicator, type StyleProp, type ViewStyle } from 'react-native';
import type { AnimatedStyle } from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';
import Reanimated from 'react-native-reanimated';
import type { EdgeInsets } from 'react-native-safe-area-context';
import * as MediaLibrary from 'expo-media-library/legacy';
import { useAppTheme } from '../../../theme/ThemeContext';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import { useToast } from '../../../context/ToastContext';
import { useHaptic } from '../../../hooks/useHaptic';
import { AppIcon } from '../../../components/common/AppIcon';
import { IconSize } from '../../../theme/iconTokens';
import { Control, HitSlop } from '../../../theme/designTokens';
import type { CreatorEntryIntent } from '../../../navigation/types';
import { Video, ResizeMode } from '../../../components/compat/Video';
import { GradedReviewImage } from '../../camera/GradedReviewImage';
import type { CameraEffectId } from '../../camera/CameraEffectBar';
import { styles } from '../CreatorCameraStyles';

// ── Quick-review overlay ─────────────────────────────────────────────
// Snapchat preview chrome (04-capture-review.xml): the captured frame is
// the surface — retake top-left, a centered tap-to-caption affordance,
// Save to the device at bottom-left, and Send at bottom-right. The full
// editor rail stays in the composer: this overlay only seeds intent
// ('edit' | 'caption' | 'send'), it does not inline editing.
//
// `composerActions` is on only when the host routes the confirm into a
// creator composer — flows without one (listing, visual search) keep the
// minimal Retake/Use chrome so no control pretends to open a surface the
// host never shows.

export interface CameraReviewOverlayProps {
  uri: string | null;
  kind: 'image' | 'video';
  animatedStyle: StyleProp<AnimatedStyle<ViewStyle>>;
  insets: EdgeInsets;
  isVisualSearch: boolean;
  /** Show the composer-entry verbs: tap-to-caption + Send alongside Use. */
  composerActions?: boolean;
  /** The lens active when the still was captured — the review shows the
   *  same grade the viewfinder previewed and the editor will persist. */
  cameraEffect?: CameraEffectId;
  onRetake: () => void;
  onConfirm: (intent?: CreatorEntryIntent) => void;
}

export function CameraReviewOverlay({
  uri,
  kind,
  animatedStyle,
  insets,
  isVisualSearch,
  composerActions = false,
  cameraEffect = 'none',
  onRetake,
  onConfirm }: CameraReviewOverlayProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('creator');
  const { show } = useToast();
  const haptic = useHaptic();
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  // Once a confirm intent is handed to the host the review has done its
  // job — Snap's preview verbs go inert the moment the handoff fires.
  // Without the guard a second tap during the navigation transition
  // re-delivers the same capture (double onCaptureBatch / double push).
  // Retake stays live: if the host never consumed the handoff, it is the
  // only way back to the camera.
  const [confirmedIntent, setConfirmedIntent] = useState<CreatorEntryIntent | null>(null);

  // A new capture resets the save + confirm state — both flags belong to
  // the reviewed file, not the overlay.
  useEffect(() => {
    setSaved(false);
    setSaving(false);
    setConfirmedIntent(null);
  }, [uri]);

  const confirmOnce = useCallback((intent?: CreatorEntryIntent) => {
    if (confirmedIntent !== null) return;
    setConfirmedIntent(intent ?? 'edit');
    onConfirm(intent);
  }, [confirmedIntent, onConfirm]);

  // Save the reviewed capture straight to the device — Snap's preview
  // "Save" affordance. Write-only permission; the composer keeps its own
  // richer export/save path for edited output.
  const handleSave = useCallback(async () => {
    if (!uri || saving || saved) return;
    haptic.light();
    setSaving(true);
    try {
      const permission = await MediaLibrary.requestPermissionsAsync(true);
      if (!permission.granted) {
        show(t('capture.reviewSavePermission'), 'info');
        return;
      }
      await MediaLibrary.saveToLibraryAsync(uri);
      setSaved(true);
      show(t('capture.reviewSaveDone'), 'success');
    } catch {
      show(t('capture.reviewSaveError'), 'error');
    } finally {
      setSaving(false);
    }
  }, [uri, saving, saved, haptic, show, t]);

  if (!uri) return null;
  const showComposerVerbs = composerActions && !isVisualSearch;

  return (
    <Reanimated.View
      style={[
        styles.reviewOverlay,
        { backgroundColor: colors.background },
        animatedStyle,
      ]}
    >
      {kind === 'video' ? (
        // Review a recorded clip with real playback — an <Image> cannot
        // decode a local .mp4 and would render a blank frame.
        <View
          style={StyleSheet.absoluteFill}
          accessible
          accessibilityRole="image"
          accessibilityLabel="Recorded video preview"
          accessibilityHint="Plays the recorded clip on loop"
        >
          <Video
            source={{ uri }}
            style={StyleSheet.absoluteFill}
            resizeMode={ResizeMode.COVER}
            shouldPlay
            isLooping
            isMuted={false}
          />
        </View>
      ) : (
        <>
          <Image source={{ uri }} style={styles.reviewImage} />
          {/* Snap review grammar: the preview shows the graded capture —
              the same LUT the viewfinder previewed and the editor will
              persist. Sits over the raw frame; fades in when decoded. */}
          {cameraEffect !== 'none' && (
            <GradedReviewImage uri={uri} effect={cameraEffect} />
          )}
        </>
      )}

      {/* Top scrim for close-area legibility over bright captures */}
      <LinearGradient
        colors={['rgba(0,0,0,0.35)', 'rgba(0,0,0,0)']}
        style={styles.reviewTopScrim}
        pointerEvents="none"
      />
      {/* Bottom scrim so the action row stays legible over bright captures */}
      <LinearGradient
        colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.45)']}
        style={styles.reviewBottomScrim}
        pointerEvents="none"
      />

      {/* Tap-to-caption — Snap's centered preview affordance lands in the
          composer with the text tool open rather than duplicating text
          editing inside the review overlay. */}
      {showComposerVerbs && (
        <View style={styles.reviewCaptionAnchor} pointerEvents="box-none">
          <Pressable
            style={({ pressed }) => [styles.reviewCaptionChip, { backgroundColor: colors.mediaOverlayScrim }, pressed && styles.reviewRetakePressed, confirmedIntent !== null && styles.reviewRetakePressed]}
            onPress={() => confirmOnce('caption')}
            disabled={confirmedIntent !== null}
            accessibilityLabel={t('capture.reviewCaptionHint')}
            accessibilityHint={t('capture.reviewCaptionHintA11y')}
            accessibilityRole="button"
            accessibilityState={{ disabled: confirmedIntent !== null }}
          >
            <Text style={[styles.reviewCaptionChipText, { color: colors.scrimTextPrimary }]}>
              {t('capture.reviewCaptionHint')}
            </Text>
          </Pressable>
        </View>
      )}

      {/* Retake — top-left quiet text-only button (no icon chrome). */}
      <Pressable
        style={({ pressed }) => [styles.reviewRetakeBtn, { top: Math.max(insets.top, 16) + 8 }, pressed && styles.reviewRetakePressed]}
        onPress={onRetake}
        hitSlop={HitSlop.around(Control.hit)}
        accessibilityLabel={t('capture.reviewRetakeLabel')}
        accessibilityHint={t('capture.reviewRetakeHint')}
        accessibilityRole="button"
      >
        <Text style={[styles.reviewRetakeText, { color: colors.scrimTextPrimary }]}>
          {t('capture.reviewRetake')}
        </Text>
      </Pressable>

      {/* Action row — Save on the left (Snap's bottom-left preview verb),
          Use/Send on the right. Visual search keeps the single Search
          primary: the photo is a query, not content to keep or publish. */}
      <View style={[styles.reviewActionRow, { paddingBottom: Math.max(insets.bottom, 16) + 16 }]}>
        {!isVisualSearch && (
          <Pressable
            style={({ pressed }) => [styles.reviewSaveBtn, pressed && styles.reviewRetakePressed]}
            onPress={handleSave}
            disabled={saving || saved}
            accessibilityLabel={saved ? t('capture.reviewSaved') : t('capture.reviewSave')}
            accessibilityHint={t('capture.reviewSaveHint')}
            accessibilityRole="button"
            accessibilityState={{ disabled: saving || saved, busy: saving }}
          >
            {saving ? (
              <ActivityIndicator size="small" color={colors.scrimTextPrimary} />
            ) : (
              <AppIcon
                name={saved ? 'checkmark-circle' : 'download-outline'}
                size={IconSize.sm}
                color="scrimTextPrimary"
                decorative
              />
            )}
            <Text style={[styles.reviewSaveLabel, { color: colors.scrimTextPrimary }]}>
              {saved ? t('capture.reviewSaved') : t('capture.reviewSave')}
            </Text>
          </Pressable>
        )}

        {showComposerVerbs ? (
          <View style={styles.reviewActionRight}>
            <Pressable
              style={({ pressed }) => [styles.reviewSecondaryPill, { borderColor: colors.scrimTextPrimary }, pressed && styles.reviewPrimaryPressed, confirmedIntent !== null && styles.reviewRetakePressed]}
              onPress={() => confirmOnce('edit')}
              disabled={confirmedIntent !== null}
              accessibilityLabel={t('capture.reviewUse')}
              accessibilityHint={t('capture.reviewUseHint')}
              accessibilityRole="button"
              accessibilityState={{ disabled: confirmedIntent !== null }}
            >
              <Text style={[styles.reviewSecondaryPillLabel, { color: colors.scrimTextPrimary }]}>
                {t('capture.reviewUse')}
              </Text>
            </Pressable>
            <Pressable
              style={({ pressed }) => [styles.reviewSendPill, { backgroundColor: colors.textPrimary }, pressed && styles.reviewPrimaryPressed, confirmedIntent !== null && styles.reviewRetakePressed]}
              onPress={() => confirmOnce('send')}
              disabled={confirmedIntent !== null}
              accessibilityLabel={t('capture.reviewSend')}
              accessibilityHint={t('capture.reviewSendHint')}
              accessibilityRole="button"
              accessibilityState={{ disabled: confirmedIntent !== null }}
            >
              <Text style={[styles.reviewPrimaryFullLabel, { color: colors.background }]}>
                {t('capture.reviewSend')}
              </Text>
              <AppIcon name="send" size={IconSize.sm} color="background" decorative />
            </Pressable>
          </View>
        ) : (
          <Pressable
            style={({ pressed }) => [styles.reviewPrimaryFullBtn, { flex: 1, backgroundColor: colors.textPrimary }, pressed && styles.reviewPrimaryPressed, confirmedIntent !== null && styles.reviewRetakePressed]}
            onPress={() => confirmOnce('edit')}
            disabled={confirmedIntent !== null}
            accessibilityLabel={isVisualSearch ? t('capture.reviewSearch') : t('capture.reviewUse')}
            accessibilityHint={isVisualSearch ? t('capture.reviewSearchHint') : t('capture.reviewUseHint')}
            accessibilityRole="button"
            accessibilityState={{ disabled: confirmedIntent !== null }}
          >
            <Text style={[styles.reviewPrimaryFullLabel, { color: colors.background }]}>
              {isVisualSearch ? t('capture.reviewSearch') : t('capture.reviewUse')}
            </Text>
          </Pressable>
        )}
      </View>
    </Reanimated.View>
  );
}
