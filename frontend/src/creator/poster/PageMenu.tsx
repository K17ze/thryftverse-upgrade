/**
 * PageMenu — page options sheet (duration + duplicate + reorder + delete).
 *
 * Extracted from CreatorStudioShell.tsx as part of the component split.
 * Replaces the old Alert.alert-based page menu with a proper designed
 * sheet: segmented duration control, duplicate, move left/right, delete.
 *
 * @module PageMenu
 */
import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { AppIcon } from '../../components/common/AppIcon';
import { AnimatedPressable } from '../../components/AnimatedPressable';
import { Space, Radius, Typography, Control, HitSlop } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { useAppTheme } from '../../theme/ThemeContext';
import { useHaptic } from '../../hooks/useHaptic';
import { SheetContainer } from '../shared/CreatorAnimations';
import { useAppTranslation } from '../../i18n/useAppTranslation';

// ── Props ──────────────────────────────────────────────────────────
export interface PageMenuProps {
  pageIndex: number;
  pageCount: number;
  currentDuration: number;
  /** Whether this page is the document's chosen cover (metadata.coverPageIndex). */
  isCover: boolean;
  onClose: () => void;
  onSetDuration: (ms: number) => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onMoveLeft: () => void;
  onMoveRight: () => void;
  /** Marks this page as the cover — the frame that represents the poster
   *  in drafts, feeds and the published story. */
  onSetCover: () => void;
}

// ── Duration presets ───────────────────────────────────────────────
const DURATIONS = [
  { label: '3s', ms: 3000 },
  { label: '5s', ms: 5000 },
  { label: '7s', ms: 7000 },
  { label: '10s', ms: 10000 },
  { label: '15s', ms: 15000 },
];

