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
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, Radius, Stroke, Control, HitSlop } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { AnimatedPressable } from '../AnimatedPressable';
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
              hitSlop={{ top: HitSlop.around(20), bottom: HitSlop.around(20), left: 8, right: 8 }}
              accessibilityRole="button"
              accessibilityLabel="Close"
            >
              <Ionicons name="close" size={20} color={colors.textSecondary} />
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
              <Ionicons
                name={copied ? 'checkmark-circle' : 'copy-outline'}
                size={16}
                color={copied ? colors.successText : colors.textPrimary}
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
              <Ionicons name="share-outline" size={16} color={colors.textInverse} />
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
      borderRadius: Radius.xxl,
      borderWidth: Stroke.standard,
      borderColor: colors.border,
      padding: Space.lg,
      shadowColor: colors.overlay,
      shadowOffset: { width: 0, height: 16 },
      shadowOpacity: 0.35,
      shadowRadius: 28,
      elevation: 20,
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
      borderRadius: Radius.xl,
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
      minHeight: Control.row,
      borderRadius: Radius.lg,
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
