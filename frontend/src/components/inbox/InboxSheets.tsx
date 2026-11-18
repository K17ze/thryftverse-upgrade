import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme } from '../../theme/ThemeContext';
import { Space, Control, FontFamily } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { RadiusRoleValue } from '../../theme/surfaceRadiusRules';
import { AnimatedPressable } from '../AnimatedPressable';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { ConfirmationSheet } from '../ConfirmationSheet';
import { ActionSheet } from '../sheets';
import type { InboxConfirmSheetState, InboxActionSheetState } from '../../hooks/inbox';

export interface InboxSheetsProps {
  confirmSheet: InboxConfirmSheetState;
  onDismissConfirmSheet: () => void;
  actionSheet: InboxActionSheetState;
  onDismissActionSheet: () => void;
  onMuteConversation: (conversationId: string) => void;
  onPinConversation: (conversationId: string) => void;
  onDeleteConversation: (conversationId: string) => void;
}

export function InboxSheets({
  confirmSheet,
  onDismissConfirmSheet,
  actionSheet,
  onDismissActionSheet,
  onMuteConversation,
  onPinConversation,
  onDeleteConversation,
}: InboxSheetsProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('messaging');
  return (
    <>
      <ConfirmationSheet
        visible={confirmSheet.visible}
        onDismiss={onDismissConfirmSheet}
        title={confirmSheet.title}
        message={confirmSheet.message}
        confirmLabel={confirmSheet.confirmLabel ?? t('common.confirm')}
        variant={confirmSheet.variant ?? 'default'}
        onConfirm={confirmSheet.onConfirm}
      />
      <ActionSheet
        visible={actionSheet.visible}
        onDismiss={onDismissActionSheet}
        snapPoint={0.36}
      >
        <View style={styles.actionSheetBody}>
          <Text style={[styles.actionSheetTitle, { color: colors.textPrimary }]}>
            {t('inbox.conversationSheetTitle')}
          </Text>
          <View style={[styles.actionSheetList, { borderColor: colors.border }]}>
            <AnimatedPressable
              style={styles.actionSheetRow}
              onPress={() => {
                const id = actionSheet.conversationId;
                onDismissActionSheet();
                onMuteConversation(id);
              }}
              activeOpacity={0.7}
              scaleValue={0.98}
              hapticFeedback="light"
              accessibilityRole="button"
              accessibilityLabel={actionSheet.isMuted ? t('inbox.unmuteConversation') : t('inbox.muteConversation')}
            >
              <AppIcon
                decorative
                name={actionSheet.isMuted ? 'notifications-outline' : 'notifications-off-outline'}
                size={Control.icon}
                color="brand"
              />
              <Text style={[styles.actionSheetRowLabel, { color: colors.textPrimary }]}>
                {actionSheet.isMuted ? t('muted.unmute') : t('inbox.mute')}
              </Text>
            </AnimatedPressable>
            <View style={[styles.actionSheetDivider, { backgroundColor: colors.border }]} />
            <AnimatedPressable
              style={styles.actionSheetRow}
              onPress={() => {
                const id = actionSheet.conversationId;
                onDismissActionSheet();
                onPinConversation(id);
              }}
              activeOpacity={0.7}
              scaleValue={0.98}
              hapticFeedback="light"
              accessibilityRole="button"
              accessibilityLabel={actionSheet.isPinned ? t('inbox.unpinConversation') : t('inbox.pinConversation')}
            >
              <AppIcon
                decorative
                name={actionSheet.isPinned ? 'pin-outline' : 'pin'}
                size={Control.icon}
                color="brand"
              />
              <Text style={[styles.actionSheetRowLabel, { color: colors.textPrimary }]}>
                {actionSheet.isPinned ? t('inbox.unpin') : t('inbox.pin')}
              </Text>
            </AnimatedPressable>
            <View style={[styles.actionSheetDivider, { backgroundColor: colors.border }]} />
            <AnimatedPressable
              style={styles.actionSheetRow}
              onPress={() => {
                const id = actionSheet.conversationId;
                onDismissActionSheet();
                onDeleteConversation(id);
              }}
              activeOpacity={0.7}
              scaleValue={0.98}
              hapticFeedback="medium"
              accessibilityRole="button"
              accessibilityLabel={t('inbox.deleteConversation')}
            >
              <AppIcon name="trash-outline" size={Control.icon} color="dangerText" decorative />
              <Text style={[styles.actionSheetRowLabel, { color: colors.dangerText }]}>
                {t('common.delete')}
              </Text>
            </AnimatedPressable>
          </View>
          <AnimatedPressable
            style={[styles.actionSheetCancelBtn, { borderColor: colors.border }]}
            onPress={onDismissActionSheet}
            activeOpacity={0.7}
            scaleValue={0.98}
            hapticFeedback="light"
            accessibilityRole="button"
            accessibilityLabel={t('common.cancel')}
          >
            <Text style={[styles.actionSheetCancelText, { color: colors.textPrimary }]}>
              {t('common.cancel')}
            </Text>
          </AnimatedPressable>
        </View>
      </ActionSheet>
    </>
  );
}

const styles = StyleSheet.create({
  actionSheetBody: {
    gap: Space.md,
    paddingBottom: Space.lg,
  },
  actionSheetTitle: {
    fontSize: TypographyV2.body.size,
    fontFamily: FontFamily.semibold,
    letterSpacing: TypographyV2.body.letterSpacing,
  },
  actionSheetList: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RadiusRoleValue.compactControl,
    overflow: 'hidden',
  },
  actionSheetDivider: {
    height: StyleSheet.hairlineWidth,
  },
  actionSheetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.smMd,
    paddingVertical: Space.smMd,
    paddingHorizontal: Space.md,
    minHeight: Control.row,
  },
  actionSheetRowLabel: {
    fontSize: TypographyV2.body.size,
    fontFamily: FontFamily.semibold,
  },
  actionSheetCancelBtn: {
    borderRadius: RadiusRoleValue.compactControl,
    paddingVertical: Space.md,
    alignItems: 'center',
    marginTop: Space.sm,
    borderWidth: StyleSheet.hairlineWidth,
    minHeight: Control.row,
    justifyContent: 'center',
  },
  actionSheetCancelText: {
    fontSize: TypographyV2.body.size,
    fontFamily: FontFamily.semibold,
  },
});
