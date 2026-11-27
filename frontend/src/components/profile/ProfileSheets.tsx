import React, { useState, useEffect, useRef, useMemo } from 'react';
import { View, Text, StyleSheet, Pressable, ActivityIndicator, TextInput } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AnimatedPressable } from '../AnimatedPressable';
import { AppIcon } from '../common/AppIcon';
import { NativeSheet } from '../../platform/native';
import { Control, ButtonGeometry, DockConstants, FieldGeometry, HitSlop, Radius, Space, Stroke, Typography } from '../../theme/designTokens';
import { Motion } from '../../theme/motionTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { useAppTheme } from '../../theme/ThemeContext';
import { KeyboardAwareScrollView, KeyboardStickyView, type KeyboardAwareScrollViewRef } from '../../platform/keyboard/KeyboardProvider';
import type { ReportReason } from '../../services/profileApi';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { IconSize } from '../../theme/iconTokens';

// ── Sheet item ────────────────────────────────────────────────────────────
function SheetItem({
  icon,
  label,
  onPress,
  destructive = false,
  colors }: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
  destructive?: boolean;
  colors: any;
}) {
  return (
    <Pressable
      style={({ pressed }) => [styles.sheetItem, pressed && { opacity: 0.6 }]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={HitSlop.around(IconSize.md)}
    >
      <AppIcon name={icon} size="md" color={destructive ? 'dangerText' : 'textPrimary'} decorative />
      <Text style={[
        styles.sheetItemText,
        { color: colors.textPrimary },
        destructive && { color: colors.dangerText },
      ]}>
        {label}
      </Text>
    </Pressable>
  );
}

// ── More actions sheet ────────────────────────────────────────────────────
// Every label resolves through the `report.userSheet` i18n section so the
// block/report/mute/restrict surfaces are localised like the rest of the
// profile chrome (G-18). Reason labels reuse the canonical `report.reasons`
// vocabulary shared with ReportScreen.
interface MoreSheetProps {
  visible: boolean;
  onDismiss: () => void;
  isSelfProfile: boolean;
  isBlocked: boolean;
  isMuted: boolean;
  isRestricted: boolean;
  /** '@handle' of the target — used in the mute/restrict row labels. */
  displayHandle: string;
  onShare: () => void;
  onCopyLink: () => void;
  onReport: () => void;
  onMute: () => void;
  onUnmute: () => void;
  onRestrict: () => void;
  onUnrestrict: () => void;
  onBlock: () => void;
  onUnblock: () => void;
}

export function ProfileMoreSheet({
  visible, onDismiss, isSelfProfile, isBlocked, isMuted, isRestricted, displayHandle,
  onShare, onCopyLink, onReport, onMute, onUnmute, onRestrict, onUnrestrict, onBlock, onUnblock }: MoreSheetProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('report');
  return (
    <NativeSheet visible={visible} onDismiss={onDismiss} snapPoints={[{ fraction: 0.55 }]}>
      <View style={styles.sheetContainer}>
        <Text style={[styles.sheetTitle, { color: colors.textPrimary }]}>
          {t('userSheet.moreTitle')}
        </Text>
        <SheetItem icon="share-outline" label={t('userSheet.share')} onPress={() => { onDismiss(); onShare(); }} colors={colors} />
        <SheetItem icon="link-outline" label={t('userSheet.copyLink')} onPress={onCopyLink} colors={colors} />
        {!isSelfProfile ? (
          <>
            <SheetItem icon="flag-outline" label={t('userSheet.report')} onPress={onReport} colors={colors} />
            {isMuted ? (
              <SheetItem icon="notifications-outline" label={t('userSheet.unmute', { handle: displayHandle })} onPress={onUnmute} colors={colors} />
            ) : (
              <SheetItem icon="notifications-off-outline" label={t('userSheet.mute', { handle: displayHandle })} onPress={onMute} colors={colors} />
            )}
            {isRestricted ? (
              <SheetItem icon="eye-outline" label={t('userSheet.unrestrict', { handle: displayHandle })} onPress={onUnrestrict} colors={colors} />
            ) : (
              <SheetItem icon="eye-off-outline" label={t('userSheet.restrict', { handle: displayHandle })} onPress={onRestrict} colors={colors} />
            )}
            {isBlocked ? (
              <SheetItem icon="hand-right-outline" label={t('userSheet.unblock')} onPress={onUnblock} colors={colors} />
            ) : (
              <SheetItem icon="hand-right-outline" label={t('userSheet.block')} onPress={onBlock} destructive colors={colors} />
            )}
          </>
        ) : null}
      </View>
    </NativeSheet>
  );
}

// ── Report sheet ──────────────────────────────────────────────────────────
// Mirrors the backend report enum exactly (users.ts POST /users/:userId/report
// accepts all 14 reasons). Labels resolve through `report.reasons.*` — the
// same moderation vocabulary ReportScreen uses — so a reason reads identically
// wherever it is filed. Order follows the backend enum.
// `as const` keeps reasonKey a literal union so the typed t() resolves each
// `reasons.*` key to string — a plain `string` annotation degrades the
// template to i18next's catch-all return union (TS error in JSX).
const REPORT_REASONS = [
  { key: 'spam', reasonKey: 'spam' },
  { key: 'inappropriate', reasonKey: 'inappropriate' },
  { key: 'counterfeit', reasonKey: 'counterfeit' },
  { key: 'unresponsive', reasonKey: 'unresponsive' },
  { key: 'harassment', reasonKey: 'harassment' },
  { key: 'off_platform', reasonKey: 'offPlatform' },
  { key: 'hate_speech', reasonKey: 'hateSpeech' },
  { key: 'prohibited', reasonKey: 'prohibited' },
  { key: 'scam', reasonKey: 'scam' },
  { key: 'misinformation', reasonKey: 'misinformation' },
  { key: 'privacy', reasonKey: 'privacy' },
  { key: 'impersonation', reasonKey: 'impersonation' },
  { key: 'minor_safety', reasonKey: 'minorSafety' },
  { key: 'other', reasonKey: 'other' },
] as const satisfies readonly { key: ReportReason; reasonKey: string }[];

interface ReportSheetProps {
  visible: boolean;
  onDismiss: () => void;
  isPending: boolean;
  onSubmit: (reason: ReportReason, details?: string) => void;
}

export function ProfileReportSheet({ visible, onDismiss, isPending, onSubmit }: ReportSheetProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('report');
  const [selected, setSelected] = useState<ReportReason | null>(null);
  const [details, setDetails] = useState('');
  const scrollRef = useRef<KeyboardAwareScrollViewRef>(null);
  const requiresDetails = selected === 'other';
  const canSubmit = selected !== null && (!requiresDetails || details.trim().length > 0);

  // Reset reason and details whenever the sheet closes or opens fresh
  useEffect(() => {
    if (!visible) {
      setSelected(null);
      setDetails('');
    }
  }, [visible]);

  const handleSubmit = () => {
    if (canSubmit && selected) {
      onSubmit(selected, details.trim() || undefined);
      // Reset after successful submission — parent closes the sheet
      setSelected(null);
      setDetails('');
    }
  };

  return (
    <NativeSheet visible={visible} onDismiss={onDismiss} snapPoints={[{ fraction: 0.7 }]}>
      <View style={styles.reportSheetRoot}>
        {/* Title stays visible — not scrolled */}
        <View style={styles.reportSheetHeader}>
          <Text style={[styles.sheetTitle, { color: colors.textPrimary }]}>
            {t('userSheet.reportTitle')}
          </Text>
          <Text style={[styles.sheetDescription, { color: colors.textSecondary }]}>
            {t('userSheet.reportSubtitle')}
          </Text>
        </View>

        {/* Scrollable reason list — usable on short phones */}
        <KeyboardAwareScrollView
          ref={scrollRef}
          style={styles.reportScroll}
          contentContainerStyle={styles.reportScrollContent}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
        >
          {REPORT_REASONS.map((reason) => {
            const isActive = selected === reason.key;
            const reasonLabel = t(`reasons.${reason.reasonKey}`);
            return (
              <Pressable
                key={reason.key}
                style={({ pressed }) => [
                  styles.reportReason,
                  { borderBottomColor: colors.borderSubtle },
                  pressed && { opacity: 0.6 },
                ]}
                onPress={() => setSelected(reason.key)}
                accessibilityRole="radio"
                accessibilityState={{ selected: isActive }}
                accessibilityLabel={reasonLabel}
              >
                <View style={[
                  styles.radioOuter,
                  { borderColor: isActive ? colors.brand : colors.border },
                ]}>
                  {isActive ? <View style={[styles.radioInner, { backgroundColor: colors.brand }]} /> : null}
                </View>
                <Text style={[
                  styles.reportReasonLabel,
                  { color: colors.textPrimary },
                  isActive && { fontFamily: Typography.family.semibold },
                ]}>
                  {reasonLabel}
                </Text>
              </Pressable>
            );
          })}
          {/* Details field — above keyboard, scrollable into view */}
          {selected ? (
            <View style={styles.detailsWrap}>
              <Text style={[styles.detailsLabel, { color: colors.textSecondary }]}>
                {requiresDetails ? t('userSheet.detailsRequired') : t('userSheet.detailsOptional')}
              </Text>
              <TextInput
                style={[
                  styles.detailsInput,
                  {
                    borderColor: requiresDetails && details.trim().length === 0 ? colors.danger : colors.border,
                    color: colors.textPrimary },
                ]}
                value={details}
                onChangeText={setDetails}
                placeholder={requiresDetails ? t('userSheet.detailsRequiredPlaceholder') : t('userSheet.detailsOptionalPlaceholder')}
                placeholderTextColor={colors.textMuted}
                multiline
                maxLength={500}
                accessibilityLabel={t('userSheet.detailsA11y')}
                accessibilityHint={requiresDetails ? t('userSheet.detailsRequiredHint') : t('userSheet.detailsOptionalHint')}
                onFocus={() => {
                  // Scroll details into view when keyboard appears
                  setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), Motion.transitions.tabSwitch.duration);
                }}
              />
            </View>
          ) : null}
        </KeyboardAwareScrollView>

        {/* Submit stays reachable — pinned below scroll */}
        <KeyboardStickyView>
        <AnimatedPressable
          style={[styles.submitBtn, { backgroundColor: colors.brand }, !canSubmit && { opacity: 0.5 }]}
          onPress={handleSubmit}
          activeOpacity={0.85}
          disabled={!canSubmit || isPending}
          accessibilityRole="button"
          accessibilityLabel={t('userSheet.submitA11y')}
        >
          {isPending ? <ActivityIndicator size="small" color={colors.textInverse} /> : (
            <Text style={[styles.submitBtnText, { color: colors.textInverse }]}>
              {t('userSheet.submit')}
            </Text>
          )}
        </AnimatedPressable>
        </KeyboardStickyView>
      </View>
    </NativeSheet>
  );
}

