import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, StyleSheet, Modal, Pressable, ScrollView } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Control, Radius, Space, Typography } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { resolveSizeGuide, resolveListedGuideSize, type FootwearChartChoice } from '../../domain/sizeGuide';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';

import { useSafeOpenURL } from '../../hooks/useSafeOpenURL';

// ── Component ────────────────────────────────────────────────────────────────

export interface SizeGuideSheetProps {
  visible: boolean;
  category?: string | null;
  brand?: string | null;
  currentSize?: string | null;
  onClose: () => void;
}

export function SizeGuideSheet({
  visible,
  category,
  brand,
  currentSize,
  onClose }: SizeGuideSheetProps) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const [chart, setChart] = useState<FootwearChartChoice | null>(null);
  const openURL = useSafeOpenURL();
  useEffect(() => { setChart(null); }, [visible, category, brand, currentSize]);
  const guide = useMemo(() => resolveSizeGuide(category, brand, chart), [category, brand, chart]);
  const listedSize = useMemo(() => resolveListedGuideSize(guide, currentSize), [guide, currentSize]);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close size guide">
        <Pressable
          style={[styles.sheet, { backgroundColor: colors.background }]}
          onPress={(e) => e.stopPropagation()}
        accessibilityRole="button"
        >
          <View style={[styles.handle, { backgroundColor: colors.border }]} />

          <View style={styles.header}>
            <View style={styles.headerLeft}>
              <Text style={[styles.title, { color: colors.textPrimary }]}>
                Size guide
              </Text>
            </View>
            <Pressable
              onPress={onClose}
              hitSlop={12}
              accessibilityRole="button"
              accessibilityLabel="Close size guide"
            >
              <Text style={[styles.closeText, { color: colors.brand }]}>Done</Text>
            </Pressable>
          </View>

          {guide ? (
            <>
              <Text style={[styles.guideTitle, { color: colors.textSecondary }]}>
                {guide.title}
              </Text>
              {currentSize ? <Text style={[styles.listedSize, { color: colors.textSecondary }]}>Listed size: {currentSize}</Text> : null}
              <ScrollView style={styles.scroll} showsVerticalScrollIndicator={false}>
                {guide.chartChoices ? (
                  <View style={styles.chartChoices}>
                    {guide.chartChoices.map((choice) => (
                      <Pressable key={choice.key} onPress={() => setChart(choice.key)}
                        accessibilityRole="button" accessibilityState={{ selected: chart === choice.key }}
                        style={({ pressed }) => [styles.chartChoice, { borderBottomColor: chart === choice.key ? colors.textPrimary : 'transparent', opacity: pressed ? 0.6 : 1 }]}>
                        <Text style={{ color: chart === choice.key ? colors.textPrimary : colors.textSecondary, fontFamily: Typography.family.semibold }}>{choice.label}</Text>
                      </Pressable>
                    ))}
                  </View>
                ) : null}
                {guide.note ? <Text style={[styles.listedSize, { color: colors.textSecondary }]}>{guide.note}</Text> : null}
                {/* Measurement table — flat with hairline separators.
                    Per AGENTS.md: flat canvas, hairlines are the default
                    utility structure. No bordered card container. */}
                <View style={styles.table}>
                  <View
                    style={[
                      styles.tableHeader,
                      { backgroundColor: colors.surface, borderBottomColor: colors.borderSubtle },
                    ]}
                  >
                    {guide.columns.map((col, colIdx) => (
                      <Text
                        key={col}
                        style={[
                          styles.tableHeaderText,
                          { color: colors.textMuted },
                          colIdx === 0 && styles.tableHeaderFirstCol,
                        ]}
                      >
                        {col}
                      </Text>
                    ))}
                  </View>
                  {guide.rows.map((row, rowIdx) => {
                    const isCurrentRow = listedSize != null && row.size.toLowerCase() === listedSize;
                    const isLastRow = rowIdx === guide.rows.length - 1;
                    return (
                      <View
                        key={`${row.size}-${rowIdx}`}
                        style={[
                          styles.tableRow,
                          { borderBottomColor: colors.borderSubtle },
                          rowIdx % 2 === 1 && !isCurrentRow && { backgroundColor: colors.surface },
                          isCurrentRow && { backgroundColor: colors.brandSubtle },
                          isLastRow && { borderBottomWidth: 0 },
                        ]}
                      >
                        <Text
                          style={[
                            styles.tableCell,
                            { color: colors.textPrimary },
                            styles.tableFirstCol,
                            isCurrentRow && { color: colors.brand, fontFamily: Typography.family.semibold },
                          ]}
                          >
                          {isCurrentRow ? `${row.size} · Listed` : row.size}
                        </Text>
                        {guide.columns.slice(1).map((col) => {
                          const key = col.toLowerCase().split(' ')[0];
                          const value = row.measurements[key] ?? row.measurements[col.toLowerCase()] ?? '—';
                          return (
                            <Text
                              key={col}
                              style={[
                                styles.tableCell,
                                { color: colors.textPrimary },
                                isCurrentRow && { color: colors.brand, fontFamily: Typography.family.semibold },
                              ]}
                                  >
                              {value}
                            </Text>
                          );
                        })}
                      </View>
                    );
                  })}
                </View>

                {/* How to measure tip */}
                <View style={[styles.measureTipRow, { borderTopColor: colors.borderSubtle }]}>
                  <Ionicons name="resize-outline" size={16} color={colors.brand} />
                  <Text style={[styles.measureTipText, { color: colors.textSecondary }]}>
                    {guide.measurementTip}
                  </Text>
                </View>

                {guide.source ? (
                  <Pressable accessibilityRole="link" accessibilityLabel={guide.source.label}
                    onPress={() => { if (guide.source) void openURL(guide.source.url, guide.source.label); }}
                    style={({ pressed }) => ({ minHeight: 44, justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}>
                    <Text style={{ color: colors.brand, fontFamily: Typography.family.semibold }}>{guide.source.label} ↗</Text>
                  </Pressable>
                ) : null}
                {/* Footer note */}
                <View style={styles.footerNote}>
                  <Ionicons name="information-circle-outline" size={14} color={colors.textMuted} />
                  <Text style={[styles.footerText, { color: colors.textMuted }]}>
                    Standard retail references. Always check the item description for specific measurements.
                  </Text>
                </View>
              </ScrollView>
            </>
          ) : (
            <View style={styles.emptyState}>
              <View style={[styles.emptyIconWrap, { backgroundColor: colors.surface }]}>
                <Ionicons name="resize-outline" size={32} color={colors.textMuted} />
              </View>
              <Text style={[styles.emptyTitle, { color: colors.textPrimary }]}>
                No size guide available
              </Text>
              <Text style={[styles.emptyText, { color: colors.textMuted }]}>
                Size guides are available for tops, bottoms, dresses, shoes, outerwear, bags, and jewellery.
              </Text>
            </View>
          )}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

export { resolveSizeGuide };

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  chartChoices: { flexDirection: 'row', gap: Space.lg, marginBottom: Space.sm },
  chartChoice: { minHeight: Control.row, justifyContent: 'center', borderBottomWidth: 2 },
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: colors.overlay },
  sheet: {
    borderTopLeftRadius: Radius.xl,
    borderTopRightRadius: Radius.xl,
    paddingBottom: Space.xl,
    maxHeight: '75%' },
  handle: {
    width: 36,
    height: 4,
    borderRadius: Radius.full,
    alignSelf: 'center',
    marginTop: Space.sm,
    marginBottom: Space.xs },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Space.md,
    paddingBottom: Space.sm,
    minHeight: 44 },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm },
  title: {
    fontSize: TypographyV2.sectionTitle.size,
    lineHeight: TypographyV2.sectionTitle.lineHeight,
    fontFamily: TypographyV2.sectionTitle.fontFamily,
    letterSpacing: TypographyV2.sectionTitle.letterSpacing },
  closeText: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily },
  guideTitle: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    paddingHorizontal: Space.md,
    paddingBottom: Space.sm },
  listedSize: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    marginHorizontal: Space.md,
    marginBottom: Space.sm,
  },
  scroll: {
    paddingHorizontal: Space.md },
  // ── Table — flat with hairline separators ──
  table: {
    borderRadius: Radius.md,
    overflow: 'hidden' },
  tableHeader: {
    flexDirection: 'row',
    paddingVertical: Space.sm,
    paddingHorizontal: Space.sm,
    borderBottomWidth: StyleSheet.hairlineWidth },
  tableHeaderText: {
    flex: 1,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    textTransform: 'uppercase' },
  tableHeaderFirstCol: {
    flex: 0.7 },
  tableRow: {
    flexDirection: 'row',
    paddingVertical: Space.sm + 2,
    paddingHorizontal: Space.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    minHeight: 44 },
  tableCell: {
    flex: 1,
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
    fontVariant: ['tabular-nums'] },
  tableFirstCol: {
    flex: 0.7,
    fontFamily: Typography.family.semibold },
  // ── Tips and notes ──
  measureTipRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Space.xs + 2,
    paddingHorizontal: Space.sm,
    paddingTop: Space.md,
    marginTop: Space.xs,
    borderTopWidth: StyleSheet.hairlineWidth },
  measureTipText: {
    flex: 1,
    fontSize: TypographyV2.metaCopy.size,
    lineHeight: TypographyV2.metaCopy.lineHeight,
    fontFamily: TypographyV2.metaCopy.fontFamily },
  footerNote: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Space.xs + 2,
    paddingTop: Space.md,
    paddingBottom: Space.lg },
  footerText: {
    flex: 1,
    fontSize: TypographyV2.metaCopy.size,
    lineHeight: TypographyV2.metaCopy.lineHeight,
    fontFamily: TypographyV2.metaCopy.fontFamily },
  // ── Empty state ──
  emptyState: {
    paddingHorizontal: Space.md,
    paddingVertical: Space.xl,
    alignItems: 'center' },
  emptyIconWrap: {
    width: 56,
    height: 56,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Space.md },
  emptyTitle: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    marginBottom: Space.xs },
  emptyText: {
    fontSize: TypographyV2.metaCopy.size,
    lineHeight: TypographyV2.metaCopy.lineHeight,
    fontFamily: TypographyV2.metaCopy.fontFamily,
    textAlign: 'center' } });
