/**
 * EditGroupMediaSection — the editable identity media for the edit-group
 * screen: the full-width cover banner (3:1) and the circular group avatar
 * overlapping its bottom edge, with camera badges and upload spinners.
 * Tapping either object opens the media source sheet, which owns
 * change/remove — no duplicated text actions. Presentation only; pick
 * wiring and upload state stay in the orchestrator via useEditGroupMedia.
 */
import React, { useMemo } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { AnimatedPressable } from '../AnimatedPressable';
import { CachedImage } from '../CachedImage';
import { AppIcon } from '../common/AppIcon';
import { Caption } from '../ui/Text';
import { GroupAvatarMosaic, type MosaicMember } from '../chat/GroupAvatarMosaic';
import { AvatarSize, Control, ProfileLayout, Radius, Space, Stroke } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';

/* The same identity seam the profile surfaces publish, at the edit rung: the
   shorter cover an editor shows while the media is being changed, and the avatar
   rung named for an edit preview. This screen used to hand-type 200 / 96 / 36 for
   the same three objects, so its cover was taller than the profile's own hero
   edit and its avatar matched nothing else in the app. */
const COVER_HEIGHT = ProfileLayout.coverHeightEdit;
const AVATAR_SIZE = AvatarSize.edit;
/** Half the avatar sits above the cover seam and half below it, so the overlap is
 *  derived from the avatar rung instead of being set beside it. */
const AVATAR_OVERLAP = AVATAR_SIZE / 2;
const CAMERA_BADGE = Control.chrome;

export interface EditGroupMediaSectionProps {
  coverDisplayUri: string | null;
  isUploadingCover: boolean;
  avatarDisplayUri: string | null;
  isUploadingPhoto: boolean;
  avatarUploadError: string | null;
  coverUploadError: string | null;
  canRetryAvatar: boolean;
  canRetryCover: boolean;
  isSaving: boolean;
  mosaicMembers: MosaicMember[];
  fallbackInitials: string;
  groupId: string;
  onPickCover: () => void;
  onPickAvatar: () => void;
  onRetryCover: () => void;
  onRetryAvatar: () => void;
  onDiscardFailedCover: () => void;
  onDiscardFailedAvatar: () => void;
}

