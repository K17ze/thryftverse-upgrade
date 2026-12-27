import React from 'react';
import {
  View,
  StyleSheet,
} from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, Radius } from '../../theme/designTokens';
import { AnimatedPressable } from '../AnimatedPressable';
import { AppIcon } from '../common/AppIcon';
import { Caption, BodyEmphasis } from '../ui/Text';
import { deriveMessageActions } from '../../utils/messageContextMenuCapabilities';
import type { ActionDef } from '../../utils/messageContextMenuCapabilities';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { BottomSheet } from '../BottomSheet';

export type MessageAction = 'copy' | 'reply' | 'react' | 'forward' | 'pin' | 'save' | 'askAgent' | 'edit' | 'delete' | 'retry' | 'report';

interface MessageContextMenuProps {
  visible: boolean;
  onClose: () => void;
  onAction: (action: MessageAction) => void;
  messageText?: string;
  isOwnMessage?: boolean;
  isFailed?: boolean;
  /** P2-03: Whether the message is still within the edit window. */
  canEdit?: boolean;
  /** Save in chat — caller-gated so in-flight, failed, deleted, and
   *  system messages never offer the action. */
  canSave?: boolean;
  /** Whether the message is currently saved in chat — drives the
   *  "Save in chat" / "Unsave" label. */
  isSaved?: boolean;
  /** Deleted-for-everyone tombstone — suppresses all content actions;
   *  only "Unsave" is offered when the actor has a prior save. */
  isDeleted?: boolean;
  /** Forward gating — only offered when the message payload can be
   *  faithfully re-sent into another conversation. */
  canForward?: boolean;
  /** Pin gating — backed by real endpoints; backend permits group
   *  admins/owners only. Defaults hidden. */
  canPin?: boolean;
  /** Whether the selected message is the current pin — drives the
   *  "Unpin message" label. */
  isPinned?: boolean;
  /** Hides "Ask agent" when the user has turned chat agents off in AI
   *  preferences — the sheet must not offer a path whose agent picker is
   *  suppressed upstream (no dead controls). Defaults to shown. */
  showAskAgent?: boolean;
}

export function MessageContextMenu({
  visible,
  onClose,
  onAction,
  messageText,
  isOwnMessage,
  isFailed,
  canEdit,
  canSave,
  isSaved,
  isDeleted,
  canForward,
  canPin,
  isPinned,
  showAskAgent = true,
}: MessageContextMenuProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('messaging');
  const styles = React.useMemo(() => createStyles(colors), [colors]);

  const actions = React.useMemo<ActionDef[]>(() => {
    const all = deriveMessageActions({
      isOwnMessage: Boolean(isOwnMessage),
      isFailed: Boolean(isFailed),
      messageText,
      canEdit: Boolean(canEdit),
      canSave: Boolean(canSave),
      isSaved: Boolean(isSaved),
      isDeletedMessage: Boolean(isDeleted),
      canForward,
      canPin: Boolean(canPin),
      isPinned: Boolean(isPinned),
    });
    // Chat agents off — drop the "Ask agent" entry so the sheet never offers a
    // path whose agent picker is suppressed upstream.
    return showAskAgent ? all : all.filter((action) => action.id !== 'askAgent');
  }, [messageText, isOwnMessage, isFailed, canEdit, canSave, isSaved, isDeleted, canForward, canPin, isPinned, showAskAgent]);

  const handleAction = (action: MessageAction) => {
    onAction(action);
    onClose();
  };

  return (
    <BottomSheet visible={visible} onDismiss={onClose} snapPoint={0.65} scrollable={false}>
        {/* The sheet is a menu of choices, so it is announced as one — the same
         *  menu/menuitem grammar LookOverflowMenu.tsx:70 and PosterOptionsMenu.tsx:54
         *  use. The shared host already marks the sheet as a modal view
         *  (BottomSheet.tsx:266), which is what drops the sibling backdrop — an
         *  unlabelled dismiss target — from the reading order; the labelled Cancel
         *  row below stays the dismiss control on both platforms.
         *  `onAccessibilityEscape` is the escape affordance
         *  CoOwnPositionActionSheet.tsx:49 exposes. */}
        <View
          style={styles.content}
          accessibilityRole="menu"
          accessibilityLabel={t('messageActions.menu')}
          accessibilityViewIsModal
          onAccessibilityEscape={onClose}
        >
          {messageText ? (
            <View style={styles.previewRow}>
              <Caption color={colors.textSecondary} numberOfLines={2}>
                {messageText}
              </Caption>
            </View>
          ) : null}

          <View style={styles.actionsList}>
            {actions.map((action, index) => (
              <React.Fragment key={action.id}>
                {action.destructive && index > 0 && <View style={styles.destructiveDivider} />}
                <AnimatedPressable
                  style={styles.actionRow}
                  onPress={() => handleAction(action.id)}
                  accessibilityRole="menuitem"
                  accessibilityLabel={t(action.labelKey)}
                  activeOpacity={0.7}
                  scaleValue={0.98}
                  hapticFeedback="light"
                >
                  <AppIcon
                    name={action.icon}
                    size="standard"
                    color={action.destructive ? 'dangerText' : 'textPrimary'}
                    decorative
                  />
                  <BodyEmphasis
                    color={action.destructive ? colors.dangerText : colors.textPrimary}
                    style={styles.actionLabel}
                  >
                    {t(action.labelKey)}
                  </BodyEmphasis>
                </AnimatedPressable>
              </React.Fragment>
            ))}
          </View>

          <AnimatedPressable
            style={styles.cancelBtn}
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel={t('common.cancel')}
            activeOpacity={0.7}
            scaleValue={0.98}
            hapticFeedback="light"
          >
            <BodyEmphasis color={colors.textPrimary}>{t('common.cancel')}</BodyEmphasis>
          </AnimatedPressable>
        </View>
    </BottomSheet>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  content: {
    paddingHorizontal: Space.mdLg,
    paddingBottom: Space.xl + 14,
  },
  previewRow: {
    backgroundColor: colors.surfaceAlt,
    borderRadius: Radius.lg,
    padding: Space.smMd,
    marginBottom: Space.smMd,
  },
  actionsList: {
    backgroundColor: colors.surfaceAlt,
    borderRadius: Radius.lg,
    overflow: 'hidden',
    marginBottom: Space.smMd,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.smMd,
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm + 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  actionLabel: {
    flex: 1,
  },
  cancelBtn: {
    backgroundColor: colors.surfaceAlt,
    borderRadius: Radius.lg,
    paddingVertical: Space.md,
    alignItems: 'center',
  },
  destructiveDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.border,
    marginHorizontal: Space.md,
  },
});
