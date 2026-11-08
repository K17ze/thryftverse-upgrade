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
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { AppIcon } from '../../components/common/AppIcon';
import { Space, Radius, Typography, Control, HitSlop } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { useAppTheme } from '../../theme/ThemeContext';
import { useHaptic } from '../../hooks/useHaptic';
import { PressScale, SheetContainer } from '../shared/CreatorAnimations';

// ── Props ──────────────────────────────────────────────────────────
export interface PageMenuProps {
  pageIndex: number;
  pageCount: number;
  currentDuration: number;
  onClose: () => void;
  onSetDuration: (ms: number) => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onMoveLeft: () => void;
  onMoveRight: () => void;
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
  onClose,
  onSetDuration,
  onDuplicate,
  onDelete,
  onMoveLeft,
  onMoveRight }: PageMenuProps) {
  const { colors } = useAppTheme();
  const haptic = useHaptic();
  const canMoveLeft = pageIndex > 0;
  const canMoveRight = pageIndex < pageCount - 1;
  const canDelete = pageCount > 1;

  return (
    <SheetContainer visible={true} onClose={onClose} maxHeight={0.6}>
      <View style={styles.pageSheetHeader}>
        <Text style={[styles.pageSheetTitle, { color: colors.textPrimary }]}>Frame {pageIndex + 1}</Text>
        <PressScale onPress={onClose} style={styles.closeBtn} accessibilityLabel="Close frame options"
        accessibilityHint="Closes the frame menu">
          <AppIcon concept="close" size="standard" color="textSecondary" decorative />
        </PressScale>
      </View>
      <View style={styles.pageSheetBody}>
        {/* Duration — segmented control */}
        <Text style={[styles.pageSheetLabel, { color: colors.textSecondary }]}>Duration</Text>
        <View style={styles.pageSheetDurationRow}>
          {DURATIONS.map((d) => {
            const isActive = currentDuration === d.ms;
            return (
              <Pressable
                key={d.ms}
                onPress={() => { haptic.selection(); onSetDuration(d.ms); }}
                style={({ pressed }) => [styles.pageSheetDurationBtn, { backgroundColor: colors.surfaceAlt }, isActive && { backgroundColor: colors.brand }, pressed && { opacity: 0.7 }]}
                hitSlop={HitSlop.around(Control.hit)}
                accessibilityLabel={`Set duration to ${d.label}`}
                accessibilityHint="Sets the frame duration"
                accessibilityRole="button"
                accessibilityState={{ selected: isActive }}
              >
                <Text style={[styles.pageSheetDurationText, { color: colors.textPrimary }, isActive && { color: colors.textInverse }]}>
                  {d.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {/* Reorder */}
        <Text style={[styles.pageSheetLabel, { color: colors.textSecondary, marginTop: Space.md }]}>Order</Text>
        <View style={styles.pageSheetActions}>
          <Pressable
            onPress={() => { if (canMoveLeft) { haptic.selection(); onMoveLeft(); } }}
            disabled={!canMoveLeft}
            style={({ pressed }) => [styles.pageSheetActionBtn, { backgroundColor: colors.surfaceAlt }, !canMoveLeft && { opacity: 0.35 }, pressed && canMoveLeft && { opacity: 0.6 }]}
            
            accessibilityLabel="Move frame left"
            accessibilityHint="Moves this frame earlier"
            accessibilityRole="button"
            accessibilityState={{ disabled: !canMoveLeft }}
          >
            <AppIcon name="arrow-back" size="standard" color="textPrimary" decorative />
            <Text style={[styles.pageSheetActionLabel, { color: colors.textPrimary }]}>Move Left</Text>
          </Pressable>
          <Pressable
            onPress={() => { if (canMoveRight) { haptic.selection(); onMoveRight(); } }}
            disabled={!canMoveRight}
            style={({ pressed }) => [styles.pageSheetActionBtn, { backgroundColor: colors.surfaceAlt }, !canMoveRight && { opacity: 0.35 }, pressed && canMoveRight && { opacity: 0.6 }]}
            
            accessibilityLabel="Move frame right"
            accessibilityHint="Moves this frame later"
            accessibilityRole="button"
            accessibilityState={{ disabled: !canMoveRight }}
          >
            <AppIcon name="arrow-forward" size="standard" color="textPrimary" decorative />
            <Text style={[styles.pageSheetActionLabel, { color: colors.textPrimary }]}>Move Right</Text>
          </Pressable>
        </View>

        {/* Duplicate + Delete */}
        <View style={styles.pageSheetActions}>
          <Pressable
            onPress={() => { haptic.medium(); onDuplicate(); }}
            style={({ pressed }) => [styles.pageSheetActionBtn, { backgroundColor: colors.surfaceAlt }, pressed && { opacity: 0.6 }]}
            
            accessibilityLabel="Duplicate frame"
            accessibilityHint="Creates a copy of this frame"
            accessibilityRole="button"
          >
            <AppIcon name="copy-outline" size="standard" color="textPrimary" decorative />
            <Text style={[styles.pageSheetActionLabel, { color: colors.textPrimary }]}>Duplicate</Text>
          </Pressable>
          <Pressable
            onPress={() => { if (canDelete) { haptic.medium(); onDelete(); } }}
            disabled={!canDelete}
            style={({ pressed }) => [styles.pageSheetActionBtn, { backgroundColor: colors.surfaceAlt }, !canDelete && { opacity: 0.35 }, pressed && canDelete && { opacity: 0.6 }]}
            
            accessibilityLabel="Delete frame"
            accessibilityHint="Removes this frame"
            accessibilityRole="button"
            accessibilityState={{ disabled: !canDelete }}
          >
            <AppIcon concept="delete" size="standard" color={canDelete ? 'dangerText' : 'textMuted'} decorative />
            <Text style={[styles.pageSheetActionLabel, { color: canDelete ? colors.dangerText : colors.textMuted }]}>Delete</Text>
          </Pressable>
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
    width: 44,
    height: 44,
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