export function EditGroupMediaSection({
  coverDisplayUri,
  isUploadingCover,
  avatarDisplayUri,
  isUploadingPhoto,
  avatarUploadError,
  coverUploadError,
  canRetryAvatar,
  canRetryCover,
  isSaving,
  mosaicMembers,
  fallbackInitials,
  groupId,
  onPickCover,
  onPickAvatar,
  onRetryCover,
  onRetryAvatar,
  onDiscardFailedCover,
  onDiscardFailedAvatar,
}: EditGroupMediaSectionProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('groups');
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <>
      {/* Cover + avatar as one composed identity block: the avatar
          straddles the cover's bottom edge (WhatsApp/Telegram/Discord
          group-edit pattern) with a background ring to lift it. Both
          media objects open the media source sheet, which owns the
          Camera/Gallery/preset/Remove action set — no duplicated text
          buttons under each object. */}
      <View style={styles.coverSection}>
        <AnimatedPressable
          onPress={onPickCover}
          disabled={isUploadingCover || isSaving}
          style={styles.coverTarget}
          scaleValue={0.985}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel={coverDisplayUri ? t('hero.changeCover') : t('create.addCover')}
          accessibilityHint={t('create.mediaHint')}
          accessibilityState={{ busy: isUploadingCover, disabled: isUploadingCover || isSaving }}
        >
          {coverDisplayUri ? (
            <CachedImage
              uri={coverDisplayUri}
              style={styles.coverImage}
              contentFit="cover"
              priority="high"
            />
          ) : (
            <View style={[styles.coverPlaceholder, { backgroundColor: colors.surfaceAlt }]}>
              <AppIcon name="image" size="xl" color="textMuted" accessible={false} />
              <Text style={[styles.coverPlaceholderText, { color: colors.textMuted }]}>
                {t('create.addCover')}
              </Text>
            </View>
          )}
          {/* The empty state already names the action. Keep the upload state
              on that single affordance instead of layering a second camera
              button over the same target. Once media exists, the camera badge
              remains a quiet edit cue. */}
          {coverDisplayUri ? (
            <View style={styles.coverCameraBadge}>
              {isUploadingCover ? (
                <ActivityIndicator size="small" color={colors.scrimTextPrimary} />
              ) : (
                <AppIcon name="camera" variant="filled" size="sm" color="scrimTextPrimary" accessible={false} />
              )}
            </View>
          ) : null}
        </AnimatedPressable>
      </View>

      {/* Group avatar — overlaps the cover's bottom edge. The background
          ring is what makes the overlap read as intentional layering
          rather than a collision. */}
      <View style={styles.identity}>
        <AnimatedPressable
          onPress={onPickAvatar}
          disabled={isUploadingPhoto || isSaving}
          style={[styles.avatarTarget, { borderColor: colors.background }]}
          scaleValue={0.98}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel={avatarDisplayUri ? t('hero.changePhoto') : t('hero.addPhoto')}
          accessibilityHint={t('create.mediaHint')}
          accessibilityState={{ busy: isUploadingPhoto, disabled: isUploadingPhoto || isSaving }}
        >
          <GroupAvatarMosaic
            members={mosaicMembers}
            groupPhoto={avatarDisplayUri}
            fallbackInitials={fallbackInitials}
            groupId={groupId}
            size={AVATAR_SIZE}
          />
          <View style={styles.cameraBadge}>
            {isUploadingPhoto ? (
              <ActivityIndicator size="small" color={colors.textInverse} />
            ) : (
              <AppIcon name="camera" variant="filled" size="sm" color="textInverse" accessible={false} />
            )}
          </View>
        </AnimatedPressable>
      </View>
      {coverUploadError || avatarUploadError ? (
        <View style={styles.mediaIssues} accessibilityLiveRegion="polite">
          {coverUploadError ? (
            <View style={styles.mediaIssueRow}>
              <Caption color={colors.dangerText} style={styles.mediaIssueText}>
                {coverUploadError}
              </Caption>
              <AnimatedPressable
                onPress={canRetryCover ? onRetryCover : onPickCover}
                style={styles.retryTarget}
                activeOpacity={0.7}
                scaleValue={0.98}
                accessibilityRole="button"
                accessibilityLabel={canRetryCover ? t('edit.retryCoverUploadA11y') : t('edit.chooseMediaA11y')}
              >
                <Caption color={colors.brand}>{canRetryCover ? t('edit.retryUpload') : t('edit.chooseMedia')}</Caption>
              </AnimatedPressable>
              <AnimatedPressable
                onPress={onDiscardFailedCover}
                style={styles.retryTarget}
                activeOpacity={0.7}
                scaleValue={0.98}
                accessibilityRole="button"
                accessibilityLabel={t('edit.discardCoverUploadA11y')}
              >
                <Caption color={colors.textMuted}>{t('edit.discardFailedUpload')}</Caption>
              </AnimatedPressable>
            </View>
          ) : null}
          {avatarUploadError ? (
            <View style={styles.mediaIssueRow}>
              <Caption color={colors.dangerText} style={styles.mediaIssueText}>
                {avatarUploadError}
              </Caption>
              <AnimatedPressable
                onPress={canRetryAvatar ? onRetryAvatar : onPickAvatar}
                style={styles.retryTarget}
                activeOpacity={0.7}
                scaleValue={0.98}
                accessibilityRole="button"
                accessibilityLabel={canRetryAvatar ? t('edit.retryAvatarUploadA11y') : t('edit.chooseMediaA11y')}
              >
                <Caption color={colors.brand}>{canRetryAvatar ? t('edit.retryUpload') : t('edit.chooseMedia')}</Caption>
              </AnimatedPressable>
              <AnimatedPressable
                onPress={onDiscardFailedAvatar}
                style={styles.retryTarget}
                activeOpacity={0.7}
                scaleValue={0.98}
                accessibilityRole="button"
                accessibilityLabel={t('edit.discardAvatarUploadA11y')}
              >
                <Caption color={colors.textMuted}>{t('edit.discardFailedUpload')}</Caption>
              </AnimatedPressable>
            </View>
          ) : null}
        </View>
      ) : null}
    </>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    coverSection: {
      width: '100%',
    },
    coverTarget: {
      width: '100%',
      height: COVER_HEIGHT,
      position: 'relative',
    },
    coverImage: {
      width: '100%',
      height: '100%',
    },
    coverPlaceholder: {
      width: '100%',
      height: '100%',
      alignItems: 'center',
      justifyContent: 'center',
      gap: Space.xs,
    },
    coverPlaceholderText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
    },
    coverCameraBadge: {
      position: 'absolute',
      right: Space.md,
      bottom: Space.md,
      width: CAMERA_BADGE,
      height: CAMERA_BADGE,
      borderRadius: Radius.full,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.overlay,
    },
    identity: {
      alignItems: 'center',
      paddingHorizontal: Space.md,
      // The parent content column applies `gap: Space.lg` between siblings, so the
      // offset that produces a half-avatar overlap is that gap plus the overlap.
      // Both terms come from the same rungs the block is sized from, so changing
      // the avatar rung moves the seam with it instead of leaving a hand-tuned
      // negative margin behind.
      marginTop: -(AVATAR_OVERLAP + Space.lg),
      paddingBottom: Space.xs,
    },
    avatarTarget: {
      width: AVATAR_SIZE,
      height: AVATAR_SIZE,
      borderRadius: Radius.full,
      borderWidth: Stroke.mediaRing,
      alignItems: 'center',
      justifyContent: 'center',
    },
    cameraBadge: {
      position: 'absolute',
      right: -2,
      bottom: 0,
      width: Control.chromeCompact,
      height: Control.chromeCompact,
      borderRadius: Radius.full,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.brand,
      borderWidth: Stroke.emphasis,
      borderColor: colors.background,
    },
    mediaIssues: {
      paddingHorizontal: Space.md,
      gap: Space.xs,
      marginTop: -Space.md,
    },
    mediaIssueRow: {
      minHeight: Control.hit,
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
    },
    mediaIssueText: {
      flex: 1,
    },
    retryTarget: {
      minWidth: 56,
      minHeight: Control.hit,
      alignItems: 'center',
      justifyContent: 'center',
    },
  });
}