// ── Block confirmation sheet ──────────────────────────────────────────────
interface BlockConfirmSheetProps {
  visible: boolean;
  onDismiss: () => void;
  displayHandle: string;
  isPending: boolean;
  onConfirm: () => void;
}

export function ProfileBlockConfirmSheet({
  visible, onDismiss, displayHandle, isPending, onConfirm }: BlockConfirmSheetProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('report');
  return (
    <NativeSheet visible={visible} onDismiss={onDismiss} snapPoints={[{ fraction: 0.4 }]}>
      <View style={styles.sheetContainer}>
        <Text style={[styles.sheetTitle, { color: colors.textPrimary }]}>
          {t('userSheet.blockTitle', { handle: displayHandle })}
        </Text>
        <Text style={[styles.sheetDescription, { color: colors.textSecondary }]}>
          {t('userSheet.blockBody')}
        </Text>
        <View style={styles.confirmRow}>
          <AnimatedPressable
            style={[styles.cancelBtn, { borderColor: colors.border, backgroundColor: colors.background }]}
            onPress={onDismiss}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel={t('userSheet.cancelBlockA11y')}
          >
            <Text style={[styles.cancelBtnText, { color: colors.textPrimary }]}>
              {t('userSheet.cancel')}
            </Text>
          </AnimatedPressable>
          <AnimatedPressable
            style={[styles.confirmBlockBtn, { backgroundColor: colors.danger }]}
            onPress={onConfirm}
            activeOpacity={0.85}
            disabled={isPending}
            accessibilityRole="button"
            accessibilityLabel={t('userSheet.confirmBlockA11y')}
          >
            {isPending ? <ActivityIndicator size="small" color={colors.textInverse} /> : (
              <Text style={[styles.confirmBlockBtnText, { color: colors.textInverse }]}>
                {t('userSheet.block')}
              </Text>
            )}
          </AnimatedPressable>
        </View>
      </View>
    </NativeSheet>
  );
}

