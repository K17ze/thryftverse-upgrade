/**
 * GroupInfoHero — group identity header: optional full-width cover banner,
 * overlapping avatar mosaic, name, member count and description.
 *
 * Media is the anchor: when a cover exists it owns the first viewport and
 * the avatar overlaps it; without one the avatar stands alone. Edit badges
 * only render for members with the edit-group-info capability.
 */
import React, { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { AnimatedPressable } from '../AnimatedPressable';
import { CachedImage } from '../CachedImage';
import { AppIcon } from '../common/AppIcon';
import { GroupAvatarMosaic } from '../chat/GroupAvatarMosaic';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import {  FontFamily, Radius, Space, HitSlop, Stroke } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { IconSize } from '../../theme/iconTokens';

export interface GroupInfoHeroMember {
  id: string;
  displayName: string;
  avatar: string | null;
}

export interface GroupInfoHeroProps {
  title: string;
  groupId: string;
  coverPhoto?: string | null;
  avatarUri?: string | null;
  members: GroupInfoHeroMember[];
  memberCount: number;
  agentCount: number;
  description?: string;
  canEdit: boolean;
  onEditCover: () => void;
  onEditAvatar: () => void;
  onEditDescription: () => void;
}

export function GroupInfoHero({
  title,
  groupId,
  coverPhoto,
  avatarUri,
  members,
  memberCount,
  agentCount,
  description,
  canEdit,
  onEditCover,
  onEditAvatar,
  onEditDescription,
}: GroupInfoHeroProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('groups');
  const styles = useMemo(() => createStyles(colors), [colors]);

  return (
    <>
      {coverPhoto ? (
        <View style={styles.heroSection}>
          <View style={styles.coverWrap}>
            <CachedImage
              uri={coverPhoto}
              style={styles.coverImage}
              contentFit="cover"
              downscaleWidth={720}
            />
            {canEdit && (
              <AnimatedPressable
                style={styles.coverEditBadge}
                onPress={onEditCover}
                activeOpacity={0.7}
                scaleValue={0.97}
                hapticFeedback="light"
                accessibilityRole="button"
                accessibilityLabel={t('hero.changeCover')}
              >
                <AppIcon name="camera" size="sm" color="scrimTextPrimary" accessible={false} />
              </AnimatedPressable>
            )}
          </View>
          <View style={styles.heroAvatarOverlap}>
            <View style={[styles.heroAvatarWrap, styles.heroAvatarRing]}>
              <GroupAvatarMosaic
                members={members}
                groupPhoto={avatarUri}
                fallbackInitials={title || 'Group'}
                groupId={groupId}
                size={96}
              />
              {canEdit && (
                <AnimatedPressable
                  style={styles.avatarEditBadge}
                  onPress={onEditAvatar}
                  activeOpacity={0.7}
                  scaleValue={0.97}
                  hapticFeedback="light"
                  accessibilityRole="button"
                  accessibilityLabel={t('hero.changePhoto')}
                >
                  <AppIcon name="camera" variant="filled" size="sm" color="textInverse" accessible={false} />
                </AnimatedPressable>
              )}
            </View>
          </View>
        </View>
      ) : (
        <View style={styles.heroAvatarContainer}>
          <View style={styles.heroAvatarWrap}>
            <GroupAvatarMosaic
              members={members}
              groupPhoto={avatarUri}
              fallbackInitials={title || 'Group'}
              groupId={groupId}
              size={104}
            />
            {canEdit && (
              <AnimatedPressable
                style={styles.avatarEditBadge}
                onPress={onEditAvatar}
                activeOpacity={0.7}
                scaleValue={0.97}
                hapticFeedback="light"
                accessibilityRole="button"
                accessibilityLabel={t('hero.addPhoto')}
              >
                <AppIcon name="camera" variant="filled" size="sm" color="textInverse" accessible={false} />
              </AnimatedPressable>
            )}
          </View>
        </View>
      )}

      <View style={styles.identity}>
        <Text style={styles.groupName} numberOfLines={1}>
          {title || t('info.untitled')}
        </Text>

        <Text style={styles.identityMeta}>
          {t('hero.members', { count: memberCount })}
          {agentCount > 0 ? ` · ${t('hero.agentsConnected', { count: agentCount })}` : ''}
        </Text>

        {description ? (
          <Pressable
            onPress={() => {
              if (canEdit) onEditDescription();
            }}
            style={styles.descriptionWrap}
            accessibilityRole="button"
            accessibilityLabel={t('a11y.description')}
            hitSlop={HitSlop.around(IconSize.xs)}
          >
            <Text style={styles.descriptionText} numberOfLines={3}>
              {description}
            </Text>
            {canEdit && (
              <AppIcon name="pencil-outline" size="xs" color="textMuted" style={styles.descPencil} accessible={false} />
            )}
          </Pressable>
        ) : canEdit ? (
          <Pressable
            onPress={onEditDescription}
            style={styles.addDescriptionPill}
            accessibilityRole="button"
            accessibilityLabel={t('hero.addDescription')}
            hitSlop={HitSlop.around(IconSize.xs)}
          >
            <AppIcon name="plus" size="xs" color="brand" accessible={false} />
            <Text style={styles.addDescriptionText}>{t('hero.addDescription')}</Text>
          </Pressable>
        ) : null}
      </View>
    </>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    coverWrap: {
      width: '100%',
      height: 200,
      position: 'relative',
    },
    coverImage: {
      width: '100%',
      height: '100%',
    },
    heroSection: {
      position: 'relative',
    },
    heroAvatarOverlap: {
      alignItems: 'center',
      marginTop: -Space.xxl,
      marginBottom: Space.xs,
    },
    heroAvatarContainer: {
      alignItems: 'center',
      justifyContent: 'center',
      paddingTop: Space.lg,
      paddingBottom: Space.xs,
    },
    heroAvatarWrap: {
      position: 'relative',
    },
    // Background-coloured ring so the avatar reads as layered on top of the
    // cover — the same overlap treatment the edit-group screen uses.
    heroAvatarRing: {
      borderRadius: Radius.full,
      borderWidth: Stroke.mediaRing,
      borderColor: colors.background,
    },
    avatarEditBadge: {
      position: 'absolute',
      bottom: 2,
      right: 2,
      width: 30,
      height: 30,
      borderRadius: Radius.full,
      backgroundColor: colors.brand,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: Stroke.mediaRing,
      borderColor: colors.background,
    },
    coverEditBadge: {
      position: 'absolute',
      bottom: Space.smPlus,
      right: Space.md,
      width: 36,
      height: 36,
      borderRadius: Radius.full,
      backgroundColor: colors.overlay,
      alignItems: 'center',
      justifyContent: 'center',
    },
    identity: {
      alignItems: 'center',
      paddingHorizontal: Space.md,
      gap: Space.xs,
    },
    groupName: {
      maxWidth: '90%',
      color: colors.textPrimary,
      fontFamily: FontFamily.bold,
      fontSize: TypographyV2.screenTitle.size,
      lineHeight: TypographyV2.screenTitle.lineHeight,
      textAlign: 'center',
    },
    identityMeta: {
      color: colors.textSecondary,
      fontFamily: FontFamily.medium,
      fontSize: TypographyV2.body.size,
    },
    descriptionWrap: {
      maxWidth: '85%',
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      marginTop: Space.xs,
      gap: Space.xs,
    },
    descriptionText: {
      color: colors.textSecondary,
      fontFamily: FontFamily.regular,
      fontSize: TypographyV2.metaCopy.size,
      textAlign: 'center',
      lineHeight: TypographyV2.metaCopy.lineHeight,
    },
    descPencil: {
      marginLeft: Space.xxs,
    },
    addDescriptionPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs,
      paddingHorizontal: Space.sm,
      paddingVertical: Space.xs,
      borderRadius: Radius.full,
      backgroundColor: colors.brandSubtle,
      marginTop: Space.xs,
    },
    addDescriptionText: {
      color: colors.brand,
      fontFamily: FontFamily.medium,
      fontSize: TypographyV2.meta.size,
    },
  });
}
