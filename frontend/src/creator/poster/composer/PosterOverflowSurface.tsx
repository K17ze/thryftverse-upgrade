/**
 * PosterOverflowSurface — the "More" tools overflow sheet of the Poster
 * composer.
 *
 * Extracted from PosterComposerScreen (pure extraction — no visual or
 * behavioral change). Renders the actual overflow tools from the active
 * context's ToolGroup (Draw, Timeline, Cutout, Animation, etc.) plus
 * persistent items (Accessibility, Help) that aren't in the tool groups.
 * This replaced the former hardcoded list that ignored the
 * ContextToolRail's overflowTools array — tools moved to overflow are now
 * actually accessible.
 *
 * Also exports `buildPosterOverflowSections`, the pure section builder
 * previously a `useMemo` in the screen.
 */
import React from 'react';
import { View, Text, ScrollView, type ViewStyle, type TextStyle } from 'react-native';
import { AppIcon } from '../../../components/common/AppIcon';
import { AnimatedPressable } from '../../../components/AnimatedPressable';
import { Control } from '../../../theme/designTokens';
import type { ThemeColors } from '../../../theme/ThemeContext';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import { SheetContainer } from '../../shared/CreatorAnimations';
import { OverflowItem } from '../../canvas/OverflowMenu';
import { ExportQualityPicker } from '../../export/ExportQualityPicker';
import type { ExportQuality } from '../../export/ExportQualityPicker';
import type { ToolDefinition } from '../../core/toolRegistry';
import type { ActiveSheet } from '../useActiveSheet';

// ── Types ────────────────────────────────────────────────────────────

/**
 * One titled group of overflow tools (Advanced editing / Accessibility /
 * Project). Empty sections are dropped by the builder.
 */
export interface PosterOverflowSection {
  title: 'Advanced editing' | 'Accessibility' | 'Project';
  tools: ToolDefinition[];
}

export interface PosterOverflowSectionsInput {
  /** Overflow tools from the active context's ToolGroup. */
  activeOverflowTools: ToolDefinition[];
  hasMultipleFrames: boolean;
  /** Whether the export service can render the active page. */
  canExportDraft: boolean;
  /** Exports the active page to the camera roll. */
  handleExportDraftImage: () => void;
  /** Opens the frame organizer tray. */
  setShowFrameTray: (visible: boolean) => void;
  /** Resolves `creator` namespace keys for injected tool labels/a11y. */
  t: ReturnType<typeof useAppTranslation>['t'];
}

/**
 * The subset of the screen's StyleSheet styles the overflow renders. The
 * parent passes its full `styles` object; only these keys are read.
 */
export interface PosterOverflowSurfaceStyles {
  overflowHeader: ViewStyle;
  overflowClose: ViewStyle;
  overflowScrollContent: ViewStyle;
  overflowGroup: ViewStyle;
  overflowGroupGap: ViewStyle;
  overflowSectionTitle: TextStyle;
}

export interface PosterOverflowSurfaceProps {
  /** Screen styles (the parent's full createStyles() object). */
  styles: PosterOverflowSurfaceStyles;
  /** Theme colors. */
  colors: ThemeColors;
  /** Closes the sheet (backdrop, close button, and after each tool tap). */
  closeSheet: () => void;
  /** Opens a mutually-exclusive sheet (a11y editors, help). */
  openSheet: (sheet: Exclude<ActiveSheet, null>) => void;
  /** Titled tool sections built by buildPosterOverflowSections. */
  overflowSections: PosterOverflowSection[];
  /** Destructive tools (Delete) rendered last with danger styling. */
  overflowDestructive: ToolDefinition[];
  /** Export tier for the draft-export row (G7); picker renders when set. */
  exportQuality?: ExportQuality | null;
  onExportQualityChange?: (quality: ExportQuality) => void;
}

// ── Section builder ──────────────────────────────────────────────────

export function buildPosterOverflowSections({
  activeOverflowTools,
  hasMultipleFrames,
  canExportDraft,
  handleExportDraftImage,
  setShowFrameTray,
  t,
}: PosterOverflowSectionsInput): PosterOverflowSection[] {
  const sectionFor = (id: string): 'Advanced editing' | 'Accessibility' | 'Project' => {
    if (['draw', 'replace', 'crop', 'adjust', 'effects', 'auto', 'cutout', 'animation', 'speed-curve', 'reverse', 'freeze-frame', 'audio-fade', 'duplicate', 'delete', 'edit-clip'].includes(id)) {
      return 'Advanced editing';
    }
    if (['move-precisely', 'arrange-precisely', 'safe-zone', 'a11yMove', 'a11yZOrder', 'layers'].includes(id)) {
      return 'Accessibility';
    }
    return 'Project';
  };
  const tools: ToolDefinition[] = [
    ...(hasMultipleFrames
      ? [
          ...activeOverflowTools.filter((tool) => tool.id !== 'delete'),
          {
            id: 'manage-frames',
            label: t('composer.overflowManageFrames'),
            icon: 'albums-outline' as const,
            onPress: () => { setShowFrameTray(true); },
            accessibilityLabel: t('composer.overflowManageFrames'),
            accessibilityHint: t('composer.overflowManageFramesHint'),
          },
        ]
      : activeOverflowTools.filter((tool) => tool.id !== 'delete')),
    // Export-without-posting (Edits parity). Image frames only — the
    // control is omitted entirely when the export service can't render
    // the content (e.g. video without the native module).
    ...(canExportDraft
      ? [{
          id: 'export-draft',
          label: t('composer.overflowExportImage'),
          icon: 'download-outline' as const,
          onPress: () => { void handleExportDraftImage(); },
          accessibilityLabel: t('composer.overflowExportImage'),
          accessibilityHint: t('composer.overflowExportImageHint'),
        }]
      : []),
  ];
  return (['Advanced editing', 'Accessibility', 'Project'] as const)
    .map((title) => ({
      title,
      tools: tools.filter((tool) => sectionFor(tool.id) === title),
    }))
    .filter((section) => section.tools.length > 0);
}

