import React from 'react';
import { View, ScrollView, Text } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAppTheme } from '../../../theme/ThemeContext';
import { OverflowItem } from '../../canvas/OverflowMenu';
import type { getOverflowTools } from '../../core/toolRegistry';
import type { CreatorGlyphName } from '../../controls/CreatorGlyph';
import { lookComposerStyles as styles } from '../LookComposerStyles';
import { AnimatedPressable } from '../../../components/AnimatedPressable';
import { ExportQualityPicker, type ExportQuality } from '../../export/ExportQualityPicker';
import { lookVideoSaveSignal, useProgressSignal } from '../../export/progressSignal';
import { ExportProgressBar } from '../../export/ExportProgress';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import { ToolShortcutPanel } from '../../controls/ToolShortcutPanel';
import type { ContextToolRailModel } from '../../controls/ContextToolRail';
import { AppIcon } from '../../../components/common/AppIcon';
import { SheetContainer } from '../../shared/CreatorAnimations';
// ── Global overflow groups ────────────────────────────────────────────
// Grouped like the Poster composer's overflow sheet: Canvas, Project,
// Accessibility, Help. Context tools render above these.
export type GlobalOverflowItem = {
  id: string;
  icon: React.ComponentProps<typeof Ionicons>['name'];
  /** Purpose-built creator glyph — wins over `icon` when present, same as
   *  the context-tool rows above. */
  glyph?: CreatorGlyphName;
  /** Truthful selected state (e.g. Safe Area on) — draws the glyph's filled
   *  variant and the trailing check. */
  selected?: boolean;
  label: string;
  disabled?: boolean;
  /**
   * Rows whose work the sheet itself has to show — a running save and its
   * progress — keep the sheet open, because that is where the progress is
   * visible and where the control to stop it lives. Every other row closes the
   * sheet because it hands off to another surface.
   */
  keepSheetOpen?: boolean;
  onPress: () => void;
};

export type GlobalOverflowGroup = {
  id: string;
  items: GlobalOverflowItem[];
};

