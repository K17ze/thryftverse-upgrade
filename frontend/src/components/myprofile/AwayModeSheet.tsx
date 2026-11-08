import React from 'react';
import {
  View,
  Text,
  TextInput,
  Pressable,
  StyleSheet } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { FontFamily, Space, Radius, Control, LetterSpacing, Typography } from '../../theme/designTokens';
import { DENSITY_CONFIGS } from '../../theme/density';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { BottomSheet } from '../BottomSheet';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { PremiumToggle } from '../PremiumToggle';
import { AppDatePicker } from '../primitives/AppDatePicker';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { formatShortDate, parseServerDate } from '../../utils/dateFormat';
import { isSellerAwayNow } from './awayMode';

/** Mirrors the backend bound on `users.away_message`
 *  (PATCH /users/me/preferences: z.string().max(500)). */
export const AWAY_MESSAGE_MAX_LENGTH = 500;

export interface AwayModeSheetProps {
  visible: boolean;
  onDismiss: () => void;
  /** Raw stored flag — server-canonical state from
   *  GET /users/me/preferences (effective-away is derived from it). */
  holidayMode: boolean;
  /** Seller-declared return instant (ISO-8601), or null. */
  holidayModeUntil: string | null;
  /** Seller-authored note shown to buyers while away, or null. */
  awayMessage: string | null;
  /** Persists the flag via the account-preferences write path
   *  (optimistic update + rollback on failure). */
  onToggle: (on: boolean) => void;
  /** Persists a new return instant (ISO-8601). The backend rejects past
   *  dates and clears the stored date when holiday mode turns off. */
  onChangeReturnDate: (iso: string | null) => void;
  /** Persists the away message; null clears it. */
  onSaveAwayMessage: (message: string | null) => void;
  /** Routes to the full privacy-settings surface. */
  onOpenSettings: () => void;
}

/**
 * Away-mode management sheet — opened from the AwayModeBanner on the
 * owner's profile. Lets the seller resume the shop, adjust the declared
 * return date and author the buyer-facing away message without leaving
 * the profile surface. All writes go through the same account-preferences
 * contract the privacy-settings toggle uses — nothing is persisted locally
 * only.
 *
 * The "What buyers see" block mirrors the real buyer banner copy
 * (components/userprofile/UserProfileHeader) so the preview can never drift
 * into a fabricated promise.
 */
