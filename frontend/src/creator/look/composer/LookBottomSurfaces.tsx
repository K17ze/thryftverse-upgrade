import React from 'react';
import { View, Text, StyleSheet, ScrollView, Switch } from 'react-native';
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
import { useHaptic } from '../../../hooks/useHaptic';
import { LookSourceTray, SourceTrayPeek, type LookSourceTrayProps } from '../LookSourceTray';
import { LookEdgeToolRail } from './LookEdgeToolRail';
import { type ToolContext, type ToolGroup } from '../../core/toolRegistry';
import { EffectPreviewRail, AdjustPanel, FILTER_PRESETS, AutoAdjustButton, ToneCurveEditor } from '../../tools/effects';
import type { ToneChannels } from '../../tools/effects';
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
// — the right-edge tool rail (LookEdgeToolRail) plus the source-tray peek.
// Tapping "Items" / "Layout" / "Effects" swaps the bottom surface to that
// panel; closing the panel returns to 'tools'. This replaces the old
// pattern of multiple permanent rails competing with the canvas.
export type BottomSurface = 'tools' | 'items' | 'layout' | 'effects' | null;

/** Height of the composer top bar the edge rail clears (topBar style). */
const TOP_BAR_HEIGHT = 52;
/** Vertical clearance the rail keeps above the source-tray peek strip. */
const PEEK_CLEARANCE = 96;

type SelectedMediaLayer = Extract<CreatorLayer, { type: 'media' }> | null;

