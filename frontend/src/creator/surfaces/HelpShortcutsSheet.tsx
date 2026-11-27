/**
 * HelpShortcutsSheet — discoverability sheet for creator keyboard shortcuts.
 *
 * Per spec 09 (Visual System / Motion / Accessibility): existing
 * desktop/tablet shortcuts are useful. Add discoverability under
 * Help/Shortcuts rather than requiring memory.
 *
 * Lists the real keyboard handlers that exist in the poster + look
 * composer screens. Per AGENTS.md §11 (truthful UI), only shortcuts that
 * actually perform an action are documented — no fabricated entries.
 */
import React from 'react';
import { View, Text, StyleSheet, ScrollView } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppIcon } from '../../components/common/AppIcon';
import { CreatorGlyph, IONICONS_MATCH_STROKE, type CreatorGlyphName } from '../controls/CreatorGlyph';
import { IconSize } from '../../theme/iconTokens';
import { SheetContainer } from '../shared/CreatorAnimations';
import { AnimatedPressable } from '../../components/AnimatedPressable';
import { ButtonGeometry, Control, Space, Radius, FontFamily, LetterSpacing } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { useAppTheme } from '../../theme/ThemeContext';
import { useHaptic } from '../../hooks/useHaptic';
import { useAppTranslation } from '../../i18n/useAppTranslation';

export interface HelpShortcutsSheetProps {
  visible: boolean;
  onClose: () => void;
}

// ── Shortcut data ───────────────────────────────────────────────────
// Only shortcuts that actually exist in the composer keyboard handlers
// are listed here (AGENTS.md §11 — truthful UI).

interface ShortcutEntry {
  keys: string;
  /** i18n key under the `helpShortcuts` group (creator namespace). */
  labelKey: string;
}

interface ShortcutCategory {
  /** i18n key under the `helpShortcuts` group (creator namespace). */
  titleKey: string;
  /** Ionicons name, or a purpose-built CreatorGlyph via `glyph`. */
  icon: React.ComponentProps<typeof Ionicons>['name'];
  glyph?: CreatorGlyphName;
  entries: ShortcutEntry[];
}

const CATEGORIES: ShortcutCategory[] = [
  {
    titleKey: 'helpShortcuts.categories.navigation',
    icon: 'navigate-outline',
    entries: [
      { keys: 'Esc', labelKey: 'helpShortcuts.entries.esc' },
    ] },
  {
    titleKey: 'helpShortcuts.categories.editing',
    icon: 'create-outline',
    glyph: 'edit',
    entries: [
      { keys: 'Delete', labelKey: 'helpShortcuts.entries.delete' },
      { keys: '⌫', labelKey: 'helpShortcuts.entries.backspace' },
    ] },
  {
    titleKey: 'helpShortcuts.categories.tools',
    icon: 'construct-outline',
    entries: [
      // No tool-switching keyboard shortcuts exist yet — the tool rail
      // is the primary input. Documented honestly per AGENTS.md §11.
      { keys: '—', labelKey: 'helpShortcuts.entries.toolRail' },
    ] },
  {
    titleKey: 'helpShortcuts.categories.history',
    icon: 'time-outline',
    glyph: 'timer',
    entries: [
      { keys: '⌘Z', labelKey: 'helpShortcuts.entries.undo' },
      { keys: '⌘⇧Z', labelKey: 'helpShortcuts.entries.redo' },
    ] },
];

export function HelpShortcutsSheet({ visible, onClose }: HelpShortcutsSheetProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('creator');
  const haptic = useHaptic();

  const handleClose = () => {
    haptic.light();
    onClose();
  };

  return (
    <SheetContainer visible={visible} onClose={handleClose} maxHeight={0.78}>
      <View style={styles.container}>
        {/* Header */}
        <View style={styles.header}>
          <View style={styles.headerText}>
            <Text style={[styles.title, { color: colors.textPrimary }]}>
              {t('helpShortcuts.title')}
            </Text>
            <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
              {t('helpShortcuts.subtitle')}
            </Text>
          </View>
        </View>

        {/* Shortcut categories */}
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          {CATEGORIES.map((cat) => (
            <View key={cat.titleKey} style={styles.category}>
              <View style={styles.categoryHeader}>
                {cat.glyph ? (
                  <CreatorGlyph name={cat.glyph} size={IconSize.sm} color={colors.textSecondary} strokeWidth={IONICONS_MATCH_STROKE} />
                ) : (
                  <AppIcon name={cat.icon} size="sm" color="textSecondary" decorative />
                )}
                <Text style={[styles.categoryTitle, { color: colors.textSecondary }]}>
                  {t(cat.titleKey)}
                </Text>
              </View>
              <View style={styles.entryList}>
                {cat.entries.map((entry, i) => (
                  <View
                    key={`${cat.titleKey}-${entry.keys}-${i}`}
                    style={[
                      styles.entryRow,
                      i < cat.entries.length - 1 && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.borderSubtle },
                    ]}
                  >
                    <Text style={[styles.entryLabel, { color: colors.textPrimary }]}>
                      {t(entry.labelKey)}
                    </Text>
                    <Text style={[styles.keyText, { color: colors.textSecondary }]}>
                      {entry.keys}
                    </Text>
                  </View>
                ))}
              </View>
            </View>
          ))}
        </ScrollView>

        {/* Got it button */}
        <View style={styles.footer}>
          <AnimatedPressable
            onPress={handleClose}
            style={[styles.gotItBtn, { backgroundColor: colors.brand }]}
            accessibilityLabel={t('helpShortcuts.closeA11y')}
            accessibilityHint={t('helpShortcuts.closeHint')}
            accessibilityRole="button"
          >
            <Text style={[styles.gotItText, { color: colors.surface }]}>
              {t('helpShortcuts.close')}
            </Text>
          </AnimatedPressable>
        </View>
      </View>
    </SheetContainer>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: Space.md },
  header: {
    paddingVertical: Space.sm },
  headerText: {
    flex: 1 },
  title: {
    fontFamily: FontFamily.bold,
    fontSize: TypographyV2.sectionTitle.size,
    lineHeight: TypographyV2.sectionTitle.lineHeight,
    letterSpacing: TypographyV2.sectionTitle.letterSpacing },
  subtitle: {
    fontFamily: FontFamily.regular,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    marginTop: Space.xxs },
  scroll: {
    marginTop: Space.sm },
  scrollContent: {
    paddingBottom: Space.lg },
  category: {
    marginBottom: Space.md },
  categoryHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    marginBottom: Space.xs,
    paddingHorizontal: Space.xs },
  categoryTitle: {
    fontFamily: FontFamily.semibold,
    fontSize: TypographyV2.label.size,
    lineHeight: TypographyV2.label.lineHeight,
    letterSpacing: TypographyV2.label.letterSpacing,
    textTransform: 'uppercase' },
  entryList: {
    overflow: 'hidden' },
  entryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: Space.sm,
    paddingHorizontal: Space.xs,
    minHeight: Control.row },
  entryLabel: {
    flex: 1,
    fontFamily: FontFamily.regular,
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight },
  keyText: {
    fontFamily: FontFamily.semibold,
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    letterSpacing: 0.2 },
  footer: {
    paddingTop: Space.sm,
    paddingBottom: Space.xs },
  gotItBtn: {
    height: ButtonGeometry.lg.minHeight, // ButtonGeometry.lg (48): this button's radius and label already match that rung - only the height was off-grid at 50,
    borderRadius: Radius.lg,
    alignItems: 'center',
    justifyContent: 'center' },
  gotItText: {
    fontFamily: FontFamily.semibold,
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    letterSpacing: LetterSpacing.wide } });