// ── Restrict confirmation sheet ─────────────────────────────────────────────
interface RestrictConfirmSheetProps {
  visible: boolean;
  onDismiss: () => void;
  displayHandle: string;
  isPending: boolean;
  onConfirm: () => void;
}

export function ProfileRestrictConfirmSheet({
  visible, onDismiss, displayHandle, isPending, onConfirm }: RestrictConfirmSheetProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('report');
  return (
    <NativeSheet visible={visible} onDismiss={onDismiss} snapPoints={[{ fraction: 0.4 }]}>
      <View style={styles.sheetContainer}>
        <Text style={[styles.sheetTitle, { color: colors.textPrimary }]}>
          {t('userSheet.restrictTitle', { handle: displayHandle })}
        </Text>
        <Text style={[styles.sheetDescription, { color: colors.textSecondary }]}>
          {t('userSheet.restrictBody')}
        </Text>
        <View style={styles.confirmRow}>
          <AnimatedPressable
            style={[styles.cancelBtn, { borderColor: colors.border, backgroundColor: colors.background }]}
            onPress={onDismiss}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel={t('userSheet.cancelRestrictA11y')}
          >
            <Text style={[styles.cancelBtnText, { color: colors.textPrimary }]}>
              {t('userSheet.cancel')}
            </Text>
          </AnimatedPressable>
          <AnimatedPressable
            style={[styles.confirmBlockBtn, { backgroundColor: colors.brand }]}
            onPress={onConfirm}
            activeOpacity={0.85}
            disabled={isPending}
            accessibilityRole="button"
            accessibilityLabel={t('userSheet.confirmRestrictA11y')}
          >
            {isPending ? <ActivityIndicator size="small" color={colors.textInverse} /> : (
              <Text style={[styles.confirmBlockBtnText, { color: colors.textInverse }]}>
                {t('userSheet.restrict')}
              </Text>
            )}
          </AnimatedPressable>
        </View>
      </View>
    </NativeSheet>
  );
}