// ── Bottom surfaces (presentational) ────────────────────────────────
// Renders the single active bottom surface: 'tools' (the right-edge
// LookEdgeToolRail + source-tray peek), 'items' (LookSourceTray drawer),
// 'layout' (LayoutPreviewRail panel), or 'effects' (EffectPreviewRail +
// AI effects + AdjustPanel).
export function LookBottomSurfaces({
  bottomSurface,
  insets,
  chromeFadeStyle,
  isManipulating,
  sourcePeekThumbs,
  handleOpenItems,
  activeToolContext,
  toolGroups,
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
  currentAdjustments,
  handleEffectAdjustChange,
  handleEffectAdjustCommit,
  handleEffectReset,
  currentToneChannels,
  handleToneChannelsPreview,
  handleToneChannelsCommit }: {
  bottomSurface: BottomSurface;
  insets: EdgeInsets;
  chromeFadeStyle: ReturnType<typeof useAnimatedStyle>;
  isManipulating: boolean;
  sourcePeekThumbs: string[];
  handleOpenItems: () => void;
  activeToolContext: ToolContext;
  toolGroups: ToolGroup[];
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
  currentAdjustments: React.ComponentProps<typeof AdjustPanel>['values'];
  handleEffectAdjustChange: React.ComponentProps<typeof AdjustPanel>['onChange'];
  handleEffectAdjustCommit: React.ComponentProps<typeof AdjustPanel>['onCommit'];
  handleEffectReset: React.ComponentProps<typeof AdjustPanel>['onReset'];
  currentToneChannels: ToneChannels | null;
  handleToneChannelsPreview: (channels: ToneChannels) => void;
  handleToneChannelsCommit: (channels: ToneChannels | null) => void;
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

      {/* ── 'tools' surface: edge tool rail + source-tray peek ── */}
      {/* The tool set adapts to the current selection state, but its chrome
          now matches the capture-review evidence (oct13-snapchat/
          04-capture-review.xml): a vertical icon-only column pinned to the
          right edge of the canvas — not a labelled bottom bar. The column
          recedes with the shared chrome fade while a layer is manipulated,
          and a trailing "More" cell opens the overflow sheet.
          The only remaining bottom element is the source-tray peek strip,
          and it renders (with its scrim) only when it has thumbnails and
          the default tool context is active — a selected-layer rail does
          not compete with creative supply. */}
      {bottomSurface === 'tools' && (
        <>
          <LookEdgeToolRail
            context={activeToolContext}
            groups={toolGroups}
            onOverflowPress={() => { haptic.selection(); setShowOverflow(true); }}
            topInset={insets.top + TOP_BAR_HEIGHT}
            bottomInset={insets.bottom + (sourcePeekThumbs.length > 0 && activeToolContext === 'look-default' ? PEEK_CLEARANCE : Space.lg)}
            isManipulating={isManipulating}
            chromeFadeStyle={chromeFadeStyle}
          />
          {sourcePeekThumbs.length > 0 && activeToolContext === 'look-default' && (
            <Reanimated.View style={[styles.bottomBarContainer, { paddingBottom: insets.bottom }, chromeFadeStyle]} pointerEvents={isManipulating ? 'none' : 'auto'}>
              <LinearGradient
                colors={Scrim.bottom.colors}
                locations={Scrim.bottom.locations}
                style={StyleSheet.absoluteFill}
                pointerEvents="none"
              />
              <View style={styles.bottomBar}>
                {/* ── Source tray peek strip (§8.3: creative supply peeking
                    from the bottom edge). Tapping opens the full items
                    surface. */}
                <SourceTrayPeek
                  thumbnailUris={sourcePeekThumbs}
                  onPress={handleOpenItems}
                />
              </View>
            </Reanimated.View>
          )}
        </>
      )}

      {/* ── 'items' surface: Items drawer (LookSourceTray expanded) ── */}
      {/* Replaces the tools rail temporarily. Shows Closet / Listings /
          Search tabs. Tapping an item adds it to the canvas. Closing
          the drawer returns to 'tools'. The LookSourceTray's peek bar
          acts as the drawer header with a close chevron. */}
      {bottomSurface === 'items' && (
        <SlideUpSurface>
          <View style={[styles.bottomBarContainer, { paddingBottom: insets.bottom }]}>
            <View style={styles.bottomBar}>
              <LookSourceTray
                expanded={true}
                onToggle={handleCloseSurface}
                onAddItem={handleSourceTrayAddItem}
                onDropProduct={handleDropProduct}
                onCanvasListingIds={onCanvasListingIds}
              />
            </View>
          </View>
        </SlideUpSurface>
      )}

      {/* ── 'layout' surface: Layout panel ── */}
      {/* Layout panel — single surface using LayoutPreviewRail with real
          preview thumbnails. The legacy icon-only LookAutoLayoutBar has
          been removed: the thumbnail rail IS the style picker now, which
          is the Instagram/Canva pattern. One engine, one coordinate
          convention, one commit path. Closing the panel returns to 'tools'. */}
      {bottomSurface === 'layout' && (
        <SlideUpSurface>
          <View style={[styles.bottomBarContainer, { paddingBottom: insets.bottom }]}>
            <View style={styles.bottomBar}>
              <LookLayoutPanel
                title={t('look.layout.title')}
                onClose={handleCloseSurface}
                colors={colors}
              >
                {mediaLayers.some(layer => layer.manuallyPositioned && !layer.locked && !layer.hidden) && (
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: Control.row, paddingHorizontal: Space.md }}>
                    <Text style={{ color: colors.textPrimary, flexShrink: 1 }}>{t('look.layout.includePositioned')}</Text>
                    <Switch value={includePositionedPhotos} onValueChange={setIncludePositionedPhotos}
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
                  <Text style={[styles.layoutEmptyText, { color: colors.textMuted }]}>
                    {mediaLayers.length > 0 ? t('look.layout.addPhotosNew') : t('look.layout.addPhotosFirst')}
                  </Text>
                )}
              </LookLayoutPanel>
            </View>
          </View>
        </SlideUpSurface>
      )}

      {/* ── 'effects' surface: Effects panel (includes AI effects) ── */}
      {/* Replaces the tools rail temporarily. Shows the EffectPreviewRail
          (filter thumbnails), an AI Effects entry button, the AutoAdjust
          button, and the AdjustPanel (fine-tuning sliders). AI effects
          are folded in here — no separate AI destination. */}
      {bottomSurface === 'effects' && selectedMediaLayer && (
        <SlideUpSurface>
          <View style={[styles.bottomBarContainer, { paddingBottom: insets.bottom }]}>
            <View style={[styles.effectsSurface, { paddingBottom: insets.bottom + Space.sm, backgroundColor: colors.surface }]}>
              <View style={[styles.effectsSheetHeader, { borderBottomColor: colors.border }]}>
                <Text style={[styles.effectsSheetTitle, { color: colors.textPrimary }]}>
                  {t('effects.title')}
                </Text>
                <AnimatedPressable
                  onPress={handleCloseSurface}
                  style={styles.effectsSheetDone}
                  accessibilityLabel={t('effects.done')}
                  accessibilityHint={t('effects.doneHint')}
                  
                >
                  <Text style={[styles.effectsSheetDoneText, { color: colors.brand }]}>
                    {t('effects.done')}
                  </Text>
                </AnimatedPressable>
              </View>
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
                    hitSlop={8}
                  >
                    <AppIcon name="chevron-back" size="sm" color="textSecondary" decorative />
                    <Text style={[styles.curvesBackText, { color: colors.textSecondary }]}>
                      {t('effects.curves.back')}
                    </Text>
                  </AnimatedPressable>
                  <Text style={[styles.curvesHint, { color: colors.textMuted }]}>
                    {t('effects.curves.hint')}
                  </Text>
                  <ToneCurveEditor
                    channels={currentToneChannels}
                    onPreview={handleToneChannelsPreview}
                    onCommit={handleToneChannelsCommit}
                  />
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
              <View style={[styles.effectsAdjustWrap, { borderTopColor: colors.border }]}>
                <View style={styles.effectsAutoRow}>
                  <AutoAdjustButton
                    isActive={autoAdjustActive}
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
        </View>
        </SlideUpSurface>
      )}

      {/* ── 'effects' surface empty state ── */}
      {/* When the user opens Effects without a media layer selected, show a
          minimal prompt instead of the full effects panel. */}
      {bottomSurface === 'effects' && !selectedMediaLayer && (
        <SlideUpSurface>
          <View style={[styles.bottomBarContainer, { paddingBottom: insets.bottom }]}>
            <View style={[styles.effectsSurface, { paddingBottom: insets.bottom + Space.sm, backgroundColor: colors.surface }]}>
              <View style={[styles.effectsSheetHeader, { borderBottomColor: colors.border }]}>
                <Text style={[styles.effectsSheetTitle, { color: colors.textPrimary }]}>
                  {t('effects.title')}
                </Text>
                <AnimatedPressable
                  onPress={handleCloseSurface}
                  style={styles.effectsSheetDone}
                  accessibilityLabel={t('effects.done')}
                  accessibilityHint={t('effects.doneHint')}
                  
                >
                  <Text style={[styles.effectsSheetDoneText, { color: colors.brand }]}>
                    {t('effects.done')}
                  </Text>
                </AnimatedPressable>
              </View>
              <View style={styles.effectsEmptyState}>
                <Text style={[styles.effectsEmptyText, { color: colors.textMuted }]}>
                  {t('effects.empty')}
                </Text>
              </View>
            </View>
          </View>
        </SlideUpSurface>
      )}
    </>
  );
}
