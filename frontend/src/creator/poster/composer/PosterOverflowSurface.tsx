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
import React, { useMemo } from 'react';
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
import { ToolShortcutPanel } from '../../controls/ToolShortcutPanel';
import type { ContextToolRailModel } from '../../controls/ContextToolRail';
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
  /**
   * Ids of tools already rendered on the rail. The sheet never repeats
   * them — the rail is the primary surface, "More" is for what didn't
   * fit. `getOverflowTools` already dedups against rail-visible primary
   * ids; this is the builder-side guarantee for any other caller.
   */
  primaryToolIds?: readonly string[];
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
  overflowQualityRow: ViewStyle;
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
  /** Set of tool IDs currently visible on the rail, to be excluded from overflow. */
  visibleToolIds: Set<string>;
  shortcuts?: ContextToolRailModel['shortcuts'];
}

// ── Section builder ──────────────────────────────────────────────────

export function buildPosterOverflowSections({
  activeOverflowTools,
  primaryToolIds,
  hasMultipleFrames,
  canExportDraft,
  handleExportDraftImage,
  setShowFrameTray,
  t,
}: PosterOverflowSectionsInput): PosterOverflowSection[] {
  const sectionFor = (id: string): 'Advanced editing' | 'Accessibility' | 'Project' => {
    if (['draw', 'replace', 'crop', 'adjust', 'effects', 'auto', 'cutout', 'animation', 'speed-curve', 'reverse', 'freeze-frame', 'audio-fade', 'captions', 'duplicate', 'delete', 'edit-clip'].includes(id)) {
      return 'Advanced editing';
    }
    if (['move-precisely', 'arrange-precisely', 'safe-zone', 'a11yMove', 'a11yZOrder', 'a11yTransform', 'layers'].includes(id)) {
      return 'Accessibility';
    }
    return 'Project';
  };
  // Dedup on id only — never on label. Labels are `t()` output, so two
  // tools sharing a translation (or a future locale collision) must both
  // survive; ids are the stable identity.
  const railIds = new Set(primaryToolIds ?? []);
  const seenToolIds = new Set<string>();
  const contextTools = activeOverflowTools.filter((tool) => {
    if (railIds.has(tool.id) || seenToolIds.has(tool.id)) return false;
    seenToolIds.add(tool.id);
    return true;
  });
  const tools: ToolDefinition[] = [
    ...(hasMultipleFrames
      ? [
          ...contextTools.filter((tool) => tool.id !== 'delete'),
          {
            id: 'manage-frames',
            label: t('composer.overflowManageFrames'),
            icon: 'albums-outline' as const,
            onPress: () => { setShowFrameTray(true); },
            accessibilityLabel: t('composer.overflowManageFrames'),
            accessibilityHint: t('composer.overflowManageFramesHint'),
          },
        ]
      : contextTools.filter((tool) => tool.id !== 'delete')),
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

// ── Section assembly ─────────────────────────────────────────────────
// The sheet's titled groups are assembled in ONE place so titles can
// never repeat: context sections, the persistent precision editors and
// help, and the destructive tail all merge into the canonical
// Advanced editing → Accessibility → Project order. Previously the
// component appended hardcoded "Accessibility" and "Project" groups
// after the built sections, so a context that already bucketed tools
// into those titles rendered two identical headings.

/** A persistent, sheet-owned tool injected into a titled section. */
export interface PosterOverflowPersistentTool {
  title: PosterOverflowSection['title'];
  tool: ToolDefinition;
}

export interface AssemblePosterOverflowSectionsOptions {
  /** Destructive tools — appended last inside 'Advanced editing'. */
  destructive?: ToolDefinition[];
  /** Sheet-owned tools (precision editors, help) merged by title. */
  persistent?: PosterOverflowPersistentTool[];
  /**
   * Tool ids promoted onto the rail (pinned tools). A promoted tool is
   * already one tap away on the rail, so the sheet omits it — the same
   * dedup the rail applies to its own primary list.
   */
  excludeToolIds?: ReadonlySet<string>;
}

/**
 * Merges built sections + persistent + destructive tools into the final
 * titled groups. Guarantees unique section titles (canonical order) and
 * unique tool ids within the sheet.
 */
export function assemblePosterOverflowSections(
  sections: PosterOverflowSection[],
  {
    destructive = [],
    persistent = [],
    excludeToolIds,
  }: AssemblePosterOverflowSectionsOptions = {},
): PosterOverflowSection[] {
  const byTitle = new Map<PosterOverflowSection['title'], ToolDefinition[]>();
  const push = (title: PosterOverflowSection['title'], tool: ToolDefinition) => {
    if (excludeToolIds?.has(tool.id)) return;
    const list = byTitle.get(title) ?? [];
    if (!list.some((existing) => existing.id === tool.id)) list.push(tool);
    byTitle.set(title, list);
  };
  for (const section of sections) {
    for (const tool of section.tools) push(section.title, tool);
  }
  for (const { title, tool } of persistent) push(title, tool);
  // Destructive rows always land at the foot of 'Advanced editing',
  // matching the danger-last menu grammar the sheet already followed.
  for (const tool of destructive) push('Advanced editing', tool);
  return (['Advanced editing', 'Accessibility', 'Project'] as const)
    .map((title) => ({ title, tools: byTitle.get(title) ?? [] }))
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
  visibleToolIds,
  shortcuts,
}: PosterOverflowSurfaceProps) {
  const { t } = useAppTranslation('creator');
  const sectionTitle = (title: PosterOverflowSection['title']): string =>
    title === 'Advanced editing'
      ? t('composer.overflowAdvanced')
      : title === 'Accessibility'
        ? t('composer.overflowAccessibility')
        : t('composer.overflowProject');

  // Persistent sheet-owned rows. The precision editors and help are not
  // context tools — they belong to every poster context — so they are
  // authored here and merged into their titled sections by
  // assemblePosterOverflowSections rather than rendered as extra groups
  // with duplicate titles.
  const persistentTools = useMemo<PosterOverflowPersistentTool[]>(() => [
    {
      title: 'Accessibility',
      tool: {
        id: 'a11y-move',
        label: t('composer.movePrecisely'),
        icon: 'accessibility-outline',
        onPress: () => { openSheet('a11yMove'); },
        accessibilityLabel: t('composer.movePrecisely'),
      },
    },
    {
      title: 'Accessibility',
      tool: {
        id: 'a11y-zorder',
        label: t('composer.arrangePrecisely'),
        icon: 'swap-vertical-outline',
        glyph: 'arrange',
        onPress: () => { openSheet('a11yZOrder'); },
        accessibilityLabel: t('composer.arrangePrecisely'),
      },
    },
    {
      title: 'Accessibility',
      tool: {
        id: 'a11y-transform',
        label: t('composer.resizeRotate'),
        icon: 'resize-outline',
        onPress: () => { openSheet('a11yTransform'); },
        accessibilityLabel: t('composer.resizeRotate'),
      },
    },
    {
      title: 'Project',
      tool: {
        id: 'help',
        label: t('composer.helpShortcuts'),
        icon: 'help-circle-outline',
        onPress: () => { openSheet('help'); },
        accessibilityLabel: t('composer.helpShortcuts'),
      },
    },
  ], [openSheet, t]);

  // Pinned tools promoted onto the rail must not also list under "More" —
  // the same dedup the rail applies to its own primary set.
  const dangerToolIds = useMemo(
    () => new Set(overflowDestructive.map((tool) => tool.id)),
    [overflowDestructive],
  );

  const visibleSections = useMemo(
    () => assemblePosterOverflowSections(overflowSections, {
      destructive: overflowDestructive,
      persistent: persistentTools,
      excludeToolIds: visibleToolIds,
    }),
    [overflowSections, overflowDestructive, persistentTools, visibleToolIds],
  );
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
          {shortcuts && <ToolShortcutPanel model={shortcuts} />}
          {exportQuality != null && onExportQualityChange && (
            <View style={[styles.overflowGroup, styles.overflowGroupGap, styles.overflowQualityRow]}>
              <ExportQualityPicker
                value={exportQuality}
                onChange={onExportQualityChange}
              />
            </View>
          )}
          {visibleSections.map((section, sectionIndex) => (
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
                  danger={dangerToolIds.has(tool.id)}
                  onPress={() => { tool.onPress(); closeSheet(); }}
                />
              ))}
            </View>
          ))}
        </ScrollView>
    </SheetContainer>
  );
}
