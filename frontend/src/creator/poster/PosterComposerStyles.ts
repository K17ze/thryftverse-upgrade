/**
 * PosterComposerStyles — the Poster composer's StyleSheet factory.
 *
 * Extracted from PosterComposerScreen (pure extraction — no visual or
 * behavioral change). The screen memoizes the result per theme:
 *   const styles = useMemo(() => createStyles(colors), [colors]);
 */
import { StyleSheet } from 'react-native';
import { Space, FontFamily, FontSize, Radius, Stroke, Control, EditorCanvas, ZIndex } from '../../theme/designTokens';
import { TypographyV2, UPPERCASE_TRACKING_EM } from '../../theme/typography.v2';
import { SheetChrome } from '../../theme/sheetChrome';
import { RadiusRoleValue } from '../../theme/surfaceRadiusRules';
import type { ThemeColors } from '../../theme/ThemeContext';
import { ScrimChrome } from '../shared/scrimChrome';

export function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    ...createRecoveryStyles(colors),
    ...createStageStyles(colors),
    ...createPageSegmentStyles(colors),
    ...createCanvasOverlayStyles(colors),
    ...createBottomRailStyles(colors),
    ...createOverflowStyles(colors),
    ...createTimelineStyles(colors),
    ...createEffectsStyles(colors),
  });
}

// ── Section builders (pure extraction from createStyles) ─────────────

function createRecoveryStyles(colors: ThemeColors) {
  return StyleSheet.create({
    container: {
      flex: 1,
      // Dark-canvas grammar: the composer is a dark room in both app themes
      // so letterboxing, scrims and white chrome read predictably (EditorCanvas).
      backgroundColor: EditorCanvas,
    },
    // ── Crash recovery banner (inline utility notification, not a card) ──
    // Calm utility: surfaceAlt background + brand left accent. Reads as a
    // quiet system notice, not a premium accent. Opaque and token-drawn —
    // one grammar with the Look composer's recovery banner (the 0.8 opacity
    // and hand-written 2pt border this replaces were a second treatment of
    // the same notice; a crash-recovery prompt is a state signal, not
    // decoration to be faded).
    recoveryBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: Space.md,
      paddingVertical: Space.smMd,
      paddingTop: Space.xxl,
      zIndex: ZIndex.sticky,
      backgroundColor: colors.surfaceAlt,
      borderLeftWidth: Stroke.emphasis,
    },
    recoveryText: {
      flex: 1,
      fontSize: TypographyV2.body.size,
      fontFamily: FontFamily.regular,
      color: colors.textPrimary,
      marginLeft: Space.sm,
    },
    recoveryBtn: {
      paddingHorizontal: Space.md,
      paddingVertical: Space.sm,
    },
    recoveryBtnText: {
      fontSize: TypographyV2.body.size,
      fontFamily: FontFamily.semibold,
      color: colors.textPrimary,
    },
    recoveryDismiss: {
      padding: Space.sm,
      marginLeft: Space.xs,
    },
  });
}

function createStageStyles(colors: ThemeColors) {
  return StyleSheet.create({
    // ── Full-screen canvas stage ──
    canvasStage: {
      ...StyleSheet.absoluteFill,
    },
    // ── Filter HUD pill (Instagram/Snapchat swipe-to-filter indicator) ──
    filterHudPill: {
      position: 'absolute',
      alignSelf: 'center',
      backgroundColor: colors.mediaOverlayScrim,
      paddingHorizontal: Space.md,
      paddingVertical: Space.sm,
      borderRadius: RadiusRoleValue.pillAvatar,
      zIndex: 150,
    },
    filterHudText: {
      fontFamily: FontFamily.bold,
      // Filter names render uppercased (usePosterEffects .toUpperCase()) —
      // the caps band is the one tracking all-caps gets, spelled from the
      // role exactly as this file's other uppercase label does.
      fontSize: TypographyV2.captionElevated.size,
      lineHeight: TypographyV2.captionElevated.lineHeight,
      letterSpacing: TypographyV2.captionElevated.size * UPPERCASE_TRACKING_EM,
      color: colors.scrimTextPrimary,
      textAlign: 'center',
    },
    canvasDimOverlay: {
      ...StyleSheet.absoluteFill,
      backgroundColor: 'rgba(0,0,0,0.25)',
      zIndex: 35,
    },
  });
}

