import React from 'react';
import { View, Text, StyleSheet, ScrollView, type LayoutChangeEvent } from 'react-native';
import { AppSwitch } from '../../../components/primitives/AppSwitch';
import Reanimated, { useAnimatedStyle } from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';
import { AppIcon } from '../../../components/common/AppIcon';
import { CreatorGlyph, IONICONS_MATCH_STROKE } from '../../controls/CreatorGlyph';
import type { EdgeInsets } from 'react-native-safe-area-context';
import { Control, Space, Scrim } from '../../../theme/designTokens';
import { IconSize } from '../../../theme/iconTokens';
import { useAppTheme } from '../../../theme/ThemeContext';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import type { CreatorLayer } from '../../core/projectStore/composition';
import { AnimatedPressable } from '../../../components/AnimatedPressable';
import { FlagshipState } from '../../../components/flagship/FlagshipState';
import { useHaptic } from '../../../hooks/useHaptic';
import { BottomSurfaceTransition } from '../../shared/BottomSurfaceTransition';
import { LookSourceTray, SourceTrayPeek, type LookSourceTrayProps } from '../LookSourceTray';
import { ResolvedContextToolRail, type ContextToolRailModel } from '../../controls/ContextToolRail';
import { EffectPreviewRail, AdjustPanel, FILTER_PRESETS, AutoAdjustButton, ToneCurveEditor, LutImportRow } from '../../tools/effects';
import type { LutRecipeNode } from '../../tools/effects';
import type { BoundToneCurve } from '../../tools/effects/useToneCurvePreview';
import { LayoutPreviewRail } from '../layout/LayoutPreviewRail';
import { LOOK_CELL_GAP_MAX, LOOK_CELL_GAP_MIN } from '../../canvas/layout/autoCompose';
import { CreatorSlider } from '../../controls/CreatorSlider';
import type { LayoutPreview, LayoutId } from '../../canvas/layout/layoutTypes';
import { SlideUpSurface } from './SlideUpSurface';
import { LookLayoutPanel } from './LookLayoutPanel';
import { lookComposerStyles as styles } from '../LookComposerStyles';

// ── Bottom surface state machine ───────────────────────────────────────
// Per spec: "One lower interaction surface at a time." The Look screen
// shows exactly ONE bottom surface at any moment. The default is 'tools'
// — the contextual rail, with a source preview when items are available.
// Tapping "Items" / "Layout" / "Effects" swaps the bottom surface to that
// panel; closing the panel returns to 'tools'. This replaces the old
// pattern of multiple permanent rails competing with the canvas.
export type BottomSurface = 'tools' | 'items' | 'layout' | 'effects' | null;

type SelectedMediaLayer = Extract<CreatorLayer, { type: 'media' }> | null;