// ── Component ──────────────────────────────────────────────────────
export function PageMenu({
  pageIndex,
  pageCount,
  currentDuration,
  isCover,
  onClose,
  onSetDuration,
  onDuplicate,
  onDelete,
  onMoveLeft,
  onMoveRight,
  onSetCover }: PageMenuProps) {
  const { t } = useAppTranslation('creator');
  const { colors } = useAppTheme();
  const haptic = useHaptic();
  const canMoveLeft = pageIndex > 0;
  const canMoveRight = pageIndex < pageCount - 1;
  const canDelete = pageCount > 1;
  // A single-page document's cover is trivially its only page — the control
  // would do nothing, so it is not rendered (AGENTS.md §11: no control that
  // performs no action).
  const showCoverAction = pageCount > 1;

  return (
    <SheetContainer visible={true} onClose={onClose} maxHeight={0.6}>
      <View style={styles.pageSheetHeader}>
        <Text style={[styles.pageSheetTitle, { color: colors.textPrimary }]}>{t('pageMenu.title', { index: pageIndex + 1 })}</Text>
        <AnimatedPressable onPress={onClose} style={styles.closeBtn} accessibilityLabel={t('pageMenu.closeA11y')}
        accessibilityHint={t('pageMenu.closeHint')}>
          <AppIcon concept="close" size="standard" color="textSecondary" decorative />
        </AnimatedPressable>
      </View>
      <View style={styles.pageSheetBody}>
        {/* Duration — segmented control */}
        <Text style={[styles.pageSheetLabel, { color: colors.textSecondary }]}>{t('pageMenu.duration')}</Text>
        <View style={styles.pageSheetDurationRow}>
          {DURATIONS.map((d) => {
            const isActive = currentDuration === d.ms;
            return (
              <AnimatedPressable
                key={d.ms}
                onPress={() => { haptic.selection(); onSetDuration(d.ms); }}
                style={[styles.pageSheetDurationBtn, { backgroundColor: colors.surfaceAlt }, isActive && { backgroundColor: colors.brand }]}
                hitSlop={HitSlop.around(Control.hit)}
                accessibilityLabel={t('pageMenu.setDurationA11y', { duration: d.label })}
                accessibilityHint={t('pageMenu.setDurationHint')}
                accessibilityRole="button"
                accessibilityState={{ selected: isActive }}
              >
                <Text style={[styles.pageSheetDurationText, { color: colors.textPrimary }, isActive && { color: colors.textInverse }]}>
                  {d.label}
                </Text>
              </AnimatedPressable>
            );
          })}
        </View>

        {/* Cover — which frame represents the poster. Only meaningful for
            multi-frame documents; a single frame is its own cover. */}
        {showCoverAction && (
          <View style={styles.pageSheetActions}>
            <AnimatedPressable
              onPress={() => { if (!isCover) { haptic.selection(); onSetCover(); } }}
              disabled={isCover}
              style={[styles.pageSheetActionBtn, { backgroundColor: isCover ? colors.brandSubtle : colors.surfaceAlt }]}
              accessibilityLabel={isCover
                ? t('pageMenu.coverSelectedA11y', { index: pageIndex + 1 })
                : t('pageMenu.setCoverA11y', { index: pageIndex + 1 })}
              accessibilityHint={isCover ? t('pageMenu.coverSelectedHint') : t('pageMenu.coverHint')}
              accessibilityRole="button"
              accessibilityState={{ disabled: isCover, selected: isCover }}
            >
              <AppIcon
                concept={isCover ? 'check' : 'star'}
                size="standard"
                color="textPrimary"
                decorative
              />
              <Text style={[styles.pageSheetActionLabel, { color: colors.textPrimary }]}>
                {isCover ? t('pageMenu.coverSelected') : t('pageMenu.setCover')}
              </Text>
            </AnimatedPressable>
          </View>
        )}

        {/* Reorder */}
        <Text style={[styles.pageSheetLabel, { color: colors.textSecondary, marginTop: Space.md }]}>{t('pageMenu.order')}</Text>
        <View style={styles.pageSheetActions}>
          <AnimatedPressable
            onPress={() => { if (canMoveLeft) { haptic.selection(); onMoveLeft(); } }}
            disabled={!canMoveLeft}
            style={[styles.pageSheetActionBtn, { backgroundColor: colors.surfaceAlt }]}
            
            accessibilityLabel={t('pageMenu.moveLeftA11y')}
            accessibilityHint={t('pageMenu.moveLeftHint')}
            accessibilityRole="button"
            accessibilityState={{ disabled: !canMoveLeft }}
          >
            <AppIcon name="arrow-back" size="standard" color="textPrimary" decorative />
            <Text style={[styles.pageSheetActionLabel, { color: colors.textPrimary }]}>{t('pageMenu.moveLeft')}</Text>
          </AnimatedPressable>
          <AnimatedPressable
            onPress={() => { if (canMoveRight) { haptic.selection(); onMoveRight(); } }}
            disabled={!canMoveRight}
            style={[styles.pageSheetActionBtn, { backgroundColor: colors.surfaceAlt }]}
            
            accessibilityLabel={t('pageMenu.moveRightA11y')}
            accessibilityHint={t('pageMenu.moveRightHint')}
            accessibilityRole="button"
            accessibilityState={{ disabled: !canMoveRight }}
          >
            <AppIcon name="arrow-forward" size="standard" color="textPrimary" decorative />
            <Text style={[styles.pageSheetActionLabel, { color: colors.textPrimary }]}>{t('pageMenu.moveRight')}</Text>
          </AnimatedPressable>
        </View>

        {/* Duplicate + Delete */}
        <View style={styles.pageSheetActions}>
          <AnimatedPressable
            onPress={() => { haptic.medium(); onDuplicate(); }}
            style={[styles.pageSheetActionBtn, { backgroundColor: colors.surfaceAlt }]}
            
            accessibilityLabel={t('pageMenu.duplicateA11y')}
            accessibilityHint={t('pageMenu.duplicateHint')}
            accessibilityRole="button"
          >
            <AppIcon name="copy-outline" size="standard" color="textPrimary" decorative />
            <Text style={[styles.pageSheetActionLabel, { color: colors.textPrimary }]}>{t('pageMenu.duplicate')}</Text>
          </AnimatedPressable>
          <AnimatedPressable
            onPress={() => { if (canDelete) { haptic.medium(); onDelete(); } }}
            disabled={!canDelete}
            style={[styles.pageSheetActionBtn, { backgroundColor: colors.surfaceAlt }]}
            
            accessibilityLabel={t('pageMenu.deleteA11y')}
            accessibilityHint={t('pageMenu.deleteHint')}
            accessibilityRole="button"
            accessibilityState={{ disabled: !canDelete }}
          >
            <AppIcon concept="delete" size="standard" color={canDelete ? 'dangerText' : 'textMuted'} decorative />
            <Text style={[styles.pageSheetActionLabel, { color: canDelete ? colors.dangerText : colors.textMuted }]}>{t('pageMenu.delete')}</Text>
          </AnimatedPressable>
        </View>
      </View>
    </SheetContainer>
  );
}

export default PageMenu;

// ── Styles ─────────────────────────────────────────────────────────
const styles = StyleSheet.create({
  pageSheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm },
  pageSheetTitle: {
    fontFamily: Typography.family.semibold,
    fontSize: TypographyV2.sectionTitle.size },
  closeBtn: {
    width: Control.hit,
    height: Control.hit,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: Radius.sm },
  pageSheetBody: {
    paddingHorizontal: Space.md,
    paddingBottom: Space.xl,
    gap: Space.xs },
  pageSheetLabel: {
    fontFamily: Typography.family.semibold,
    fontSize: TypographyV2.meta.size,
    textTransform: 'uppercase',
    letterSpacing: TypographyV2.label.letterSpacing },
  pageSheetDurationRow: {
    flexDirection: 'row',
    gap: Space.xs,
    marginTop: Space.xs },
  pageSheetDurationBtn: {
    flex: 1,
    paddingVertical: Space.smMd,
    borderRadius: Radius.md,
    alignItems: 'center' },
  pageSheetDurationText: {
    fontFamily: Typography.family.semibold,
    fontSize: TypographyV2.body.size },
  pageSheetActions: {
    flexDirection: 'row',
    gap: Space.sm,
    marginTop: Space.xs },
  pageSheetActionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.sm,
    paddingVertical: Space.md,
    borderRadius: Radius.md },
  pageSheetActionLabel: {
    fontFamily: Typography.family.medium,
    fontSize: TypographyV2.body.size } });