function createPageSegmentStyles(colors: ThemeColors) {
  return StyleSheet.create({
    // ── Frame progress segments (quieter in editor) ──
    pageSegmentsContainer: {
      position: 'absolute',
      left: Space.sm,
      right: Space.sm,
      zIndex: 110,
    },
    pageSegmentsRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs,
    },
    pageSegmentTarget: {
      flex: 1,
      height: Control.hit,
      justifyContent: 'center',
    },
    pageSegmentNotice: {
      alignSelf: 'center',
      marginTop: Space.xs,
      borderRadius: Radius.sm,
      backgroundColor: colors.mediaOverlayScrim,
      color: colors.scrimTextPrimary,
      fontFamily: FontFamily.medium,
      fontSize: TypographyV2.meta.size,
      paddingHorizontal: Space.sm,
      paddingVertical: Space.xxs,
      overflow: 'hidden',
      textAlign: 'center',
    },
    pageSegmentTrack: {
      height: 2,
      borderRadius: RadiusRoleValue.pillAvatar,
      // On-media track — a quiet white slot; the active fill is solid scrim
      // white so progress reads over any media in both app themes.
      backgroundColor: ScrimChrome.inactiveTrack,
      overflow: 'hidden',
      flexDirection: 'row',
    },
    pageSegmentFill: {
      height: 2,
      borderRadius: RadiusRoleValue.pillAvatar,
    },
    // Keep the add-frame ink at 22pt while giving the control an honest 48pt
    // drawn target, so it does not need overlapping hitSlop.
    pageSegmentAddTarget: {
      width: Control.row,
      height: Control.row,
      justifyContent: 'center',
      alignItems: 'center',
    },
    pageSegmentAdd: {
      width: 22,
      height: 22,
      borderRadius: RadiusRoleValue.pillAvatar,
      backgroundColor: ScrimChrome.hairline,
      justifyContent: 'center',
      alignItems: 'center',
    },
  });
}

