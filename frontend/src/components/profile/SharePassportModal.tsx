import React, { useState, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  Pressable,
  Share,
  useWindowDimensions,
} from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, Radius, Stroke, HitSlop, Elevation, ButtonGeometry } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { AnimatedPressable } from '../AnimatedPressable';
import { AppIcon } from '../common/AppIcon';
import { ShareCard } from '../share/ShareCard';
import { buildShopShareUrl } from '../share/shareLinks';
import { useHaptic } from '../../hooks/useHaptic';

interface SharePassportModalProps {
  visible: boolean;
  onClose: () => void;
  username: string;
  displayName: string;
  avatarUri?: string | null;
  ratingAverage?: number | null;
  completedSales?: number;
  verificationTier?: string | null;
  memberSince?: string;
  bio?: string | null;
}

export function SharePassportModal({
  visible,
  onClose,
  username,
  displayName,
  avatarUri,
  ratingAverage,
  completedSales = 0,
  verificationTier,
  bio,
}: SharePassportModalProps) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const { width: SCREEN_WIDTH } = useWindowDimensions();
  const haptic = useHaptic();
  const [copied, setCopied] = useState(false);

  const profileUrl = buildShopShareUrl(username);

  const handleCopyLink = useCallback(async () => {
    haptic.light();
    await Clipboard.setStringAsync(profileUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }, [profileUrl, haptic]);

  const handleShareSystem = useCallback(async () => {
    haptic.light();
    try {
      await Share.share({
        title: `${displayName} (@${username}) on Thryftverse`,
        message: `Check out my profile on Thryftverse: ${profileUrl}`,
        url: profileUrl,
      });
    } catch {
      // User cancelled
    }
  }, [displayName, username, profileUrl, haptic]);

  if (!visible) return null;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
      statusBarTranslucent
    >
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close share modal" />

        <View style={[styles.sheetContent, { width: Math.min(SCREEN_WIDTH - 32, 380) }]}>
          {/* Header */}
          <View style={styles.modalHeader}>
            <Text style={styles.modalHeaderTitle}>Share profile</Text>
            <Pressable
              style={styles.closeBtn}
              onPress={onClose}
              hitSlop={HitSlop.around(Space.xl)}
              accessibilityRole="button"
              accessibilityLabel="Close"
            >
              <AppIcon concept="close" size="md" color="textSecondary" decorative />
            </Pressable>
          </View>

          {/* Identity — shared share card (Depop share-profile parity):
              avatar, name + verified, @handle, rating/sold trust row, and
              the canonical thryftverse.com/@user URL strip. */}
          <ShareCard
            variant="shop"
            username={username}
            displayName={displayName || username}
            avatarUri={avatarUri}
            verified={Boolean(verificationTier)}
            rating={ratingAverage}
            soldCount={completedSales}
          />

          {bio ? (
            <Text style={styles.bio} numberOfLines={2}>
              {bio}
            </Text>
          ) : null}

          {/* Actions */}
          <View style={styles.actionsRow}>
            <AnimatedPressable
              style={[styles.actionBtn, styles.actionBtnSecondary, copied && styles.actionBtnSuccess]}
              onPress={handleCopyLink}
              scaleValue={0.97}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityLabel={copied ? 'Profile link copied' : 'Copy profile link'}
            >
              <AppIcon
                name={copied ? 'checkmark-circle' : 'copy-outline'}
                size="sm"
                color={copied ? 'successText' : 'textPrimary'}
                decorative
              />
              <Text style={[styles.actionBtnSecondaryText, copied && { color: colors.successText }]}>
                {copied ? 'Copied' : 'Copy link'}
              </Text>
            </AnimatedPressable>

            <AnimatedPressable
              style={[styles.actionBtn, styles.actionBtnPrimary]}
              onPress={handleShareSystem}
              scaleValue={0.97}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityLabel="Share profile via device"
            >
              <AppIcon concept="share" size="sm" color="textInverse" decorative />
              <Text style={styles.actionBtnPrimaryText}>Share</Text>
            </AnimatedPressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    backdrop: {
      flex: 1,
      backgroundColor: colors.overlay,
      justifyContent: 'center',
      alignItems: 'center',
      paddingHorizontal: Space.md,
    },
    sheetContent: {
      backgroundColor: colors.surface,
      // Radius.xl — the inset-dialog corner (eBay dialog_rounded_corner_radius).
      borderRadius: Radius.xl,
      borderWidth: Stroke.standard,
      borderColor: colors.border,
      padding: Space.lg,
      // Elevation.modal — the published dialog shadow role.
      ...Elevation.modal,
      shadowColor: colors.overlay,
    },
    modalHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: Space.lg,
    },
    modalHeaderTitle: {
      fontSize: TypographyV2.itemTitle.size,
      fontFamily: TypographyV2.itemTitle.fontFamily,
      color: colors.textPrimary,
    },
    closeBtn: {
      width: Space.xl,
      height: Space.xl,
      borderRadius: Radius.full,
      backgroundColor: colors.surfaceAlt,
      justifyContent: 'center',
      alignItems: 'center',
    },
    bio: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      color: colors.textSecondary,
      lineHeight: TypographyV2.body.lineHeight,
      marginTop: Space.md,
    },
    actionsRow: {
      flexDirection: 'row',
      gap: Space.sm,
      marginTop: Space.lg,
    },
    actionBtn: {
      flex: 1,
      // ButtonGeometry.lg — the shared 48pt / r16 labelled-action grammar.
      minHeight: ButtonGeometry.lg.minHeight,
      borderRadius: ButtonGeometry.lg.radius,
      flexDirection: 'row',
      justifyContent: 'center',
      alignItems: 'center',
      gap: Space.xs,
    },
    actionBtnSecondary: {
      backgroundColor: colors.surfaceAlt,
      borderWidth: Stroke.standard,
      borderColor: colors.border,
    },
    actionBtnSuccess: {
      borderColor: colors.success,
      backgroundColor: colors.surfaceAlt,
    },
    actionBtnSecondaryText: {
      fontSize: TypographyV2.bodyStrong.size,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      color: colors.textPrimary,
    },
    actionBtnPrimary: {
      backgroundColor: colors.brand,
    },
    actionBtnPrimaryText: {
      fontSize: TypographyV2.bodyStrong.size,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      color: colors.textInverse,
    },
  });
}