// ── Component ────────────────────────────────────────────────────────

export function PosterOverflowSurface({
  styles,
  colors,
  closeSheet,
  openSheet,
  overflowSections,
  overflowDestructive,
  exportQuality,
  onExportQualityChange,
}: PosterOverflowSurfaceProps) {
  const { t } = useAppTranslation('creator');
  const sectionTitle = (title: PosterOverflowSection['title']): string =>
    title === 'Advanced editing'
      ? t('composer.overflowAdvanced')
      : title === 'Accessibility'
        ? t('composer.overflowAccessibility')
        : t('composer.overflowProject');
  // One sheet template owns the chrome: SheetChrome.radius top corners,
  // the 32x4 grabber, the themed overlay scrim, the slide-up entrance and
  // swipe-to-dismiss. This surface used to hand-roll all of it (and drew a
  // different scrim and a 16px radius doing so).
  return (
    <SheetContainer visible onClose={closeSheet} maxHeight={0.68}>
      <View style={styles.overflowHeader}>
          <AnimatedPressable
            onPress={closeSheet}
            style={styles.overflowClose}
            accessibilityRole="button"
            accessibilityLabel={t('composer.closeTools')}
            accessibilityHint={t('composer.closeToolsHint')}
            hitSlop={Control.glyphHitSlop}>
            {/* Themed sheet chrome — the sheet surface follows the app
                theme, so scrim (white) chrome would vanish on light themes. */}
            <AppIcon concept="close" size="standard" color="textPrimary" decorative />
          </AnimatedPressable>
        </View>
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.overflowScrollContent}
          keyboardShouldPersistTaps="handled"
        >
          {exportQuality != null && onExportQualityChange && (
            <View style={[styles.overflowGroup, styles.overflowGroupGap]}>
              <ExportQualityPicker
                value={exportQuality}
                onChange={onExportQualityChange}
              />
            </View>
          )}
          {overflowSections.map((section, sectionIndex) => (
            <View
              key={section.title}
              style={[styles.overflowGroup, sectionIndex > 0 && styles.overflowGroupGap]}
            >
              <Text style={[styles.overflowSectionTitle, { color: colors.textMuted }]}>
                {sectionTitle(section.title)}
              </Text>
              {section.tools.map((tool) => (
                <OverflowItem
                  key={tool.id}
                  icon={tool.icon}
                  glyph={tool.glyph}
                  label={tool.label}
                  selected={tool.active}
                  disabled={tool.disabled}
                  onPress={() => { tool.onPress(); closeSheet(); }}
                />
              ))}
            </View>
          ))}
          <View style={[styles.overflowGroup, styles.overflowGroupGap]}>
            <Text style={[styles.overflowSectionTitle, { color: colors.textMuted }]}>{t('composer.overflowAccessibility')}</Text>
            <OverflowItem
              icon="accessibility-outline"
              label={t('composer.movePrecisely')}
              onPress={() => { openSheet('a11yMove'); closeSheet(); }}
            />
            <OverflowItem
              icon="swap-vertical-outline"
              glyph="arrange"
              label={t('composer.arrangePrecisely')}
              onPress={() => { openSheet('a11yZOrder'); closeSheet(); }}
            />
            <OverflowItem
              icon="resize-outline"
              label={t('composer.resizeRotate')}
              onPress={() => { openSheet('a11yTransform'); closeSheet(); }}
            />
          </View>
          <View style={[styles.overflowGroup, styles.overflowGroupGap]}>
            <Text style={[styles.overflowSectionTitle, { color: colors.textMuted }]}>{t('composer.overflowProject')}</Text>
            <OverflowItem
              icon="help-circle-outline"
              label={t('composer.helpShortcuts')}
              onPress={() => { openSheet('help'); closeSheet(); }}
            />
          </View>
          {overflowDestructive.length > 0 && (
            <View style={[styles.overflowGroup, styles.overflowGroupGap]}>
              <Text style={[styles.overflowSectionTitle, { color: colors.textMuted }]}>{t('composer.overflowAdvanced')}</Text>
              {overflowDestructive.map((tool) => (
                <OverflowItem
                  key={tool.id}
                  icon={tool.icon}
                  glyph={tool.glyph}
                  label={tool.label}
                  disabled={tool.disabled}
                  danger
                  onPress={() => { tool.onPress(); closeSheet(); }}
                />
              ))}
            </View>
          )}
        </ScrollView>
    </SheetContainer>
  );
}