function createCanvasOverlayStyles(colors: ThemeColors) {
  return StyleSheet.create({
    // ── Canvas loading overlay ──
    canvasLoadingOverlay: {
      ...StyleSheet.absoluteFill,
      justifyContent: 'center',
      alignItems: 'center',
      zIndex: 50,
    },
    canvasLoadingPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
      paddingHorizontal: Space.lg,
      paddingVertical: Space.md,
      borderRadius: Radius.md,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: ScrimChrome.hairline,
      overflow: 'hidden',
    },
    canvasLoadingText: {
      fontFamily: FontFamily.medium,
      fontSize: TypographyV2.body.size,
    },
    // ── Empty canvas hint — authored two-line empty state ──
    canvasEmptyHint: {
      ...StyleSheet.absoluteFill,
      justifyContent: 'center',
      alignItems: 'center',
      zIndex: 40,
      gap: Space.sm,
    },
    canvasEmptyHintTitle: {
      fontFamily: FontFamily.semibold,
      fontSize: TypographyV2.sectionTitle.size,
      lineHeight: TypographyV2.sectionTitle.lineHeight,
      color: colors.scrimTextSecondary,
    },
    canvasEmptyHintSubtitle: {
      fontFamily: FontFamily.regular,
      fontSize: TypographyV2.body.size,
      lineHeight: TypographyV2.body.lineHeight,
      color: colors.scrimTextTertiary,
    },
    // Single primary action under the empty hint — same quiet brand-text
    // grammar as the timeline empty dock's Add CTA and the draft-error
    // retry, sized to the 44pt control row.
    canvasEmptyCta: {
      marginTop: Space.xs,
      minHeight: Control.row,
      minWidth: 44,
      justifyContent: 'center',
      alignItems: 'center',
      paddingHorizontal: Space.lg,
    },
    canvasEmptyCtaText: {
      fontFamily: FontFamily.semibold,
      fontSize: TypographyV2.body.size,
      lineHeight: TypographyV2.body.lineHeight,
    },
    // ── Draft load error overlay ──
    canvasErrorOverlay: {
      ...StyleSheet.absoluteFill,
      justifyContent: 'center',
      alignItems: 'center',
      zIndex: 55,
      gap: Space.xs,
      paddingHorizontal: Space.lg,
    },
    canvasErrorTitle: {
      fontFamily: FontFamily.semibold,
      fontSize: TypographyV2.sectionTitle.size,
      lineHeight: TypographyV2.sectionTitle.lineHeight,
      marginTop: Space.sm,
    },
    canvasErrorSubtitle: {
      fontFamily: FontFamily.regular,
      fontSize: TypographyV2.body.size,
      lineHeight: TypographyV2.body.lineHeight,
      textAlign: 'center',
    },
    canvasErrorRetry: {
      marginTop: Space.sm,
      paddingVertical: Space.xs,
      paddingHorizontal: Space.md,
      minHeight: Control.row,
      justifyContent: 'center',
    },
    canvasErrorRetryText: {
      fontFamily: FontFamily.semibold,
      fontSize: TypographyV2.body.size,
    },
    // ── Export render-in-progress chip ──
    // Floats above the bottom rail while a draft frame renders. The wrap
    // is positioned (bottom offset applied inline from safe-area insets);
    // the pill itself reuses canvasLoadingPill's scrim-chip grammar.
    canvasExportChipWrap: {
      position: 'absolute',
      left: 0,
      right: 0,
      alignItems: 'center',
      zIndex: 58,
    },
    // ── Safe zone overlay ──
    safeZoneOverlay: {
      ...StyleSheet.absoluteFill,
      zIndex: 45,
    },
    safeZoneTop: {
      position: 'absolute',
      left: 0,
      right: 0,
      backgroundColor: colors.brandSubtle,
      borderBottomWidth: 1,
      borderBottomColor: colors.brand,
      borderStyle: 'dashed',
      alignItems: 'center',
      justifyContent: 'flex-end',
      paddingBottom: Space.xs,
    },
    safeZoneBottom: {
      position: 'absolute',
      left: 0,
      right: 0,
      backgroundColor: colors.brandSubtle,
      borderTopWidth: 1,
      borderTopColor: colors.brand,
      borderStyle: 'dashed',
      alignItems: 'center',
      justifyContent: 'flex-start',
      paddingTop: Space.xs,
    },
    safeZoneContent: {
      position: 'absolute',
      left: 0,
      right: 0,
      borderWidth: Stroke.standard,
      borderColor: colors.brand,
      borderStyle: 'dashed',
    },
    safeZoneLabel: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs,
      backgroundColor: colors.mediaOverlayScrim,
      paddingHorizontal: Space.sm,
      paddingVertical: Space.xxs,
      borderRadius: RadiusRoleValue.pillAvatar,
    },
    safeZoneLabelText: {
      fontFamily: FontFamily.medium,
      fontSize: TypographyV2.meta.size,
      letterSpacing: 0.3,
    },
  });
}

function createBottomRailStyles(colors: ThemeColors) {
  return StyleSheet.create({
    // ── Bottom tool rail (default mode) ──
    bottomRailContainer: {
      position: 'absolute',
      bottom: 0,
      left: 0,
      right: 0,
      zIndex: ZIndex.sticky,
    },
    bottomRailContent: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: Space.sm,
      gap: Space.xs,
      paddingVertical: Space.xs,
      backgroundColor: 'transparent',
    },
    bottomRailGlassDock: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      // The media scrim already provides contrast. Keep tool glyphs on the
      // canvas instead of nesting them in a second rounded surface.
    },
    frameBadgePill: {
      minWidth: 34,
      alignItems: 'center',
      paddingHorizontal: Space.xs,
      paddingVertical: Space.xxs,
      borderRadius: Radius.sm,
      // Local 60% black scrim keeps the frame count readable over both bright
      // and dark media without restoring chrome around the full tool rail.
      backgroundColor: colors.mediaOverlayScrim,
    },
    frameCountText: {
      fontFamily: FontFamily.semibold,
      fontSize: TypographyV2.meta.size,
      color: colors.scrimTextPrimary,
    },
    frameCountDivider: {
      fontFamily: FontFamily.regular,
      color: colors.scrimTextTertiary,
    },
  });
}

