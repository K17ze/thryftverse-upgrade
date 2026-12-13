/**
 * EffectsSheets — the effects sheet branch of PosterSheetStack:
 * EffectPreviewRail + Style-effects entry + AdjustPanel inside a
 * GlassSheet, plus the AIEffectBrowserSheet. Extracted verbatim from
 * PosterSheetStack.tsx.
 */
import React from 'react';
import { View, Text } from 'react-native';
// Same arbitration + keyboard handling as the other sheet content.
import { SheetScrollView as ScrollView } from '../../shared/SheetScrollView';
import { AppIcon } from '../../../components/common/AppIcon';
import { CreatorGlyph, IONICONS_MATCH_STROKE } from '../../controls/CreatorGlyph';
import { IconSize } from '../../../theme/iconTokens';
import type { SharedValue } from 'react-native-reanimated';
import type { ThemeColors } from '../../../theme/ThemeContext';
import type { useHaptic } from '../../../hooks/useHaptic';
import { GlassSheet } from '../GlassSheet';
import { AnimatedPressable } from '../../../components/AnimatedPressable';
import { EffectPreviewRail, AdjustPanel, FILTER_PRESETS, AutoAdjustButton, ToneCurveEditor, LutImportRow } from '../../tools/effects';
import type { LutRecipeNode } from '../../tools/effects';
import type { BoundToneCurve } from '../../tools/effects/useToneCurvePreview';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import { AIEffectBrowserSheet } from '../../tools/effects/AIEffectBrowserSheet';
import type { AdjustNode } from '../../tools/effects';
import type { CreatorLayer } from '../../core/projectStore/composition';
import type { PosterSheetStackStyles } from '../PosterSheetStack';

type Haptic = ReturnType<typeof useHaptic>;

interface EffectsSheetsProps {
  styles: PosterSheetStackStyles;
  colors: ThemeColors;
  sheetPaddingBottom: number;
  haptic: Haptic;
  manipulationActiveSV: SharedValue<number>;
  showEffectsSheet: boolean;
  selectedMediaLayer: CreatorLayer | null;
  effectsSourceUri: string;
  selectedFilterId: string | null;
  handleEffectFilterSelect: (presetId: string) => void;
  filterAmount: number;
  handleEffectIntensityChange: (value: number) => void;
  handleEffectIntensityCommit: (value: number) => void;
  autoAdjustActive: boolean;
  handleAutoAdjust: () => void;
  /** True while `computeAutoAdjust` runs its real pixel analysis — drives
   *  the button's loading state so a press during analysis is impossible
   *  (required, not optional: a forgotten busy flag is the exact defect
   *  this prop exists to prevent). */
  isAutoAdjusting: boolean;
  /** Whether the applied auto-adjust came from real pixel analysis. `null`
   *  means none has run yet — the button then keeps its honest default
   *  rather than claiming analysis that has not happened. A curated-preset
   *  fallback must be labelled "Enhance", never "Auto" (AGENTS.md §11). */
  autoAdjustWasReal: boolean | null;
  currentAdjustments: Partial<Omit<AdjustNode, 'type'>>;
  handleEffectAdjustChange: (parameter: string, value: number) => void;
  handleEffectAdjustCommit: (parameter: string, value: number) => void;
  handleEffectReset: () => void;
  toneCurve: BoundToneCurve;
  currentLut: LutRecipeNode | null;
  handleLutImport: () => Promise<void>;
  handleLutRemove: () => void;
  setBottomSurface: (surface: 'tools' | 'timeline' | 'effects' | null) => void;
  activeAIEffectId: string | null;
  handleAIEffectApply: (effectId: string, intensity: number) => void;
  handleAIEffectRemove: (effectId: string) => void;
  canApplyEffectsToAll: boolean;
  handleApplyEffectsToAll: () => void;
}