// ── Overflow menu (presentational) ──────────────────────────────────
// The Look composer's "More" surface, on the same sheet engine as the
// Poster composer's overflow (SheetContainer): grabber, swipe-to-dismiss,
// backdrop, Android-back and focus return come from the engine, and both
// composers' More sheets now share one chrome grammar instead of the Look
// carrying a bespoke floating dropdown.
//
// REA grounding (2026-12-15, rea 6.3.0): Instagram 454.0.0.54.77 chrome
// classes (ClipsViewerActionBar / FloatingStoriesCollapsedPillView) and
// TikTok 40.6.3 creation assets (per-operation feedback lotties) confirm
// the editor's overflow is a dismissible bottom surface over media, not a
// shadowed panel pinned away from its trigger — the dropdown this replaces
// opened at the top of the screen from a bottom-rail control.
export function LookOverflowMenu({
  showOverflow,
  overflowContextTools,
  globalOverflowGroups,
  exportQuality,
  shortcuts,
  onExportQualityChange,
  showExportQuality,
  setShowOverflow,
  colors }: {
  showOverflow: boolean;
  overflowContextTools: ReturnType<typeof getOverflowTools>;
  globalOverflowGroups: GlobalOverflowGroup[];
  /** G7 export tier — persistent row so the choice is visible before
   *  the user commits to a quality level. */
  exportQuality: ExportQuality;
  shortcuts?: ContextToolRailModel['shortcuts'];
  onExportQualityChange: (quality: ExportQuality) => void;
  showExportQuality: boolean;
  setShowOverflow: (show: boolean) => void;
  colors: ReturnType<typeof useAppTheme>['colors'];
}) {
  const { t } = useAppTranslation('creator');
  // The save's progress is owned by useLookVideoSave — a different subtree
  // than this menu — so it arrives through the shared signal. The generated
  // Stop row already carries the percent in its label; the bar rendered
  // under it is the determinate affordance for the same work, not a second
  // readout.
  const videoSaveSignal = useProgressSignal(lookVideoSaveSignal);
  const videoSavePct = videoSaveSignal.active ? videoSaveSignal.progress : null;
  return (
    // Engine-correct mounting: the sheet stays mounted with `visible`
    // toggling so the exit animation plays and Android back / swipe /
    // backdrop all route through the engine's one dismiss path — the same
    // pattern LookSheetHost uses for every hosted sheet.
    <SheetContainer
      visible={showOverflow}
      onClose={() => setShowOverflow(false)}
      maxHeight={0.68}
    >
      <View style={[styles.overflowHeader, { borderBottomColor: colors.border }]}>
        <AnimatedPressable
          onPress={() => setShowOverflow(false)}
          style={styles.overflowClose}
          accessibilityRole="button"
          accessibilityLabel={t('composer.closeTools')}
          accessibilityHint={t('composer.closeToolsHint')}
        >
          {/* Themed sheet chrome — the sheet surface follows the app
              theme, so scrim (white) chrome would vanish on light themes. */}
          <AppIcon concept="close" size="standard" color="textPrimary" decorative />
        </AnimatedPressable>
      </View>
      <ScrollView showsVerticalScrollIndicator={false} style={styles.overflowScrollContent}>
        {shortcuts && <ToolShortcutPanel model={shortcuts} />}
        {showExportQuality && (
          <View style={styles.overflowQualityRow}>
            <ExportQualityPicker value={exportQuality} onChange={onExportQualityChange} />
          </View>
        )}
        {/* Danger-last ordering inside the section: the destructive
            row always lands at the bottom of its group (IG/Depop menu
            grammar), regardless of where the registry listed it. */}
        {[...overflowContextTools.filter((tool) => !tool.id.endsWith('-delete')),
          ...overflowContextTools.filter((tool) => tool.id.endsWith('-delete'))].map((tool) => (
          <OverflowItem
            key={tool.id}
            icon={tool.icon}
            glyph={tool.glyph}
            label={tool.label}
            disabled={tool.disabled}
            danger={tool.id.endsWith('-delete')}
            colors={colors}
            onPress={() => { tool.onPress(); setShowOverflow(false); }}
          />
        ))}
        {(showExportQuality || overflowContextTools.length > 0) && (
          <View style={[styles.overflowSectionDivider, { backgroundColor: colors.border }]} />
        )}
        {globalOverflowGroups.map((group, groupIndex) => (
          <View
            key={group.id}
            style={[styles.overflowGroup, groupIndex > 0 && styles.overflowGroupGap]}
          >
            {group.items.map((item) => {
              if (item.disabled) {
                return (
                  <View key={item.id} style={styles.overflowStatus}>
                    <AppIcon name={item.icon} size="standard" color="textSecondary" decorative />
                    <Text
                      style={[styles.overflowStatusText, { color: colors.textSecondary }]}
                      accessibilityLiveRegion="polite"
                    >
                      {item.label}
                    </Text>
                  </View>
                );
              }
              const isVideoSaveStop = item.id === 'look-stop-video-save';
              return (
                <View key={item.id}>
                  <OverflowItem
                    icon={item.icon}
                    glyph={item.glyph}
                    selected={item.selected}
                    label={item.label}
                    onPress={() => {
                      // Read the intent before the press: a row that keeps the
                      // sheet open is asking to keep showing its own work.
                      const keepSheetOpen = item.keepSheetOpen === true;
                      item.onPress();
                      if (!keepSheetOpen) setShowOverflow(false);
                    }}
                    colors={colors}
                  />
                  {isVideoSaveStop && videoSavePct != null && (
                    <View style={styles.overflowItemProgress}>
                      <ExportProgressBar
                        progress={videoSavePct}
                        trackColor={colors.border}
                        fillColor={colors.brand}
                        accessibilityLabel={t('look.overflow.savingVideoProgress', {
                          pct: Math.round(videoSavePct * 100),
                          defaultValue: 'Saving video {{pct}}%',
                        })}
                        height={2}
                      />
                    </View>
                  )}
                </View>
              );
            })}
          </View>
        ))}
      </ScrollView>
    </SheetContainer>
  );
}
