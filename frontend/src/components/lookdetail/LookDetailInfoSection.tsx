import React, { useMemo } from 'react';
import { View, Text, StyleSheet, Pressable, ActivityIndicator } from 'react-native';
import { CachedImage } from '../CachedImage';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, Radius } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { AnimatedPressable } from '../AnimatedPressable';
import { ExpandableCaption } from '../look/ExpandableCaption';
import type { LookApiItem } from '../../services/looksApi';
import { useAppTranslation } from '../../i18n/useAppTranslation';

export interface LookDetailInfoSectionProps {
  look: LookApiItem;
  captionText: string;
  creatorHandle: string;
  followerCount: number | undefined;
  isOwner: boolean;
  isFollowing: boolean;
  followBusy: boolean;
  onCreatorPress: () => void;
  onFollow: () => void;
  /** Repost-attribution tap — opens the source creator's profile. */
  onSourceCreatorPress: (creatorId: string) => void;
}

/**
 * Info — expandable caption, repost attribution, creator row with follow.
 * Lives below the media so it never covers the creator's composition.
 * No "Look" eyebrow — the media is the label.
 */
function LookDetailInfoSectionImpl({
  look,
  captionText,
  creatorHandle,
  followerCount,
  isOwner,
  isFollowing,
  followBusy,
  onCreatorPress,
  onFollow,
  onSourceCreatorPress,
}: LookDetailInfoSectionProps) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { t } = useAppTranslation('looks');

  const sourceCreatorHandle = look.sourceLook?.creatorUsername ?? t('detail.unknownCreator');
  const creatorMeta = `${t('detail.piecesTagged', { count: look.tags.length })}${
    typeof followerCount === 'number' ? ` · ${t('detail.followers', { count: followerCount })}` : ''
  }`;

  return (
    <View style={styles.infoSection}>
      {captionText ? (
        <ExpandableCaption text={captionText} />
      ) : null}

      {/* Repost attribution — when this look is a repost, show a quiet
          "Reposted from @creator" line with a link to the source creator.
          No decorative chrome; the attribution is the signal. */}
      {look.sourceLookId && look.sourceLook && (
        <Pressable
          style={styles.repostAttribution}
          onPress={() => look.sourceLook && onSourceCreatorPress(look.sourceLook.creatorId)}
          accessibilityRole="link"
          accessibilityLabel={t('detail.repostedFrom', { handle: sourceCreatorHandle })}
        >
          <AppIcon name="repeat-outline" size={IconSize.xs} color="textMuted" accessible={false} />
          <Text style={styles.repostAttributionText}>
            {t('detail.repostedFrom', { handle: sourceCreatorHandle })}
          </Text>
        </Pressable>
      )}

      <Pressable
        style={styles.creatorRow}
        onPress={onCreatorPress}
        accessibilityRole="button"
        accessibilityLabel={t('detail.profileA11y', { name: `@${creatorHandle}` })}
      >
        <View style={styles.creatorAvatar}>
          {look.creator.avatar ? (
            <CachedImage
              uri={look.creator.avatar}
              style={styles.creatorAvatarImg}
              contentFit="cover"
              downscaleWidth={Space.xl + Space.sm}
              accessible={false}
            />
          ) : (
            <AppIcon name="person-circle" size={IconSize.xl} color="textMuted" accessible={false} />
          )}
        </View>
        <View style={styles.creatorInfo}>
          <Text style={styles.creatorName}>@{creatorHandle}</Text>
          <Text style={styles.creatorMeta}>
            {creatorMeta}
          </Text>
        </View>
        {!isOwner && (
          <AnimatedPressable
            style={[styles.followBtn, isFollowing && styles.followBtnActive]}
            onPress={onFollow}
            activeOpacity={0.85}
            disabled={followBusy}
            accessibilityRole="button"
            accessibilityLabel={isFollowing ? t('detail.unfollowCreator') : t('detail.followCreator')}
            accessibilityState={{ selected: isFollowing }}
          >
            {followBusy ? (
              <ActivityIndicator size="small" color={isFollowing ? colors.textPrimary : colors.textInverse} />
            ) : (
              <Text style={[styles.followBtnText, isFollowing && styles.followBtnTextActive]}>
                {isFollowing ? t('detail.following') : t('detail.follow')}
              </Text>
            )}
          </AnimatedPressable>
        )}
      </Pressable>
    </View>
  );
}

export const LookDetailInfoSection = React.memo(LookDetailInfoSectionImpl);

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    // ── Info section ──
    infoSection: {
      paddingHorizontal: Space.md,
      paddingTop: Space.lg,
      gap: Space.sm },
    repostAttribution: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs,
      paddingVertical: Space.xs },
    repostAttributionText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textMuted },
    creatorRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
      marginTop: Space.xs / 2 },
    creatorAvatar: {
      width: Space.xl + Space.sm,
      height: Space.xl + Space.sm,
      borderRadius: Radius.xxl,
      backgroundColor: colors.surfaceAlt,
      alignItems: 'center',
      justifyContent: 'center',
      overflow: 'hidden' },
    creatorAvatarImg: { width: Space.xl + Space.sm, height: Space.xl + Space.sm, borderRadius: Radius.xxl },
    creatorInfo: { flex: 1, gap: Space.xs - 2 },
    creatorName: {
      fontSize: TypographyV2.bodyStrong.size,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      color: colors.textPrimary },
    creatorMeta: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textMuted },
    followBtn: {
      paddingHorizontal: Space.md,
      paddingVertical: Space.sm - 2,
      borderRadius: Radius.full,
      backgroundColor: colors.brand },
    followBtnActive: {
      backgroundColor: colors.surfaceAlt },
    followBtnText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textInverse },
    followBtnTextActive: {
      color: colors.textPrimary } });
}