export function EffectsSheets({
  styles,
  colors,
  sheetPaddingBottom,
  haptic,
  manipulationActiveSV,
  showEffectsSheet,
  selectedMediaLayer,
  effectsSourceUri,
  selectedFilterId,
  handleEffectFilterSelect,
  filterAmount,
  handleEffectIntensityChange,
  handleEffectIntensityCommit,
  autoAdjustActive,
  handleAutoAdjust,
  isAutoAdjusting,
  autoAdjustWasReal,
  currentAdjustments,
  handleEffectAdjustChange,
  handleEffectAdjustCommit,
  handleEffectReset,
  toneCurve,
  currentLut,
  handleLutImport,
  handleLutRemove,
  setBottomSurface,
  activeAIEffectId,
  handleAIEffectApply,
  handleAIEffectRemove,
  canApplyEffectsToAll,
  handleApplyEffectsToAll }: EffectsSheetsProps) {
  const { t } = useAppTranslation('creator');
  const [showAIEffects, setShowAIEffects] = React.useState(false);
  const [showCurves, setShowCurves] = React.useState(false);
  return (
    <>
      {/* ── Effects sheet ─────────────────────────────────────────────── */}
      {/* Bottom sheet showing the EffectPreviewRail (filter thumbnails
          rendered from the selected media layer's own source URI) and
          the AdjustPanel (fine-tuning sliders). Filter selection and
          adjustment changes commit to the layer's non-destructive
          `effects` array (EffectNode[]) via updateLayer. */}
      {showEffectsSheet && selectedMediaLayer && (
        <GlassSheet
          title={showCurves ? t('effects.curves.title') : t('effects.title')}
          onClose={() => { haptic.light(); setShowCurves(false); setBottomSurface('tools'); }}
          doneHint={t('effects.closeHint')}
          paddingBottom={sheetPaddingBottom}
        >
          <ScrollView
            showsVerticalScrollIndicator={false}
            style={styles.effectsSheetScroll}
          >
            {showCurves ? (
              <>
                <AnimatedPressable
                  onPress={() => { haptic.light(); setShowCurves(false); }}
                  style={styles.curvesBackBtn}
                  accessibilityRole="button"
                  accessibilityLabel={t('effects.curves.back')}
                                  >
                  <AppIcon name="chevron-back" size="sm" color="textSecondary" decorative />
                  <Text style={[styles.curvesBackText, { color: colors.textSecondary }]}>
                    {t('effects.curves.back')}
                  </Text>
                </AnimatedPressable>
                <Text style={[styles.curvesHint, { color: colors.textMuted }]}>
                  {t('effects.curves.hint')}
                </Text>
                <ToneCurveEditor key={toneCurve.targetKey} {...toneCurve} />
              </>
            ) : (
              <>
            <EffectPreviewRail
              sourceUri={effectsSourceUri}
              presets={FILTER_PRESETS}
              selectedId={selectedFilterId}
              onSelect={handleEffectFilterSelect}
              intensity={filterAmount}
              onIntensityChange={handleEffectIntensityChange}
              onIntensityCommit={handleEffectIntensityCommit}
            />
            {/* Style effects entry — folded under Effects (same pattern
                as Look). "Styles", not "AI": the current effect set is
                deterministic Skia filters, not ML/generative. */}
            <AnimatedPressable
              onPress={() => { haptic.medium(); setShowAIEffects(true); }}
              style={[styles.aiEffectsBtn, { backgroundColor: colors.surfaceAlt, borderColor: colors.border }]}
              accessibilityLabel={t('effects.styleEntry')}
              accessibilityHint={t('effects.styleEntryHint')}
              scaleValue={0.97}
            >
              <CreatorGlyph name="filter" size={IconSize.sm} color={colors.textPrimary} strokeWidth={IONICONS_MATCH_STROKE} />
              <Text style={[styles.aiEffectsBtnText, { color: colors.textPrimary }]}>
                {t('effects.styleEntry')}
              </Text>
              <AppIcon concept="forward" size="sm" color="textMuted" decorative />
            </AnimatedPressable>
            {/* Tone curves entry — same row grammar as style effects.
                Opens the point-curve editor (G8); persists a `curves`
                recipe node on the layer's filter stack. */}
            <AnimatedPressable
              onPress={() => { haptic.medium(); setShowCurves(true); }}
              style={[styles.aiEffectsBtn, { backgroundColor: colors.surfaceAlt, borderColor: colors.border }]}
              accessibilityLabel={t('effects.curves.entry')}
              accessibilityHint={t('effects.curves.entryHint')}
              scaleValue={0.97}
            >
              <CreatorGlyph name="speed-curve" size={IconSize.sm} color={colors.textPrimary} strokeWidth={IONICONS_MATCH_STROKE} />
              <Text style={[styles.aiEffectsBtnText, { color: colors.textPrimary }]}>
                {t('effects.curves.entry')}
              </Text>
              <AppIcon concept="forward" size="sm" color="textMuted" decorative />
            </AnimatedPressable>
            {/* Imported .cube LUT — same row grammar; runs the pick →
                parse → apply flow in place and reports the applied
                lattice with its own remove target underneath. */}
            <LutImportRow
              appliedSize={currentLut?.size ?? null}
              onImport={handleLutImport}
              onRemove={handleLutRemove}
              rowStyle={[styles.aiEffectsBtn, { backgroundColor: colors.surfaceAlt, borderColor: colors.border }]}
              labelStyle={[styles.aiEffectsBtnText, { color: colors.textPrimary }]}
            />
            <View style={styles.effectsAdjustWrap}>
              <View style={styles.effectsAutoRow}>
                <AutoAdjustButton
                  isActive={autoAdjustActive}
                  isLoading={isAutoAdjusting}
                  isRealAnalysis={autoAdjustWasReal ?? true}
                  onApply={handleAutoAdjust}
                />
              </View>
              <AdjustPanel
                values={currentAdjustments}
                onChange={handleEffectAdjustChange}
                onCommit={handleEffectAdjustCommit}
                onReset={handleEffectReset}
                onDragStateChange={(dragging) => {
                  // Lightroom flagship pattern: fade top-bar chrome while
                  // dragging an adjust slider so the user focuses on the
                  // image, not the controls. The effects sheet itself
                  // stays visible — only the top bar recedes.
                  manipulationActiveSV.value = dragging ? 1 : 0;
                }}
              />
            </View>
            {canApplyEffectsToAll && (
              <AnimatedPressable
                onPress={handleApplyEffectsToAll}
                style={styles.applyToAllBtn}
                accessibilityRole="button"
                accessibilityLabel={t('effects.applyToAll')}
                accessibilityHint={t('effects.applyToAllHint')}
                scaleValue={0.97}
              >
                <Text style={[styles.applyToAllText, { color: colors.textSecondary }]}>
                  {t('effects.applyToAll')}
                </Text>
              </AnimatedPressable>
            )}
              </>
            )}
          </ScrollView>
        </GlassSheet>
      )}
      {/* ── Style effects browser ── */}
      <AIEffectBrowserSheet
        visible={showAIEffects}
        initialEffectId={activeAIEffectId}
        sourceImageUri={effectsSourceUri}
        onApply={handleAIEffectApply}
        onRemove={handleAIEffectRemove}
        onClose={() => setShowAIEffects(false)}
      />
    </>
  );
}
