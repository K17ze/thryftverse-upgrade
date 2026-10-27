import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import Reanimated, { useAnimatedStyle } from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';
import { AppIcon } from '../../../components/common/AppIcon';
import { CreatorGlyph, IONICONS_MATCH_STROKE } from '../../controls/CreatorGlyph';
import { IconGrammar, Scrim } from '../../../theme/designTokens';
import { useAppTheme } from '../../../theme/ThemeContext';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import type { CreatorContextValue } from '../../studio/CreatorContext';
import type { CreatorLayer, CreatorPage } from '../../core/projectStore/composition';
import { PressScale } from '../../shared/CreatorAnimations';
import { useHaptic } from '../../../hooks/useHaptic';
import { lookComposerStyles as styles } from '../LookComposerStyles';

// ── Top bar (presentational) ────────────────────────────────────────
// Extracted from LookComposerScreen — pure relocation, no changes.
export function LookTopBar({
  topInset,
  chromeFadeStyle,
  isManipulating,
  multiSelectMode,
  exitMultiSelect,
  selectedLayerIds,
  page,
  selectLayers,
  haptic,
  selectedLayer,
  selectLayer,
  setShowOverflow,
  handleBack,
  isDirty,
  handleUndo,
  canUndo,
  undoLabel,
  handleRedo,
  canRedo,
  redoLabel,
  hasMultipleMedia,
  setInstantCutVisible,
  setShowPublish,
  colors }: {
  topInset: number;
  chromeFadeStyle: ReturnType<typeof useAnimatedStyle>;
  isManipulating: boolean;
  multiSelectMode: boolean;
  exitMultiSelect: () => void;
  selectedLayerIds: string[];
  page: CreatorPage;
  selectLayers: CreatorContextValue['selectLayers'];
  haptic: ReturnType<typeof useHaptic>;
  selectedLayer: CreatorLayer | null;
  selectLayer: CreatorContextValue['selectLayer'];
  setShowOverflow: (show: boolean) => void;
  handleBack: () => void;
  isDirty: boolean;
  handleUndo: () => void;
  canUndo: boolean;
  undoLabel: string | null;
  handleRedo: () => void;
  canRedo: boolean;
  redoLabel: string | null;
  hasMultipleMedia: boolean;
  setInstantCutVisible: React.Dispatch<React.SetStateAction<boolean>>;
  setShowPublish: (show: boolean) => void;
  colors: ReturnType<typeof useAppTheme>['colors'];
}) {
  const { t } = useAppTranslation('creator');
  return (
    <>
      {/* ── Top bar — minimal, neutral ─────────────────────────────── */}
      {/* Look uses a neutral top bar (not the full-bleed gradient scrim
          of Poster). Close · Undo · Redo on the left; Next on the right.
          During selection: Done · object label · More. */}
      <Reanimated.View style={[styles.topBarContainer, { paddingTop: topInset }, chromeFadeStyle]} pointerEvents={isManipulating ? 'none' : 'auto'}>
        <LinearGradient
          colors={Scrim.top.colors}
          locations={Scrim.top.locations}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        />
        <View style={styles.topBar}>
          <View style={styles.topBarRow}>
            {multiSelectMode ? (
              <>
                <PressScale
                  onPress={exitMultiSelect}
                  style={styles.topBtn}
                  accessibilityLabel={t('common:buttons.done')}
                  accessibilityHint={t('composer.exitMultiSelectHint')}
                  hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                >
                  <Text style={[styles.doneText, { color: colors.scrimTextPrimary }]}>{t('common:buttons.done')}</Text>
                </PressScale>

                <View style={styles.topCenter}>
                  <View style={[styles.selectionCountBadge, { backgroundColor: colors.brand }]}>
                    <Text style={[styles.selectionCountText, { color: colors.textInverse }]}>
                      {t('composer.selectedCount', { count: selectedLayerIds.length })}
                    </Text>
                  </View>
                </View>

                <View style={styles.topRight}>
                  <PressScale
                    onPress={() => {
                      haptic.light();
                      // Select all visible layers
                      const visible = (page?.layers ?? []).filter((l) => !l.hidden);
                      selectLayers(visible.map((l) => l.id));
                    }}
                    style={styles.topBtn}
                    accessibilityLabel={t('composer.selectAll')}
                    accessibilityHint={t('composer.selectAllHint')}
                    hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                  >
                    <AppIcon name="checkmark-done-outline" size="standard" color="scrimTextPrimary" decorative />
                  </PressScale>
                </View>
              </>
            ) : selectedLayer ? (
              <>
                <PressScale
                  onPress={() => { haptic.light(); selectLayer(null); }}
                  style={styles.topBtn}
                  accessibilityLabel={t('common:buttons.done')}
                  accessibilityHint={t('composer.deselectHint')}
                  hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                >
                  <Text style={[styles.doneText, { color: colors.scrimTextPrimary }]}>{t('common:buttons.done')}</Text>
                </PressScale>

                <View style={styles.topCenter} />

                <View style={styles.topRight}>
                  <PressScale
                    onPress={() => { haptic.light(); setShowOverflow(true); }}
                    style={styles.topBtn}
                    accessibilityLabel={t('composer.moreOptions')}
                    accessibilityHint={t('composer.moreOptionsHint')}
                    hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                  >
                    <AppIcon concept="more" size="standard" color="scrimTextPrimary" decorative />
                  </PressScale>
                </View>
              </>
            ) : (
              <>
                <View style={styles.topLeftGroup}>
                  <PressScale
                    onPress={handleBack}
                    style={styles.topBtn}
                    accessibilityLabel={t('composer.closeEditor')}
                    accessibilityHint={t('composer.closeEditorHint')}
                    hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                  >
                    <AppIcon concept="close" size="standard" color="scrimTextPrimary" decorative />
                  </PressScale>
                  {isDirty && (
                    <View style={[styles.unsavedDot, { backgroundColor: colors.scrimTextPrimary }]} />
                  )}
                </View>

                <View style={styles.topCenterGroup}>
                  <PressScale
                    onPress={handleUndo}
                    disabled={!canUndo}
                    style={[styles.topBtn, { opacity: canUndo ? 0.6 : 0.2 }]}
                    accessibilityLabel={t('composer.undo')}
                    accessibilityHint={undoLabel ? t('composer.undoNamed', { label: undoLabel }) : t('composer.undoHint')}
                    accessibilityRole="button"
                    accessibilityState={{ disabled: !canUndo }}
                    hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                  >
                    <CreatorGlyph name="undo" size={IconGrammar.standard} color={colors.scrimTextPrimary} strokeWidth={IONICONS_MATCH_STROKE} />
                  </PressScale>
                  <PressScale
                    onPress={handleRedo}
                    disabled={!canRedo}
                    style={[styles.topBtn, { opacity: canRedo ? 0.6 : 0.2 }]}
                    accessibilityLabel={t('composer.redo')}
                    accessibilityHint={redoLabel ? t('composer.redoNamed', { label: redoLabel }) : t('composer.redoHint')}
                    accessibilityRole="button"
                    accessibilityState={{ disabled: !canRedo }}
                    hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                  >
                    <CreatorGlyph name="redo" size={IconGrammar.standard} color={colors.scrimTextPrimary} strokeWidth={IONICONS_MATCH_STROKE} />
                  </PressScale>
                </View>

                <View style={styles.topRightGroup}>
                  {hasMultipleMedia ? (
                    <PressScale
                      onPress={() => { haptic.light(); setInstantCutVisible(true); }}
                      style={styles.topBtn}
                      accessibilityLabel={t('composer.instantCut')}
                      accessibilityHint={t('composer.instantCutHint')}
                      hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                    >
                      <AppIcon name="flash-outline" size="standard" color="scrimTextPrimary" decorative />
                    </PressScale>
                  ) : null}
                  <PressScale
                    onPress={() => { haptic.medium(); setShowPublish(true); }}
                    style={[styles.publishBtn, { backgroundColor: colors.brand }]}
                    accessibilityLabel={t('composer.next')}
                    accessibilityHint={t('composer.nextHint')}
                    scale={0.97}
                    hitSlop={{ top: 16, bottom: 16, left: 16, right: 16 }}
                  >
                    <Text style={[styles.publishBtnText, { color: colors.textInverse }]}>{t('composer.next')}</Text>
                  </PressScale>
                </View>
              </>
            )}
          </View>
        </View>
      </Reanimated.View>
    </>
  );
}