export function AwayModeSheet({
  visible,
  onDismiss,
  holidayMode,
  holidayModeUntil,
  awayMessage,
  onToggle,
  onChangeReturnDate,
  onSaveAwayMessage,
  onOpenSettings,
}: AwayModeSheetProps) {
  const { colors } = useAppTheme();
  const { t: tt } = useAppTranslation('myProfile');
  const styles = React.useMemo(() => createStyles(colors), [colors]);

  const awayActive = isSellerAwayNow(holidayMode, holidayModeUntil);
  // Flag still on but the published return date already passed — the
  // backend expires the pause at read time, so buyers already see the shop
  // live. The sheet owns the honest explanation and the path to clear it.
  const ended = holidayMode === true && !awayActive;

  // Return-date wheel draft — display-only until the seller picks a date;
  // initialised from the stored return date, otherwise a week out so the
  // wheel opens somewhere sensible. Nothing is persisted before the pick.
  const [dateDraft, setDateDraft] = React.useState<Date>(() => {
    const stored = parseServerDate(holidayModeUntil);
    return stored ?? new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  });
  // Away-message draft — committed on blur/submit and when the sheet
  // closes, so a typed note is never silently dropped nor written before
  // the seller finishes editing.
  const [messageDraft, setMessageDraft] = React.useState(awayMessage ?? '');

  const commitMessage = React.useCallback(() => {
    const trimmed = messageDraft.trim();
    const stored = (awayMessage ?? '').trim();
    if (trimmed !== stored) {
      onSaveAwayMessage(trimmed === '' ? null : trimmed);
    }
  }, [messageDraft, awayMessage, onSaveAwayMessage]);
  const commitRef = React.useRef(commitMessage);
  commitRef.current = commitMessage;

  const prevVisible = React.useRef(visible);
  React.useEffect(() => {
    if (visible && !prevVisible.current) {
      // Opening — reset drafts to the latest store state so the sheet
      // always reflects server truth, not a stale editing session.
      setMessageDraft(awayMessage ?? '');
      setDateDraft(
        parseServerDate(holidayModeUntil)
          ?? new Date(Date.now() + 7 * 24 * 60 * 60 * 1000));
    } else if (!visible && prevVisible.current) {
      // Closing — commit any uncommitted message draft.
      commitRef.current();
    }
    prevVisible.current = visible;
  }, [visible, awayMessage, holidayModeUntil]);

  const statusLine = awayActive
    ? holidayModeUntil
      ? tt('holiday.sheet.statusPausedUntil', { date: formatShortDate(holidayModeUntil) })
      : tt('holiday.sheet.statusPaused')
    : ended
      ? tt('holiday.sheet.statusEnded')
      : tt('holiday.sheet.statusLive');

  const handleToggle = (on: boolean) => {
    if (!on) {
      // Turning off clears the stored return date and away message
      // server-side — drop the local draft too so the close-commit can't
      // resurrect a message the seller just discarded.
      setMessageDraft('');
      onToggle(false);
      onDismiss();
      return;
    }
    onToggle(true);
  };

  return (
    <BottomSheet
      visible={visible}
      onDismiss={onDismiss}
      snapPoint={0.66}
      variant="form"
    >
      {/* Header — title + truthful effective-state line. The stored flag
          alone cannot describe the state once the return date expires. */}
      <View style={styles.header}>
        <Text style={styles.title}>{tt('holiday.sheet.title')}</Text>
        <Text style={styles.status} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>{statusLine}</Text>
      </View>

      {/* Flag toggle — bound to the stored flag (same binding as
          PrivacySettings) so this row and the settings screen never
          disagree about what was written. */}
      <View style={styles.row}>
        <AppIcon
          name="pause-circle"
          size={IconSize.md}
          color={holidayMode ? 'brand' : 'textMuted'}
          accessible={false}
        />
        <View style={styles.rowText}>
          <Text style={styles.rowTitle}>{tt('holiday.sheet.toggleLabel')}</Text>
          <Text style={styles.rowSub} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
            {tt('holiday.sheet.toggleSubtitle')}
          </Text>
        </View>
        <PremiumToggle
          value={holidayMode}
          onValueChange={handleToggle}
          accessibilityLabel={`${tt('holiday.sheet.toggleLabel')}, ${holidayMode ? 'on' : 'off'}`}
        />
      </View>

      {holidayMode ? (
        <>
          {/* Return date — persists on pick; the backend rejects past
              dates so a stale "until" can never hold the shop paused. */}
          <View style={[styles.row, styles.rowStack]}>
            <View style={styles.rowHead}>
              <AppIcon name="calendar-outline" size={IconSize.md} color="textMuted" accessible={false} />
              <View style={styles.rowText}>
                <Text style={styles.rowTitle}>{tt('holiday.sheet.returnDate')}</Text>
                <Text style={styles.rowSub} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
                  {holidayModeUntil
                    ? tt('holiday.sheet.returnDateHint', { date: formatShortDate(holidayModeUntil) })
                    : tt('holiday.sheet.returnDateEmpty')}
                </Text>
              </View>
            </View>
            <AppDatePicker
              value={dateDraft}
              mode="date"
              minDate={new Date(Date.now() + 24 * 60 * 60 * 1000)}
              label={tt('holiday.sheet.returnDate')}
              onChange={(date) => {
                setDateDraft(date);
                onChangeReturnDate(date.toISOString());
              }}
            />
          </View>

          {/* Away message — the seller-facing authoring surface for
              users.away_message, which buyers see verbatim on the seller
              profile and in the paused purchase dock. */}
          <View style={[styles.row, styles.rowStack]}>
            <View style={styles.rowHead}>
              <AppIcon name="chatbubble-outline" size={IconSize.md} color="textMuted" accessible={false} />
              <View style={styles.rowText}>
                <Text style={styles.rowTitle}>{tt('holiday.sheet.messageLabel')}</Text>
                <Text style={styles.rowSub} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
                  {tt('holiday.sheet.messageHint')}
                </Text>
              </View>
              <Text style={styles.charCount}>
                {`${messageDraft.length}/${AWAY_MESSAGE_MAX_LENGTH}`}
              </Text>
            </View>
            <TextInput
              style={styles.input}
              value={messageDraft}
              onChangeText={setMessageDraft}
              placeholder={tt('holiday.sheet.messagePlaceholder')}
              placeholderTextColor={colors.textMuted}
              multiline
              maxLength={AWAY_MESSAGE_MAX_LENGTH}
              onEndEditing={commitMessage}
              onBlur={commitMessage}
              accessibilityLabel={tt('holiday.sheet.messageLabel')}
              testID="away-message-input"
            />
          </View>

          {/* What buyers see — mirrors the real buyer banner (this shop is
              on holiday + the seller's message + the declared return date),
              rendered only from stored values so the preview never quotes
              an uncommitted draft. When the return date already expired,
              say the shop is live — not a paused state buyers can't see. */}
          <View style={styles.previewBlock}>
            <Text style={styles.previewLabel}>{tt('holiday.sheet.buyersSee')}</Text>
            {awayActive ? (
              <View style={styles.previewRow}>
                <AppIcon name="pause-circle" size={IconSize.sm} color="textMuted" accessible={false} />
                <View style={styles.previewTextWrap}>
                  <Text style={styles.previewTitle} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
                    {tt('common:awayMode.shopOnHoliday')}
                  </Text>
                  <Text style={styles.previewSub} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
                    {awayMessage?.trim()
                      ? awayMessage.trim()
                      : tt('common:awayMode.awayDefaultMessage')}
                  </Text>
                  {holidayModeUntil ? (
                    <Text style={styles.previewSub} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
                      {tt('common:awayMode.backOn', { date: formatShortDate(holidayModeUntil) })}
                    </Text>
                  ) : null}
                </View>
              </View>
            ) : (
              <Text style={styles.previewSub} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
                {tt('holiday.sheet.buyersLive')}
              </Text>
            )}
          </View>
        </>
      ) : null}

      {/* Full settings escape hatch — private profile and the rest of the
          privacy surface stay where they live. */}
      <Pressable
        style={styles.linkRow}
        onPress={onOpenSettings}
        accessibilityRole="button"
        accessibilityLabel={tt('holiday.sheet.manageSettings')}
      >
        <Text style={styles.linkText}>{tt('holiday.sheet.manageSettings')}</Text>
        <AppIcon name="forward" size={IconSize.sm} color="textMuted" accessible={false} />
      </Pressable>
    </BottomSheet>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    header: {
      paddingBottom: Space.md,
      gap: Space.xxs },
    title: {
      fontSize: TypographyV2.sectionTitle.size,
      lineHeight: TypographyV2.sectionTitle.lineHeight,
      fontFamily: FontFamily.bold,
      letterSpacing: TypographyV2.sectionTitle.letterSpacing,
      color: colors.textPrimary },
    status: {
      fontSize: TypographyV2.meta.size,
      fontFamily: FontFamily.regular,
      lineHeight: TypographyV2.meta.lineHeight,
      color: colors.textMuted },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.smMd,
      minHeight: DENSITY_CONFIGS.compact.rowHeight,
      paddingVertical: Space.smMd,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.borderSubtle },
    rowStack: {
      flexDirection: 'column',
      alignItems: 'stretch',
      gap: Space.sm },
    rowHead: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.smMd },
    rowText: {
      flex: 1,
      minWidth: 0,
      gap: Space.xxs },
    rowTitle: {
      fontSize: TypographyV2.bodyStrong.size,
      fontFamily: FontFamily.semibold,
      lineHeight: TypographyV2.bodyStrong.lineHeight,
      color: colors.textPrimary },
    rowSub: {
      fontSize: TypographyV2.meta.size,
      fontFamily: FontFamily.regular,
      lineHeight: TypographyV2.meta.lineHeight,
      color: colors.textMuted },
    charCount: {
      fontSize: TypographyV2.meta.size,
      fontFamily: FontFamily.regular,
      color: colors.textMuted,
      fontVariant: ['tabular-nums'] as ['tabular-nums'] },
    input: {
      minHeight: Control.row,
      borderRadius: Radius.md,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      backgroundColor: colors.input,
      paddingHorizontal: Space.smMd,
      paddingVertical: Space.sm,
      fontSize: TypographyV2.body.size,
      fontFamily: FontFamily.regular,
      lineHeight: TypographyV2.body.lineHeight,
      color: colors.textPrimary,
      textAlignVertical: 'top' },
    previewBlock: {
      paddingVertical: Space.smMd,
      gap: Space.sm,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.borderSubtle },
    previewLabel: {
      fontSize: TypographyV2.label.size,
      fontFamily: TypographyV2.label.fontFamily,
      letterSpacing: TypographyV2.label.letterSpacing,
      lineHeight: TypographyV2.label.lineHeight,
      textTransform: TypographyV2.label.textTransform,
      color: colors.textMuted },
    previewRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: Space.sm },
    previewTextWrap: {
      flex: 1,
      minWidth: 0,
      gap: Space.xxs },
    previewTitle: {
      fontSize: TypographyV2.bodyStrong.size,
      fontFamily: FontFamily.semibold,
      lineHeight: TypographyV2.bodyStrong.lineHeight,
      color: colors.textPrimary },
    previewSub: {
      fontSize: TypographyV2.meta.size,
      fontFamily: FontFamily.regular,
      lineHeight: TypographyV2.meta.lineHeight,
      color: colors.textMuted },
    linkRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      minHeight: Control.row,
      paddingVertical: Space.smMd,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.borderSubtle },
    linkText: {
      fontSize: TypographyV2.body.size,
      fontFamily: FontFamily.medium,
      lineHeight: TypographyV2.body.lineHeight,
      color: colors.brand } });
}