// ── Bottom surfaces (presentational) ────────────────────────────────
// Renders the single active bottom surface: 'tools', 'items' (LookSourceTray drawer),
// 'layout' (LayoutPreviewRail panel), or 'effects' (EffectPreviewRail +
// AI effects + AdjustPanel).
export function LookBottomSurfaces({
  bottomSurface,
  insets,
  maxDockHeight,
  onDockLayout,
  chromeFadeStyle,
  isManipulating,
  sourcePeekThumbs,
  handleOpenItems,
  railModel,
  moreSummary,
  haptic,
  setShowOverflow,
  handleCloseSurface,
  handleSourceTrayAddItem,
  handleDropProduct,
  onCanvasListingIds,
  colors,
  mediaLayers,
  includePositionedPhotos,
  setIncludePositionedPhotos,
  mediaAssetUris,
  mediaFocalPoints,
  allLayouts,
  selectedLayoutId,
  layoutSpacing,
  setLayoutSpacing,
  handleLayoutSpacingCommit,
  handleLayoutSelect,
  handleLayoutPreview,
  handleLayoutPreviewEnd,
  selectedMediaLayer,
  effectsSourceUri,
  selectedFilterId,
  handleEffectFilterSelect,
  filterAmount,
  handleEffectIntensityChange,
  handleEffectIntensityCommit,
  setShowAIEffects,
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
  handleLutRemove }: {
  bottomSurface: BottomSurface;
  insets: EdgeInsets;
  maxDockHeight?: number;
  onDockLayout?: (event: LayoutChangeEvent) => void;
  chromeFadeStyle: ReturnType<typeof useAnimatedStyle>;
  isManipulating: boolean;
  sourcePeekThumbs: string[];
  handleOpenItems: () => void;
  railModel: ContextToolRailModel;
  moreSummary: { count: number; firstLabel?: string };
  haptic: ReturnType<typeof useHaptic>;
  setShowOverflow: (show: boolean) => void;
  handleCloseSurface: () => void;
  handleSourceTrayAddItem: LookSourceTrayProps['onAddItem'];
  handleDropProduct: LookSourceTrayProps['onDropProduct'];
  onCanvasListingIds: Set<string>;
  colors: ReturnType<typeof useAppTheme>['colors'];
  mediaLayers: CreatorLayer[];
  includePositionedPhotos: boolean;
  setIncludePositionedPhotos: (value: boolean) => void;
  mediaAssetUris: string[];
  mediaFocalPoints: React.ComponentProps<typeof LayoutPreviewRail>['assetFocalPoints'];
  allLayouts: LayoutPreview[];
  selectedLayoutId: LayoutId | null;
  /** Cell-gutter spacing (fraction of canvas width) the previews are drawn at. */
  layoutSpacing: number;
  /** Live slider feedback — re-derives every preview thumbnail at the value. */
  setLayoutSpacing: (value: number) => void;
  /** Gesture-end commit — re-applies the document's layout at the new gap. */
  handleLayoutSpacingCommit: (value: number) => void;
  handleLayoutSelect: (id: LayoutId) => void;
  handleLayoutPreview: (id: LayoutId) => void;
  handleLayoutPreviewEnd: () => void;
  selectedMediaLayer: SelectedMediaLayer;
  effectsSourceUri: string;
  selectedFilterId: React.ComponentProps<typeof EffectPreviewRail>['selectedId'];
  handleEffectFilterSelect: React.ComponentProps<typeof EffectPreviewRail>['onSelect'];
  filterAmount: React.ComponentProps<typeof EffectPreviewRail>['intensity'];
  handleEffectIntensityChange: React.ComponentProps<typeof EffectPreviewRail>['onIntensityChange'];
  handleEffectIntensityCommit: React.ComponentProps<typeof EffectPreviewRail>['onIntensityCommit'];
  setShowAIEffects: (show: boolean) => void;
  autoAdjustActive: React.ComponentProps<typeof AutoAdjustButton>['isActive'];
  handleAutoAdjust: React.ComponentProps<typeof AutoAdjustButton>['onApply'];
  /** True while `computeAutoAdjust` runs its real pixel analysis — drives
   *  the button's loading state so a press during analysis is impossible. */
  isAutoAdjusting: React.ComponentProps<typeof AutoAdjustButton>['isLoading'];
  /** Whether the applied auto-adjust came from real pixel analysis. `null`
   *  means none has run yet. A curated-preset fallback must be labelled
   *  "Enhance", never "Auto" (AGENTS.md §11). */
  autoAdjustWasReal: boolean | null;
  currentAdjustments: React.ComponentProps<typeof AdjustPanel>['values'];
  handleEffectAdjustChange: React.ComponentProps<typeof AdjustPanel>['onChange'];
  handleEffectAdjustCommit: React.ComponentProps<typeof AdjustPanel>['onCommit'];
  handleEffectReset: React.ComponentProps<typeof AdjustPanel>['onReset'];
  toneCurve: BoundToneCurve;
  /** Imported .cube LUT node on the selected layer (null = none). */
  currentLut: LutRecipeNode | null;
  handleLutImport: () => Promise<void>;
  handleLutRemove: () => void;
}) {
  const { t } = useAppTranslation('creator');
  const [showCurves, setShowCurves] = React.useState(false);
  return (
    <>
      {/* ── Bottom surface state machine ───────────────────────────── */}
      {/* Per spec: "One lower interaction surface at a time." Only ONE of
          the following surfaces renders at any moment. The default is
          'tools' (the edge rail + peek strip). Tapping Items / Layout /
          Effects swaps the surface; closing returns to 'tools'. No
          permanent rails compete with the canvas. */}

      {/* The tools rail stays mounted inside BottomSurfaceTransition so a
          surface swap plays the shared slide+fade exit instead of
          hard-unmounting — same spec the SlideUpSurface panels use. The
          inner container keeps its own absolute bottom anchoring + inset,
          so bottomInset=0 here. pointerEvents 'box-none' preserves the
          rail's historic touch-through-gaps behaviour while active. */}
      <BottomSurfaceTransition active={bottomSurface === 'tools'} bottomInset={0} pointerEvents="box-none">
        <Reanimated.View style={[styles.bottomBarContainer, { paddingBottom: insets.bottom }, chromeFadeStyle]} pointerEvents={isManipulating ? 'none' : 'box-none'}>
          {/* Scrim grammar: the rail is transient chrome floating over the
              canvas — always-dark Scrim.bottom, never a themed panel fill.
              Modal work surfaces (items/layout/effects) take colors.surface
              instead; see the panel comments below. */}
          <LinearGradient colors={Scrim.bottom.colors} locations={Scrim.bottom.locations} style={StyleSheet.absoluteFill} pointerEvents="none" />
          <View style={styles.bottomBar} onLayout={onDockLayout}>
            {sourcePeekThumbs.length > 0 && railModel.contract.groupId === 'look-default' && (
              <SourceTrayPeek thumbnailUris={sourcePeekThumbs} onPress={handleOpenItems} />
            )}
            <ResolvedContextToolRail
              model={railModel}
              moreSummary={moreSummary}
              onOverflowPress={() => { haptic.selection(); setShowOverflow(true); }}
            />
          </View>
        </Reanimated.View>
      </BottomSurfaceTransition>

      {/* ── 'items' surface: Items drawer (LookSourceTray expanded) ── */}
      {/* Replaces the tools rail temporarily. Shows Closet / Listings /
          Search tabs. Tapping an item adds it to the canvas. Closing
          the drawer returns to 'tools'. The LookSourceTray's peek bar
          acts as the drawer header with a close chevron.
          Material rule: panels are modal work surfaces — opaque themed
          fill (colors.surface family inside each panel), not the always-
          dark Scrim.bottom the transient tools rail uses. */}
      <SlideUpSurface active={bottomSurface === 'items'} bottomInset={insets.bottom} onLayout={onDockLayout}>
        <LookSourceTray
          expanded
          maxHeight={maxDockHeight}
          onToggle={handleCloseSurface}
          onAddItem={handleSourceTrayAddItem}
          onDropProduct={handleDropProduct}
          onCanvasListingIds={onCanvasListingIds}
        />
      </SlideUpSurface>

      {/* ── 'layout' surface: Layout panel ── */}
      {/* Layout panel — single surface using LayoutPreviewRail with real
          preview thumbnails. The legacy icon-only LookAutoLayoutBar has
          been removed: the thumbnail rail IS the style picker now, which
          is the Instagram/Canva pattern. One engine, one coordinate
          convention, one commit path. Closing the panel returns to 'tools'. */}
      <SlideUpSurface active={bottomSurface === 'layout'} bottomInset={insets.bottom} onLayout={onDockLayout}>
              <LookLayoutPanel
                title={t('look.layout.title')}
                onClose={handleCloseSurface}
                colors={colors}
                maxHeight={maxDockHeight}
              >
                {mediaLayers.some(layer => layer.manuallyPositioned && !layer.locked && !layer.hidden) && (
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: Control.row, paddingHorizontal: Space.md }}>
                    <Text style={{ color: colors.textPrimary, flexShrink: 1 }}>{t('look.layout.includePositioned')}</Text>
                    <AppSwitch value={includePositionedPhotos} onValueChange={setIncludePositionedPhotos}
                      accessibilityLabel={t('look.layout.includePositioned')}
                      accessibilityHint={t('look.layout.includePositionedHint')} />
                  </View>
                )}
                {mediaAssetUris.length > 0 ? (
                  <>
                  <LayoutPreviewRail
                    assetUris={mediaAssetUris}
                    assetFocalPoints={mediaFocalPoints}
                    layouts={allLayouts}
                    selectedId={selectedLayoutId}
                    onSelect={handleLayoutSelect}
                    onPreview={handleLayoutPreview}
                    onPreviewEnd={handleLayoutPreviewEnd}
                  />
                  {/* Cell spacing — the gutter between collage cells, the
                      IG/Pinterest layout-editor control our fixed GAP stood
                      in for. The slider re-derives the thumbnails live and
                      re-applies the document's layout on release. Single-
                      asset canvases have no cells to space, so the control
                      only exists when it can move a gutter. */}
                  {mediaAssetUris.length >= 2 && (
                    <View style={{ paddingHorizontal: Space.md }}>
                      <CreatorSlider
                        value={layoutSpacing}
                        min={LOOK_CELL_GAP_MIN}
                        max={LOOK_CELL_GAP_MAX}
                        step={0.005}
                        label={t('look.layout.spacing')}
                        onValueChange={setLayoutSpacing}
                        onCommit={handleLayoutSpacingCommit}
                        accessibilityLabel={t('look.layout.spacingA11y')}
                        accessibilityHint={t('look.layout.spacingHint')}
                      />
                    </View>
                  )}
                  </>
                ) : (
                  <FlagshipState
                    compact
                    variant="empty"
                    title={mediaLayers.length > 0 ? t('look.layout.addPhotosNew') : t('look.layout.addPhotosFirst')}
                    actionLabel={t('look.toolRail.items')}
                    onAction={handleOpenItems}
                  />
                )}
              </LookLayoutPanel>
        </SlideUpSurface>

      {/* ── 'effects' surface: Effects panel (includes AI effects) ── */}
      {/* Replaces the tools rail temporarily. Shows the EffectPreviewRail
          (filter thumbnails), an AI Effects entry button, the AutoAdjust
          button, and the AdjustPanel (fine-tuning sliders). AI effects
          are folded in here — no separate AI destination.
          Material parity with the Poster's effects sheet: both are modal
          work surfaces on an opaque themed fill — the Poster reaches it
          through SheetContainer (surfaceElevated + backdrop + swipe
          dismiss), the Look docks it as a bottom panel with its own
          header + Done. Same material role, each composer's own chrome
          grammar — the split is intentional, not drift. */}
      <SlideUpSurface active={bottomSurface === 'effects' && !!selectedMediaLayer} bottomInset={insets.bottom} onLayout={onDockLayout}>
            <View style={[styles.effectsSurface, { maxHeight: maxDockHeight, backgroundColor: colors.surface }]}>
              <View style={[styles.effectsSheetHeader, { borderBottomColor: colors.border }]}>
                <Text style={[styles.effectsSheetTitle, { color: colors.textPrimary }]}>
                  {showCurves ? t('effects.curves.title') : t('effects.title')}
                </Text>
                <AnimatedPressable
                  onPress={() => {
                    setShowCurves(false);
                    handleCloseSurface();
                  }}
                  style={styles.effectsSheetDone}
                  accessibilityLabel={t('effects.done')}
                  accessibilityHint={t('effects.doneHint')}
                  accessibilityRole="button"
                >
                  <Text style={[styles.effectsSheetDoneText, { color: colors.brand }]}>
                    {t('effects.done')}
                  </Text>
                </AnimatedPressable>
              </View>
              <ScrollView
                showsVerticalScrollIndicator={false}
                nestedScrollEnabled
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
              {/* ── Style effects entry (folded under Effects) ── */}
              {/* Opens the AIEffectBrowserSheet from within the effects
                  panel. Effects are not a separate destination — they
                  live inside the effects surface. §11: label says "Styles"
                  not "AI" because the current effect set is deterministic
                  filters, not ML/generative. */}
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
              {/* Tone curves entry — same row grammar as style effects
                  (parity with the poster effects sheet, G8). */}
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
              {/* Imported .cube LUT — same row grammar; pick → parse →
                  apply in place, applied lattice + remove underneath. */}
              <LutImportRow
                appliedSize={currentLut?.size ?? null}
                onImport={handleLutImport}
                onRemove={handleLutRemove}
                rowStyle={[styles.aiEffectsBtn, { backgroundColor: colors.surfaceAlt, borderColor: colors.border }]}
                labelStyle={[styles.aiEffectsBtnText, { color: colors.textPrimary }]}
              />
              <View style={[styles.effectsAdjustWrap, { borderTopColor: colors.border }]}>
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
                />
              </View>
                </>
              )}
            </ScrollView>
          </View>
        </SlideUpSurface>

      {/* ── 'effects' surface empty state ── */}
      {/* When the user opens Effects without a media layer selected, show a
          designed empty state instead of the full effects panel. The single
          recovery action exists only when the canvas has no media at all —
          with media present but unselected, the truthful next step is a tap
          on the canvas, which no panel control can perform. */}
      <SlideUpSurface active={bottomSurface === 'effects' && !selectedMediaLayer} bottomInset={insets.bottom} onLayout={onDockLayout}>
            <View style={[styles.effectsSurface, { maxHeight: maxDockHeight, backgroundColor: colors.surface }]}>
              <View style={[styles.effectsSheetHeader, { borderBottomColor: colors.border }]}>
                <Text style={[styles.effectsSheetTitle, { color: colors.textPrimary }]}>
                  {t('effects.title')}
                </Text>
                <AnimatedPressable
                  onPress={handleCloseSurface}
                  style={styles.effectsSheetDone}
                  accessibilityLabel={t('effects.done')}
                  accessibilityHint={t('effects.doneHint')}
                  accessibilityRole="button"
                >
                  <Text style={[styles.effectsSheetDoneText, { color: colors.brand }]}>
                    {t('effects.done')}
                  </Text>
                </AnimatedPressable>
              </View>
              <ScrollView style={styles.effectsSheetScroll} contentContainerStyle={styles.effectsEmptyState}>
                <FlagshipState
                  compact
                  variant="empty"
                  title={t('effects.empty')}
                  subtitle={mediaLayers.length === 0 ? t('look.sourceTray.browseItemsHint') : undefined}
                  actionLabel={mediaLayers.length === 0 ? t('look.toolRail.items') : undefined}
                  onAction={mediaLayers.length === 0 ? handleOpenItems : undefined}
                />
              </ScrollView>
            </View>
        </SlideUpSurface>
    </>
  );
}