function createOverflowStyles(colors: ThemeColors) {
  return StyleSheet.create({
    // ── Overflow sheet content — the shell (scrim, grabber, radius,
    //    slide-up, swipe-dismiss) is owned by SheetContainer in
    //    CreatorAnimations; these styles dress only what sits inside it ──
    // Overflow-sheet header cell — 56 was a local guess against a 60dp authority
    // (Pinterest `bottom_sheet_header_cell_height`), shared with every sheet.
    overflowHeader: {
      minHeight: SheetChrome.header.minHeight,
      paddingLeft: Space.md,
      paddingRight: Space.xs,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'flex-end',
      borderBottomWidth: StyleSheet.hairlineWidth,
      // Themed hairline — the overflow sheet is a themed surfaceElevated
      // modal, not on-media scrim chrome.
      borderBottomColor: colors.border,
    },
    overflowClose: {
      width: 48,
      height: 48,
      alignItems: 'center',
      justifyContent: 'center',
    },
    overflowScrollContent: {
      paddingTop: Space.xs,
      paddingBottom: Space.sm,
    },
    // The export-quality block is not an OverflowItem — it carries no
    // padding of its own, so its wrap supplies the same horizontal inset
    // every row in the sheet uses. Without it the label/segment/caption sat
    // flush at the sheet edge among inset rows (edge-behaviour defect).
    overflowQualityRow: {
      paddingHorizontal: Space.md,
    },
    // ── Overflow groups — spacing-only separation, no labels ──
    overflowGroup: {
      gap: Space.sm,
    },
    overflowGroupGap: {
      marginTop: Space.md,
    },
    overflowSectionTitle: {
      marginLeft: Space.sm,
      marginBottom: Space.xs,
      fontSize: TypographyV2.label.size,
      // Uppercase tracking comes from the type contract, not from a hand-picked
      // number: 0.08 was trackingPxForSize(13), the sentence-case meta band, so
      // the four EDIT / TRANSFORM / ADVANCED / PROJECT headers were set at 0.67%
      // em where the uppercase band is +5% em. The label role also carries the
      // face, which this rule previously left to the platform font.
      fontFamily: TypographyV2.label.fontFamily,
      letterSpacing: TypographyV2.label.size * UPPERCASE_TRACKING_EM,
      textTransform: 'uppercase',
    },
    // ── ContextToolRail inline ──
    contextRail: {
      flex: 1,
    },
  });
}

