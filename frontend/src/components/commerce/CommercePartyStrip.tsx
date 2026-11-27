import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { LetterSpacing, Radius, Space, Typography, AvatarSize } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { CachedImage } from '../CachedImage';
import { AnimatedPressable } from '../AnimatedPressable';
import { PressPresets } from '../../hooks/usePremiumPressFeedback';

export interface PartyStripData {
  id: string;
  username: string;
  displayName?: string;
  avatar?: string | null;
  location?: string | null;
  sellerAccountVerified?: boolean;
  issuerIdentityVerified?: boolean;
  roleLabel: string;
  badges?: string[];
}

export interface PartyFact {
  label: string;
  value: string;
}

export interface CommercePartyStripProps {
  party: PartyStripData;
  onOpenProfile: () => void;
  onMessage?: () => void;
  onFollow?: () => void;
  isFollowing?: boolean;
  messageLabel?: string;
  followLabel?: string;
  followingLabel?: string;
  showFollow?: boolean;
  facts?: PartyFact[];
}

export function CommercePartyStrip({
  party,
  onOpenProfile,
  onMessage,
  onFollow,
  isFollowing = false,
  messageLabel = 'Message',
  followLabel = 'Follow',
  followingLabel = 'Following',
  showFollow = false,
  facts = [] }: CommercePartyStripProps) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const showSellerVerified = party.sellerAccountVerified === true;
  const showIssuerVerified = party.issuerIdentityVerified === true;

  return (
    <View style={styles.container}>
      <Text style={styles.sectionTitle}>{party.roleLabel}</Text>

      <View style={styles.headerRow}>
        <AnimatedPressable
          style={styles.profileRow}
          onPress={onOpenProfile}
          scaleValue={0.985}
          activeOpacity={0.85}
          accessibilityLabel={`View ${party.username} profile`}
          accessibilityRole="button"
        >
          <View style={styles.avatarWrap}>
            {party.avatar ? (
              <CachedImage
                uri={party.avatar}
                style={styles.avatar}
                containerStyle={{ width: 48, height: 48, borderRadius: Radius.xxl }}
                contentFit="cover"
              />
            ) : (
              <View style={styles.avatarFallback}>
                <Text style={styles.avatarFallbackText}>
                  {(party.username ?? 'S').charAt(0).toUpperCase()}
                </Text>
              </View>
            )}
          </View>

          <View style={styles.profileInfo}>
            <View style={styles.nameRow}>
              <Text style={styles.username} numberOfLines={1}>
                {party.displayName ?? party.username}
              </Text>
              {showSellerVerified && (
                <AppIcon name="protection" variant="filled" size="sm" color="successText" decorative />
              )}
              {showIssuerVerified && (
                <AppIcon name="protection" variant="filled" size="sm" color="successText" decorative />
              )}
            </View>
            {party.location ? (
              <Text style={styles.location} numberOfLines={1}>
                {party.location}
              </Text>
            ) : null}
            {party.badges && party.badges.length > 0 ? (
              <View style={styles.badgeRow}>
                {party.badges.slice(0, 3).map((badge) => (
                  <View key={badge} style={styles.badge}>
                    <Text style={styles.badgeText}>{badge}</Text>
                  </View>
                ))}
              </View>
            ) : null}
          </View>
        </AnimatedPressable>

        <View style={styles.actionRow}>
          {showFollow && onFollow && (
            <AnimatedPressable
              style={[styles.followBtn, isFollowing && styles.followingBtn]}
              onPress={onFollow}
              scaleValue={0.985}
              activeOpacity={0.85}
              accessibilityLabel={isFollowing ? `Unfollow ${party.username}` : `Follow ${party.username}`}
              accessibilityRole="button"
              accessibilityState={{ selected: isFollowing }}
            >
              <Text style={[styles.followText, isFollowing && styles.followingText]}>
                {isFollowing ? followingLabel : followLabel}
              </Text>
            </AnimatedPressable>
          )}
          {onMessage && (
            <AnimatedPressable
              style={styles.messageBtn}
              onPress={onMessage}
              scaleValue={0.985}
              activeOpacity={0.85}
              accessibilityLabel={`${messageLabel} ${party.username}`}
              accessibilityRole="button"
            >
              <AppIcon concept="chat" size="sm" color="textPrimary" decorative />
              <Text style={styles.messageText}>{messageLabel}</Text>
            </AnimatedPressable>
          )}
        </View>
      </View>

      {facts.length > 0 && (
        <View style={styles.factsRow}>
          {facts.map((fact, i) => (
            <React.Fragment key={fact.label}>
              {i > 0 && <Text style={styles.factsSeparator}>·</Text>}
              <Text style={styles.factItem}>
                <Text style={styles.factLabel}>{fact.label}: </Text>
                <Text style={styles.factValue}>{fact.value}</Text>
              </Text>
            </React.Fragment>
          ))}
        </View>
      )}
    </View>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  container: {
    marginTop: Space.sm,
    marginHorizontal: Space.md,
    paddingVertical: Space.sm,
    paddingHorizontal: Space.xs },
  sectionTitle: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textSecondary,
    marginBottom: Space.sm,
    letterSpacing: LetterSpacing.caps,
    textTransform: 'uppercase' },
  headerRow: {
    flexDirection: 'column',
    gap: Space.sm },
  profileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md },
  avatarWrap: {
    flexShrink: 0 },
  avatar: {
    width: AvatarSize.thread,
    height: AvatarSize.thread,
    borderRadius: Radius.xxl },
  avatarFallback: {
    width: AvatarSize.thread,
    height: AvatarSize.thread,
    borderRadius: Radius.xxl,
    backgroundColor: colors.surfaceAlt,
    alignItems: 'center',
    justifyContent: 'center' },
  avatarFallbackText: {
    fontSize: TypographyV2.priceList.size,
    fontFamily: TypographyV2.priceList.fontFamily,
    color: colors.textSecondary },
  profileInfo: {
    flex: 1 },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs },
  username: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    color: colors.textPrimary },
  location: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textMuted,
    marginTop: Space.xxs },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Space.xs,
    marginTop: Space.xs },
  badge: {
    paddingHorizontal: Space.sm,
    paddingVertical: Space.xxs,
    backgroundColor: colors.surfaceAlt,
    borderRadius: Radius.sm },
  badgeText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textSecondary },
  actionRow: {
    flexDirection: 'row',
    gap: Space.sm },
  followBtn: {
    flex: 1,
    paddingVertical: Space.smMd,
    backgroundColor: colors.brand,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center' },
  followingBtn: {
    backgroundColor: colors.surfaceAlt },
  followText: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textInverse },
  followingText: {
    color: colors.textPrimary },
  messageBtn: {
    flex: 1,
    flexDirection: 'row',
    paddingVertical: Space.smMd,
    backgroundColor: colors.surfaceAlt,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.xs },
  messageText: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textPrimary },
  factsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    marginTop: Space.sm,
    gap: Space.xsSm },
  factItem: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textSecondary },
  factLabel: {
    fontFamily: Typography.family.regular,
    color: colors.textMuted },
  factValue: {
    fontFamily: Typography.family.semibold,
    color: colors.textPrimary },
  factsSeparator: {
    fontSize: TypographyV2.meta.size,
    color: colors.textMuted } });
