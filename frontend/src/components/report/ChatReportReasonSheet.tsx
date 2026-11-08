/**
 * ChatReportReasonSheet — choose why a chat message is being reported.
 *
 * A report filed without a reason is a report the safety pipeline cannot act
 * on: severity class, illegal-content basis, the minor-safety flag and the SLA
 * class are all read from the reason code. Every chat surface used to file
 * 'other', which is severity 1, so a hate-speech report (severity 3, illegal
 * content) and a minor-safety report (severity 4, an offence involving a
 * child) were filed identically and could never reach an elevated queue or the
 * automatic reach limit no matter how serious they were.
 *
 * Choosing a reason is the whole interaction: there is no second confirm step,
 * because the reason is the confirmation. Rows carry the report flow's existing
 * catalogue copy in the catalogue's order, on the app's BottomSheet engine, and
 * the options scroll under a fixed title so eight reasons do not compress into
 * half-height rows.
 */
import React, { useCallback, useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { BottomSheet, type BottomSheetVariant } from '../BottomSheet';
import { AnimatedPressable } from '../AnimatedPressable';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Control, Space } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { CHAT_REPORT_REASONS, type ChatReportReason } from '../../utils/reportLogic';

export interface ChatReportReasonSheetProps {
  visible: boolean;
  /**
   * The title in the words of the surface that opened it. Reporting a message
   * from a live stream and from a DM is the same action with the same
   * consequences, but it is not the same surface, and the sheet does not invent
   * a third voice for it.
   */
  title: string;
  /** Choosing a reason files the report. */
  onChoose: (reason: ChatReportReason) => void;
  onDismiss: () => void;
  /** 'inspector' keeps the underlying media visible — a live stage is media. */
  variant?: BottomSheetVariant;
  /** The row that opened the sheet, so screen-reader focus returns to it. */
  triggerRef?: React.RefObject<View>;
}

export function ChatReportReasonSheet({
  visible,
  title,
  onChoose,
  onDismiss,
  variant = 'system',
  triggerRef,
}: ChatReportReasonSheetProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('report');
  const styles = useMemo(() => createStyles(colors), [colors]);

  const rows = CHAT_REPORT_REASONS;
  const choose = useCallback((reason: ChatReportReason) => onChoose(reason), [onChoose]);
  const cancelLabel = t('common:buttons.cancel');

  return (
    <BottomSheet
      visible={visible}
      onDismiss={onDismiss}
      variant={variant}
      snapPoint={0.6}
      triggerRef={triggerRef}
      header={
        <View style={styles.header}>
          <Text style={styles.title}>{title}</Text>
        </View>
      }
      footer={
        <AnimatedPressable
          style={styles.cancelRow}
          onPress={onDismiss}
          activeOpacity={0.72}
          scaleValue={0.985}
          accessibilityRole="button"
          accessibilityLabel={cancelLabel}
        >
          <Text style={[styles.cancelText, { color: colors.textMuted }]}>{cancelLabel}</Text>
        </AnimatedPressable>
      }
    >
      {rows.map((reason, index) => (
        <AnimatedPressable
          key={reason.key}
          style={[styles.reasonRow, index < rows.length - 1 && styles.reasonSeparator]}
          onPress={() => choose(reason.key)}
          activeOpacity={0.68}
          scaleValue={0.985}
          hapticFeedback="selection"
          accessibilityRole="button"
          accessibilityLabel={t(reason.labelKey)}
          accessibilityHint={t(reason.descKey)}
        >
          <AppIcon name={reason.icon} size="md" color="textMuted" accessible={false} />
          <View style={styles.reasonCopy}>
            <Text style={styles.reasonLabel}>{t(reason.labelKey)}</Text>
            <Text style={styles.reasonDescription}>{t(reason.descKey)}</Text>
          </View>
        </AnimatedPressable>
      ))}
    </BottomSheet>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    // Fixed title region above the scrolling options.
    header: {
      paddingHorizontal: Space.lg,
      paddingTop: Space.sm,
      paddingBottom: Space.xs,
    },
    title: {
      ...TypographyV2.sectionTitle,
      color: colors.textPrimary,
    },
    // Flat canvas with hairline separators: the reason is the content, so the
    // rows carry no fills and no cards.
    reasonRow: {
      minHeight: Control.row,
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.md,
      paddingHorizontal: Space.lg,
      paddingVertical: Space.sm,
    },
    reasonSeparator: {
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
    },
    reasonCopy: {
      flex: 1,
    },
    reasonLabel: {
      ...TypographyV2.itemTitle,
      color: colors.textPrimary,
    },
    reasonDescription: {
      ...TypographyV2.meta,
      color: colors.textMuted,
      marginTop: Space.xxs,
    },
    cancelRow: {
      minHeight: Control.row,
      alignItems: 'center',
      justifyContent: 'center',
    },
    cancelText: {
      ...TypographyV2.bodyStrong,
    },
  });
}