// ── Styles ──────────────────────────────────────────────────────────────────
const styles = StyleSheet.create({
  sheetContainer: {
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm },
  sheetTitle: {
    fontSize: TypographyV2.sectionTitle.size,
    lineHeight: TypographyV2.sectionTitle.lineHeight,
    fontFamily: TypographyV2.sectionTitle.fontFamily,
    letterSpacing: TypographyV2.sectionTitle.letterSpacing,
    marginBottom: Space.sm },
  sheetDescription: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
    marginBottom: Space.md },
  // ── Sheet items — flat rows with hairline separators ──
  sheetItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md,
    paddingVertical: Space.mdLg,
    borderBottomWidth: StyleSheet.hairlineWidth,
    minHeight: Control.row },
  sheetItemText: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    flex: 1 },
  // ── Report sheet ──
  reportSheetRoot: { flex: 1 },
  reportSheetHeader: {
    paddingHorizontal: Space.md,
    paddingTop: Space.sm },
  reportScroll: { flex: 1 },
  reportScrollContent: {
    paddingHorizontal: Space.md,
    paddingBottom: Space.sm },
  reportReason: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md,
    paddingVertical: Space.mdLg,
    borderBottomWidth: StyleSheet.hairlineWidth,
    minHeight: Control.row },
  radioOuter: {
    width: 22,
    height: 22,
    borderRadius: Radius.full,
    borderWidth: Stroke.emphasis,
    alignItems: 'center',
    justifyContent: 'center' },
  radioInner: {
    width: 10,
    height: 10,
    borderRadius: Radius.full },
  reportReasonLabel: {
    flex: 1,
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily },
  // ── Details field ──
  detailsWrap: { marginTop: Space.md },
  detailsLabel: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    marginBottom: Space.xs },
  detailsInput: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Radius.md,
    paddingHorizontal: Space.md,
    paddingVertical: Space.md,
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
    // Details is a paragraph field: three lines of body visible inside its own Space.md padding, capped at
    // six so the sheet's actions stay reachable. The 80 it carried held 2.4 lines of the type it renders.
    minHeight: FieldGeometry.multiline(3, TypographyV2.body, Space.md),
    maxHeight: FieldGeometry.cap(6, TypographyV2.body, Space.md),
    textAlignVertical: 'top' },
  // ── Submit button ──
  submitBtn: {
    height: DockConstants.primaryButtonHeight,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    marginHorizontal: Space.md,
    marginTop: Space.sm,
    marginBottom: Space.sm },
  submitBtnText: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily },
  // ── Block confirmation ──
  // Two companion controls in one row take the published control rung as a pair:
  // ButtonGeometry.lg is 48pt with Radius.xl (16). Taking the height from that rung and
  // the corner from the dock rung drew a box that belonged to neither. Measured
  // 2026-11-20 across the eight reference packages
  // (.flagship/metrics/reference-layout-geometry-wave68.json): 48dp is the only control
  // height present in every package that names control classes (depop 15 heights and 10
  // minHeight, coinbase 4 and 3, ebay 2, snapchat 3, robinhood 1); the taller band those
  // packages use for a bar's dominant action is 54-60dp (ebay 54, snapchat 56, robinhood
  // 60). The pill above is the one full-width CTA of this sheet; a row of two buttons
  // beside each other is a surface control, so it draws the surface rung.
  confirmRow: {
    flexDirection: 'row',
    gap: Space.md,
    marginTop: Space.md },
  cancelBtn: {
    flex: 1,
    height: ButtonGeometry.lg.minHeight,
    borderRadius: ButtonGeometry.lg.radius,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center' },
  cancelBtnText: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily },
  confirmBlockBtn: {
    flex: 1,
    height: ButtonGeometry.lg.minHeight,
    borderRadius: ButtonGeometry.lg.radius,
    alignItems: 'center',
    justifyContent: 'center' },
  confirmBlockBtnText: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily } });
