import React from 'react';
import {
  View,
  Text,
  StyleSheet } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Reanimated, {
  useAnimatedStyle,
  interpolate,
  Extrapolation } from 'react-native-reanimated';
import type { SharedValue } from 'react-native-reanimated';
import { AnimatedPressable } from '../AnimatedPressable';
import { FlagshipProfileMedia } from '../flagship';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, FontFamily, Control, Scrim, Elevation } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { RadiusRoleValue } from '../../theme/surfaceRadiusRules';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { isVideoUri } from '../../utils/media';
import type { ProfileMediaState } from '../../hooks/useProfileMediaUpload';
import { COVER_HEIGHT } from '../../hooks/myprofile';

export interface ProfileHeaderHeroProps {
  coverMedia: string;
  coverState: ProfileMediaState;
  avatarState: ProfileMediaState;
  insetsTop: number;
  scrollY: SharedValue<number>;
  username: string;
  onSettings: () => void;
  onShare: () => void;
}

/**
 * Cover/header region — full-width cover media, floating personalisation
 * controls (settings, share), upload progress passthrough, and the collapsed
 * scroll header. Cover editing lives in Edit Profile; this surface is
 * display-only. Extracted from MyProfileScreen.
 */
export function ProfileHeaderHero({
  coverMedia,
  coverState,
  avatarState,
  insetsTop,
  scrollY,
  username,
  onSettings,
  onShare }: ProfileHeaderHeroProps) {
  const { colors } = useAppTheme();
  const { t: tt } = useAppTranslation('myProfile');
  const styles = React.useMemo(() => createStyles(colors), [colors]);

  // The cover carries the profile photograph, and the parallax here moves that
  // photograph at a different rate from the list under it while scaling it from
  // 1.25 down to 1. That is the movement most likely to be uncomfortable, and it
  // is exactly what the OS "Reduce motion / Remove animations" setting asks for.
  // Under that setting the cover stays where it is: no drift, no scale. The
  // controls still leave the cover at the same scroll position they leave it at
  // now, because that is a legibility decision and not decoration.
  const reducedMotion = useReducedMotion();

  const coverStyle = useAnimatedStyle(() => {
    if (reducedMotion) return {};
    const translateY = interpolate(
      scrollY.value,
      [-100, 0, COVER_HEIGHT],
      [-50, 0, -COVER_HEIGHT],
      Extrapolation.CLAMP
    );
    const scale = interpolate(scrollY.value, [-100, 0], [1.25, 1], Extrapolation.CLAMP);
    return { transform: [{ translateY }, { scale }] };
  });

  const coverActionStyle = useAnimatedStyle(() => {
    if (reducedMotion) return {};
    return {
      transform: [
        {
          translateY: interpolate(
            scrollY.value,
            [0, COVER_HEIGHT],
            [0, -COVER_HEIGHT],
            Extrapolation.CLAMP
          ) },
      ] };
  });

  const topUtilityStyle = useAnimatedStyle(() => {
    if (reducedMotion) {
      return { opacity: scrollY.value < 80 ? 1 : 0 };
    }
    const opacity = interpolate(scrollY.value, [0, 80], [1, 0], Extrapolation.CLAMP);
    const translateY = interpolate(scrollY.value, [0, 80], [0, -8], Extrapolation.CLAMP);
    return {
      opacity,
      transform: [{ translateY }] };
  });

  const headerOpacityStyle = useAnimatedStyle(() => {
    if (reducedMotion) {
      return { opacity: scrollY.value >= COVER_HEIGHT - 66 ? 1 : 0 };
    }
    const opacity = interpolate(
      scrollY.value,
      [COVER_HEIGHT - 88, COVER_HEIGHT - 44],
      [0, 1],
      Extrapolation.CLAMP
    );
    return { opacity };
  });

  return (
    <>
      {/* ── 1. FULL-WIDTH COVER ── */}
      <Reanimated.View style={[styles.coverWrap, coverStyle]}>
        <FlagshipProfileMedia
          coverUri={coverMedia}
          coverVideoUri={isVideoUri(coverMedia) ? coverMedia : undefined}
          isSelf
          coverOnly
          coverHeight={COVER_HEIGHT}
          isUploadingCover={coverState.status === 'uploading'}
          isUploadingAvatar={avatarState.status === 'uploading'}
          coverUploadProgress={coverState.progress}
          avatarUploadProgress={avatarState.progress}
          style={{ width: '100%' }}
        />
        {/* Top gradient fade — `Scrim.top` is the purpose-built edge scrim
            for floating glyph chrome over media (shared with ProfileHero). */}
        <LinearGradient
          colors={Scrim.top.colors}
          locations={Scrim.top.locations}
          style={styles.coverTopFade}
          pointerEvents="none"
        />
        {/* Subtle bottom fade around the avatar seam — no hard dark strip.
            Lighter than every named Scrim stop; decorative softening only. */}
        <LinearGradient
          colors={['transparent', 'rgba(0,0,0,0.10)']}
          style={styles.coverBottomFade}
          pointerEvents="none"
        />
      </Reanimated.View>

      {/* ── 2. FLOATING PERSONALISATION, SHARE AND SETTINGS ── */}
      <Reanimated.View pointerEvents="box-none" style={[styles.coverActionLayer, coverActionStyle]}>
        <Reanimated.View style={[styles.topUtilityRow, { top: Math.max(insetsTop + Space.xsSm, Space.smMd) }, topUtilityStyle]}>
          <AnimatedPressable
            style={styles.topUtilityIconBtn}
            onPress={onSettings}
            accessibilityLabel={tt('accessibility.openSettings')}
            accessibilityRole="button"
            accessibilityHint={tt('accessibility.openSettingsHint')}
          >
            <View style={styles.topUtilityVisible}>
              <AppIcon concept="settings" size="standard" color="scrimTextPrimary" decorative />
            </View>
          </AnimatedPressable>

          <View style={styles.topUtilityRight}>
            <AnimatedPressable
              style={styles.topUtilityIconBtn}
              onPress={onShare}
              accessibilityLabel={tt('accessibility.shareProfile')}
              accessibilityRole="button"
              accessibilityHint={tt('accessibility.shareProfileHint')}
            >
              <View style={styles.topUtilityVisible}>
                <AppIcon concept="share" size="compact" color="scrimTextPrimary" decorative />
              </View>
            </AnimatedPressable>
          </View>
        </Reanimated.View>
      </Reanimated.View>

      {/* ── COLLAPSED SCROLL HEADER ── */}
      <Reanimated.View style={[styles.floatingHeader, { paddingTop: insetsTop }, headerOpacityStyle]} pointerEvents="none">
        <View style={{ flex: 1 }} />
        <Text style={styles.floatingHeaderTitle} numberOfLines={1} ellipsizeMode="tail">{username}</Text>
        <View style={{ flex: 1 }} />
      </Reanimated.View>
    </>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    // Cover
    coverWrap: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      height: COVER_HEIGHT,
      zIndex: 0,
      overflow: 'hidden',
      backgroundColor: colors.surfaceAlt },
    // Cover gradient fades — match the public ProfileHero treatment for control
    // contrast and a premium authored cover. Top fade improves floating button
    // legibility; bottom fade softens the avatar seam.
    coverTopFade: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      height: Space.xlXxl * 2 },
    coverBottomFade: {
      position: 'absolute',
      bottom: 0,
      left: 0,
      right: 0,
      height: Space.xlXxl },
    coverActionLayer: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      height: COVER_HEIGHT,
      zIndex: 8 },
    topUtilityRow: {
      position: 'absolute',
      left: Space.smMd,
      right: Space.smMd,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between' },
    topUtilityRight: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs },
    topUtilityIconBtn: {
      width: Control.hit,
      height: Control.hit,
      alignItems: 'center',
      justifyContent: 'center' },
    // The chrome plate a 44pt glyph box draws — `Control.chrome` (36pt) is
    // the published size for a contained control's visible background.
    topUtilityVisible: {
      width: Control.chrome,
      height: Control.chrome,
      borderRadius: RadiusRoleValue.elevatedPanel,
      borderWidth: StyleSheet.hairlineWidth,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.overlay,
      borderColor: colors.scrimTextTertiary },
    // Collapsed header
    floatingHeader: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      zIndex: 50,
      flexDirection: 'row',
      alignItems: 'center',
      paddingBottom: Space.md,
      borderBottomWidth: StyleSheet.hairlineWidth,
      backgroundColor: colors.background,
      borderBottomColor: colors.border,
      ...Elevation.floating },
    floatingHeaderTitle: {
      fontSize: TypographyV2.sectionTitle.size,
      fontFamily: FontFamily.semibold,
      letterSpacing: TypographyV2.sectionTitle.letterSpacing,
      color: colors.textPrimary } });
}