function createTimelineStyles(colors: ThemeColors) {
  return StyleSheet.create({
    // ── Timeline ──
    timelineContainer: {
      position: 'absolute',
      left: Space.md,
      right: Space.md,
      zIndex: 96,
      borderRadius: Radius.lg,
      // Floating scrim dock: hairline edge separates it from media without
      // a solid panel (the fill is mediaOverlayScrim, set on the dock's
      // absoluteFill layer in PosterTimelineDock).
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: ScrimChrome.hairline,
      paddingHorizontal: Space.sm,
      paddingVertical: Space.xs,
      gap: Space.xs,
      overflow: 'hidden',
    },
    timelinePlaybackBar: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
      paddingVertical: Space.xxs,
    },
    timelinePlayBtn: {
      width: Control.hit,
      height: Control.hit,
      borderRadius: RadiusRoleValue.pillAvatar,
      // Solid scrim-white transport plate with a dark glyph — the single
      // filled affordance in the dock (CapCut/Snap grammar). The glyph is
      // EditorCanvas; scrimText on a white plate would wash out.
      backgroundColor: colors.scrimTextPrimary,
      justifyContent: 'center',
      alignItems: 'center',
    },
    timelineTimecode: {
      fontFamily: FontFamily.semibold,
      fontSize: TypographyV2.meta.size,
      color: colors.scrimTextPrimary,
      fontVariant: ['tabular-nums'],
    },
    timelinePlaybackSpacer: {
      flex: 1,
    },
    timelineUndoRedoBtn: {
      width: Control.hit,
      height: Control.hit,
      justifyContent: 'center',
      alignItems: 'center',
    },
    timelineDoneBtn: {
      minWidth: Control.hit,
      minHeight: Control.row,
      justifyContent: 'center',
      alignItems: 'center',
      paddingHorizontal: Space.sm,
      marginLeft: Space.xs,
    },
    timelineDoneText: {
      fontFamily: FontFamily.semibold,
      fontSize: TypographyV2.body.size,
    },
    timelineAutoCutBtn: {
      minWidth: Control.hit,
      minHeight: Control.row,
      justifyContent: 'center',
      alignItems: 'center',
      paddingHorizontal: Space.sm,
    },
    timelineAutoCutText: {
      fontFamily: FontFamily.semibold,
      fontSize: TypographyV2.body.size,
    },
    timelineOverlayWrap: {
      marginTop: Space.xxs,
    },
    timelineWaveformWrap: {
      marginTop: Space.xxs,
    },
    // ── Pinch-to-zoom scroll region ──
    timelineScrollWrap: {
      position: 'relative',
    },
    timelineScroll: {
      width: '100%',
    },
    timelineContent: {
      // Width is set inline (scaledTrackWidth). Tracks stack vertically
      // (default flexDirection: column) and each fills the content width.
    },
    timelineZoomIndicatorWrap: {
      position: 'absolute',
      top: 2,
      right: Space.xs,
    },
    timelineZoomIndicator: {
      fontFamily: FontFamily.semibold,
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontVariant: ['tabular-nums'],
    },
    timelineEmptyRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      minHeight: Control.row, // the timeline's empty row is a text row holding a 44pt control: the published row rung (48), not a 52 typed here
    },
    timelineEmptyText: {
      fontFamily: FontFamily.regular,
      fontSize: TypographyV2.body.size,
      lineHeight: TypographyV2.body.lineHeight,
      color: colors.scrimTextSecondary,
      flexShrink: 1,
    },
    timelineEmptyCta: {
      minWidth: Control.hit,
      minHeight: Control.row,
      justifyContent: 'center',
      alignItems: 'center',
      paddingHorizontal: Space.sm,
    },
    timelineEmptyCtaText: {
      fontFamily: FontFamily.semibold,
      fontSize: TypographyV2.body.size,
    },
    // Truthful note for edits the native preview cannot reflect (reverse,
    // freeze-frame). Uses the meta typography scale + secondary text color
    // so it reads as supportive metadata, not a primary label.
    previewNotReflectedNote: {
      marginTop: Space.sm,
      paddingHorizontal: Space.sm,
      textAlign: 'center',
      fontFamily: FontFamily.medium,
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      letterSpacing: TypographyV2.meta.letterSpacing,
    },
  });
}

function createEffectsStyles(colors: ThemeColors) {
  return StyleSheet.create({
    // ── Effects sheet ──
    effectsSheetScroll: {
      paddingVertical: Space.sm,
    },
    effectsAdjustWrap: {
      marginTop: Space.md,
      borderTopWidth: StyleSheet.hairlineWidth,
      // Themed sheet hairline — the effects sheet is a themed modal
      // surface, not on-media scrim chrome.
      borderTopColor: colors.border,
      paddingTop: Space.xs,
    },
    aiEffectsBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
      paddingHorizontal: Space.md,
      paddingVertical: Space.sm,
      marginTop: Space.sm,
      minHeight: Control.row,
      borderWidth: Stroke.standard,
      borderRadius: Radius.md,
    },
    aiEffectsBtnText: {
      flex: 1,
      fontSize: FontSize.body,
      fontFamily: FontFamily.semibold,
    },
    applyToAllBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: Space.sm,
      marginTop: Space.sm,
      paddingVertical: Space.sm,
      minHeight: Control.row,
    },
    applyToAllText: {
      fontSize: FontSize.body,
      fontFamily: FontFamily.semibold,
    },
    effectsAutoRow: {
      paddingHorizontal: Space.md,
      paddingVertical: Space.xs,
    },
    curvesBackBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xxs,
      alignSelf: 'flex-start',
      paddingVertical: Space.xxs,
      minHeight: Control.row,
    },
    curvesBackText: {
      fontSize: FontSize.body,
      fontFamily: FontFamily.semibold,
    },
    curvesHint: {
      fontSize: FontSize.caption,
      fontFamily: FontFamily.regular,
      marginBottom: Space.sm,
    },
  });
}
