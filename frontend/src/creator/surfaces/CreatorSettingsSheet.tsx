import React, { useState, useCallback, useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TextInput,
  Switch,
} from 'react-native';
import { AppIcon } from '../../components/common/AppIcon';
import { LinearGradient } from 'expo-linear-gradient';
import { ButtonGeometry, FieldGeometry, Space, Radius, Typography, Control, Stroke, MediaTile} from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { useCreatorSelector, type CreatorContextValue } from '../core/session/CreatorContext';
import {
  CANVAS_FORMATS,
  LOOK_CANVAS_FORMATS,
  POSTER_CANVAS_FORMATS,
} from '../core/projectStore/composition';
import { shallow } from 'zustand/shallow';
import { SheetContainer } from '../shared/CreatorAnimations';
import { useHaptic } from '../../hooks/useHaptic';
import { withAlpha } from '../../utils/color';
import { AnimatedPressable } from '../../components/AnimatedPressable';
import { useAppTranslation } from '../../i18n/useAppTranslation';

// Decorative palette — intentionally hardcoded.
// These are user-facing canvas background swatches (solid colors and
// gradients) that the creator picks from. They are persisted as canvas
// background values and rendered over media, so they must remain stable
// literal colors rather than theme tokens that shift with light/dark mode.
// `label` holds a creator.settingsSheet.bg.* i18n key resolved at render.
const BG_PRESETS = [
  { label: 'settingsSheet.bg.black', type: 'color' as const, value: '#000000' },
  { label: 'settingsSheet.bg.dark', type: 'color' as const, value: '#1a1a1a' },
  { label: 'settingsSheet.bg.white', type: 'color' as const, value: '#ffffff' },
  { label: 'settingsSheet.bg.gold', type: 'color' as const, value: '#C9A46A' },
  { label: 'settingsSheet.bg.goldFade', type: 'gradient' as const, value: '#1a1a1a', secondaryValue: '#C9A46A' },
  { label: 'settingsSheet.bg.sunset', type: 'gradient' as const, value: '#9b0202', secondaryValue: '#F5D547' },
  { label: 'settingsSheet.bg.ocean', type: 'gradient' as const, value: '#06489A', secondaryValue: '#215634' },
  { label: 'settingsSheet.bg.plum', type: 'gradient' as const, value: '#2d1b3d', secondaryValue: '#7B68EE' },
];

export interface CreatorSettingsSheetProps {
  visible: boolean;
  onClose: () => void;
}

// Selector slices — the sheet renders from document/isDirty/autosaveStatus
// and calls the metadata/canvas/save operations; unrelated context churn
// (selection, layer edits it doesn't display, publish progress) does not
// re-render it.
const selectSettingsSheetState = (v: CreatorContextValue) => ({
  document: v.document,
  isDirty: v.isDirty,
  autosaveStatus: v.autosaveStatus,
});
const selectSettingsSheetOps = (v: CreatorContextValue) => ({
  updateMetadata: v.updateMetadata,
  updateCanvas: v.updateCanvas,
  resizeCanvasAspect: v.resizeCanvasAspect,
  saveDraft: v.saveDraft,
  retryAutosave: v.retryAutosave,
});

export function CreatorSettingsSheet({ visible, onClose }: CreatorSettingsSheetProps) {
  const { document, isDirty, autosaveStatus } = useCreatorSelector(selectSettingsSheetState, shallow);
  const { updateMetadata, updateCanvas, resizeCanvasAspect, saveDraft, retryAutosave } = useCreatorSelector(selectSettingsSheetOps, shallow);
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('creator');
  const haptic = useHaptic();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const [title, setTitle] = useState(document.metadata.title || '');
  const [caption, setCaption] = useState(document.metadata.caption || '');
  const [accessibilityDesc, setAccessibilityDesc] = useState(document.metadata.accessibilityDescription || '');
  const [focusedField, setFocusedField] = useState<string | null>(null);

  // Blur-commit alone loses edits: dismissing the sheet (backdrop tap,
  // swipe-down) while a field is still focused never fires onBlur, so
  // the typed value silently drops. Track per-field dirtiness and flush
  // on close — dirty flags ensure a stale local state can't overwrite
  // metadata that changed through another path.
  const dirtyRef = useRef({ title: false, caption: false, a11y: false });
  const draftsRef = useRef({ title, caption, accessibilityDesc });
  draftsRef.current = { title, caption, accessibilityDesc };

  const isLook = document.type === 'look';

  const handleSaveTitle = useCallback(() => {
    dirtyRef.current.title = false;
    updateMetadata({ title });
  }, [title, updateMetadata]);

  const handleSaveCaption = useCallback(() => {
    dirtyRef.current.caption = false;
    updateMetadata({ caption });
  }, [caption, updateMetadata]);

  const handleSaveAccessibility = useCallback(() => {
    dirtyRef.current.a11y = false;
    updateMetadata({ accessibilityDescription: accessibilityDesc });
  }, [accessibilityDesc, updateMetadata]);

  // Flush any un-blurred edits when the sheet closes (gesture dismiss or
  // close button — SheetContainer may keep this component mounted while
  // hidden, so key on `visible`, not unmount).
  useEffect(() => {
    if (visible) return;
    const d = dirtyRef.current;
    const drafts = draftsRef.current;
    if (d.title) updateMetadata({ title: drafts.title });
    if (d.caption) updateMetadata({ caption: drafts.caption });
    if (d.a11y) updateMetadata({ accessibilityDescription: drafts.accessibilityDesc });
    dirtyRef.current = { title: false, caption: false, a11y: false };
  }, [visible, updateMetadata]);

  const handleClose = useCallback(() => {
    const d = dirtyRef.current;
    const drafts = draftsRef.current;
    if (d.title) updateMetadata({ title: drafts.title });
    if (d.caption) updateMetadata({ caption: drafts.caption });
    if (d.a11y) updateMetadata({ accessibilityDescription: drafts.accessibilityDesc });
    dirtyRef.current = { title: false, caption: false, a11y: false };
    onClose();
  }, [onClose, updateMetadata]);

  const inputStyle = (field: string) => [
    styles.input,
    focusedField === field && styles.inputFocused,
  ];

  return (
    <SheetContainer visible={visible} onClose={handleClose} maxHeight={0.8}>
        <View style={styles.header}>
          <Text style={[styles.title, { color: colors.textPrimary }]}>{t('settingsSheet.title')}</Text>
          <AnimatedPressable onPress={handleClose} style={styles.closeBtn} accessibilityLabel={t('settingsSheet.closeA11y')}
          accessibilityHint={t('settingsSheet.closeHint')}>
            <AppIcon concept="close" size="standard" color="textSecondary" decorative />
          </AnimatedPressable>
        </View>

        <ScrollView keyboardShouldPersistTaps="handled" style={styles.scrollBody} contentContainerStyle={styles.scrollContent}>
          {/* Shared: Title */}
          <Text style={styles.sectionLabel}>{t('settingsSheet.sectionTitle')}</Text>
          <TextInput
            style={inputStyle('title')}
            value={title}
            onChangeText={(v) => { dirtyRef.current.title = true; setTitle(v); }}
            onFocus={() => setFocusedField('title')}
            onBlur={() => { setFocusedField(null); handleSaveTitle(); }}
            placeholder={t('settingsSheet.titlePlaceholder')}
            placeholderTextColor={colors.textMuted}
            accessibilityLabel={t('settingsSheet.titleA11y')}
            accessibilityHint={t('settingsSheet.titleHint')}
          />

          {/* Shared: Caption */}
          <View style={styles.labelRow}>
            <Text style={styles.sectionLabel}>{t('settingsSheet.sectionCaption')}</Text>
            <Text style={[styles.charCount, { color: caption.length > 2000 ? colors.dangerText : colors.textMuted }]}>
              {caption.length}/2200
            </Text>
          </View>
          <TextInput
            style={[inputStyle('caption'), styles.textArea]}
            value={caption}
            onChangeText={(v) => { dirtyRef.current.caption = true; setCaption(v); }}
            onFocus={() => setFocusedField('caption')}
            onBlur={() => { setFocusedField(null); handleSaveCaption(); }}
            placeholder={t('settingsSheet.captionPlaceholder')}
            placeholderTextColor={colors.textMuted}
            multiline
            maxLength={2200}
            accessibilityLabel={t('settingsSheet.captionA11y')}
            accessibilityHint={t('settingsSheet.captionHint')}
          />

          {/* Shared: Accessibility description */}
          <Text style={styles.sectionLabel}>{t('settingsSheet.sectionAltText')}</Text>
          <TextInput
            style={[inputStyle('accessibility'), styles.textArea]}
            value={accessibilityDesc}
            onChangeText={(v) => { dirtyRef.current.a11y = true; setAccessibilityDesc(v); }}
            onFocus={() => setFocusedField('accessibility')}
            onBlur={() => { setFocusedField(null); handleSaveAccessibility(); }}
            placeholder={t('settingsSheet.altPlaceholder')}
            placeholderTextColor={colors.textMuted}
            multiline
            accessibilityLabel={t('settingsSheet.altA11y')}
            accessibilityHint={t('settingsSheet.altHint')}
          />

          {/* Shared: Recreate attribution — shows the source composition this
              look was recreated from. Internal metadata key remains
              sourceDocumentId; the user-facing label is "Recreate Source". */}
          {document.metadata.sourceDocumentId && (
            <>
              <Text style={styles.sectionLabel}>{t('settingsSheet.recreateSource')}</Text>
              <View style={styles.attributionBox}>
                <AppIcon name="git-branch-outline" size="sm" color="textSecondary" decorative />
                <View style={styles.attributionContent}>
                  <Text style={styles.attributionText}>
                    {t('settingsSheet.recreatedFrom', { type: t(document.type === 'poster' ? 'draftList.typePoster' : 'draftList.typeLook') })}
                  </Text>
                  <Text style={styles.attributionDetail}>
                    {t('settingsSheet.sourceLabel', { id: document.metadata.sourceDocumentId })}
                  </Text>
                </View>
              </View>
            </>
          )}

          {/* Look-specific settings */}
          {isLook && (
            <>
              <Text style={styles.sectionLabel}>{t('settingsSheet.visibility')}</Text>
              <View style={styles.row}>
                <Text style={styles.rowLabel}>{t('settingsSheet.public')}</Text>
                <Switch
                  value={document.metadata.visibility === 'public'}
                  onValueChange={(v) => updateMetadata({ visibility: v ? 'public' : 'private' })}
                  trackColor={{ false: colors.border, true: colors.brand }}
                  accessibilityLabel={t('settingsSheet.publicA11yLook')}
                  accessibilityHint={t('settingsSheet.publicHintLook')}
                />
              </View>

              <Text style={styles.sectionLabel}>{t('settingsSheet.recreatePermission')}</Text>
              <View style={styles.row}>
                <Text style={styles.rowLabel}>{t('settingsSheet.allowRecreate')}</Text>
                <Switch
                  value={document.metadata.allowRemix ?? false}
                  onValueChange={(v) => updateMetadata({ allowRemix: v })}
                  trackColor={{ false: colors.border, true: colors.brand }}
                  accessibilityLabel={t('settingsSheet.allowRecreateA11y')}
                  accessibilityHint={t('settingsSheet.allowRecreateHint')}
                />
              </View>
            </>
          )}

          {/* Poster-specific settings */}
          {!isLook && (
            <>
              <Text style={styles.sectionLabel}>{t('settingsSheet.audience')}</Text>
              <View style={styles.row}>
                <Text style={styles.rowLabel}>{t('settingsSheet.public')}</Text>
                <Switch
                  value={document.metadata.visibility === 'public'}
                  onValueChange={(v) => updateMetadata({ visibility: v ? 'public' : 'private' })}
                  trackColor={{ false: colors.border, true: colors.brand }}
                  accessibilityLabel={t('settingsSheet.publicA11yPoster')}
                  accessibilityHint={t('settingsSheet.publicHintPoster')}
                />
              </View>

              <Text style={styles.sectionLabel}>{t('settingsSheet.allowReplies')}</Text>
              <View style={styles.row}>
                <Text style={styles.rowLabel}>{t('settingsSheet.replies')}</Text>
                <Switch
                  value={document.metadata.allowReplies ?? true}
                  onValueChange={(v) => updateMetadata({ allowReplies: v })}
                  trackColor={{ false: colors.border, true: colors.brand }}
                  accessibilityLabel={t('settingsSheet.repliesA11y')}
                  accessibilityHint={t('settingsSheet.repliesHint')}
                />
              </View>

              <Text style={styles.sectionLabel}>{t('settingsSheet.allowReactions')}</Text>
              <View style={styles.row}>
                <Text style={styles.rowLabel}>{t('settingsSheet.reactions')}</Text>
                <Switch
                  value={document.metadata.allowReactions ?? true}
                  onValueChange={(v) => updateMetadata({ allowReactions: v })}
                  trackColor={{ false: colors.border, true: colors.brand }}
                  accessibilityLabel={t('settingsSheet.reactionsA11y')}
                  accessibilityHint={t('settingsSheet.reactionsHint')}
                />
              </View>

              <Text style={styles.sectionLabel}>{t('settingsSheet.expiryHours')}</Text>
              <TextInput
                style={inputStyle('expiry')}
                value={String(document.metadata.expiresInHours ?? 24)}
                onChangeText={(v) => {
                  const num = parseInt(v, 10);
                  if (!isNaN(num) && num > 0) updateMetadata({ expiresInHours: num });
                }}
                onFocus={() => setFocusedField('expiry')}
                onBlur={() => setFocusedField(null)}
                keyboardType="numeric"
                accessibilityLabel={t('settingsSheet.expiryA11y')}
                accessibilityHint={t('settingsSheet.expiryHint')}
              />
            </>
          )}

          {/* Shared: Canvas background */}
          <Text style={styles.sectionLabel}>{t('settingsSheet.background')}</Text>
          <ScrollView keyboardShouldPersistTaps="handled"
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.bgScroll}
            contentContainerStyle={styles.bgScrollContent}
          >
            {BG_PRESETS.map((bg) => {
              const presetColor = bg.value;
              const isActive = document.canvas.background.type === bg.type &&
                document.canvas.background.value === bg.value &&
                (bg.secondaryValue ? document.canvas.background.secondaryValue === bg.secondaryValue : true);
              return (
                <AnimatedPressable
                  key={bg.label}
                  onPress={() => {
                    haptic.selection();
                    updateCanvas({ background: { type: bg.type, value: bg.value, secondaryValue: bg.secondaryValue } });
                  }}
                  style={styles.bgTileWrap}
                  accessibilityLabel={t(isActive ? 'settingsSheet.bgA11ySelected' : 'settingsSheet.bgA11y', { name: t(bg.label) })}
                  accessibilityHint={t('settingsSheet.bgHint')}
                  accessibilityRole="button"
                >
                  <View
                    style={[
                      styles.bgTile,
                      { borderColor: isActive ? colors.brand : 'transparent' },
                    ]}
                  >
                    {bg.type === 'color' ? (
                      <View style={[styles.bgTileFill, { backgroundColor: presetColor }]} />
                    ) : (
                      <LinearGradient
                        colors={[bg.value, bg.secondaryValue!]}
                        style={styles.bgTileFill}
                        start={{ x: 0, y: 0 }}
                        end={{ x: 0, y: 1 }}
                      />
                    )}
                    {isActive && (
                      <View style={styles.bgCheckOverlay}>
                        <AppIcon name="checkmark-circle" size="standard" color="surface" decorative />
                      </View>
                    )}
                  </View>
                  <Text
                    style={[
                      styles.bgTileLabel,
                      { color: isActive ? colors.brand : colors.textSecondary },
                    ]}
                    numberOfLines={1}
                  >
                    {t(bg.label)}
                  </Text>
                </AnimatedPressable>
              );
            })}
          </ScrollView>

          {/* Shared: Canvas ratio. The offered formats are the composition layer's; choosing one
              re-authors the composition into the new frame rather than stretching it. */}
          <Text style={styles.sectionLabel}>{t('settingsSheet.canvasRatio')}</Text>
          <View style={styles.ratioRow}>
            {(isLook ? LOOK_CANVAS_FORMATS : POSTER_CANVAS_FORMATS).map((formatId) => (
              <RatioButton
                key={formatId}
                format={CANVAS_FORMATS[formatId]}
                current={document.canvas.aspectRatio}
                onSelect={resizeCanvasAspect}
              />
            ))}
          </View>

          {/* Draft save */}
          <View style={styles.draftSection}>
            <Text style={styles.sectionLabel}>{t('settingsSheet.draft')}</Text>
            <View style={styles.autosaveRow}>
              <Text style={styles.autosaveLabel}>
                {autosaveStatus === 'saving' ? t('settingsSheet.autosaveSaving') :
                 autosaveStatus === 'saved' ? t('settingsSheet.autosaveSaved') :
                 autosaveStatus === 'failed' ? t('settingsSheet.autosaveFailed') : t('settingsSheet.autosaveIdle')}
              </Text>
              {autosaveStatus === 'failed' && (
                <AnimatedPressable onPress={retryAutosave} style={styles.retryBtn} accessibilityLabel={t('settingsSheet.retrySaveA11y')}
                accessibilityHint={t('settingsSheet.retrySaveHint')} accessibilityRole="button">
                  <Text style={styles.retryText}>{t('settingsSheet.retry')}</Text>
                </AnimatedPressable>
              )}
            </View>
            <AnimatedPressable
              onPress={() => saveDraft()}
              style={[styles.saveBtn, !isDirty && styles.saveBtnDisabled]}
              disabled={!isDirty}
              accessibilityLabel={t('settingsSheet.saveManualA11y')}
              accessibilityHint={t('settingsSheet.saveManualHint')}
              accessibilityRole="button"
            >
              <AppIcon name="save-outline" size="sm" color="surface" decorative />
              <Text style={styles.saveBtnText}>{t('settingsSheet.save')}</Text>
            </AnimatedPressable>
          </View>
        </ScrollView>
    </SheetContainer>
  );
}

function RatioButton({ format, current, onSelect }: {
  format: { ratio: number; label: string };
  current: number;
  onSelect: (ratio: number) => void;
}) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('creator');
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const isActive = Math.abs(current - format.ratio) < 0.01;
  const { ratio } = format;
  // Visual preview: a rectangle showing the aspect ratio shape
  // Max dimensions: 32x40 box
  const previewW = ratio <= 1 ? Math.floor(28 * ratio) : 28;
  const previewH = ratio <= 1 ? 28 : Math.floor(28 / ratio);
  return (
    <AnimatedPressable
      onPress={() => onSelect(ratio)}
      style={[
        styles.ratioBtn,
        { borderColor: isActive ? colors.brand : colors.border, borderWidth: isActive ? Stroke.emphasis : Stroke.standard, backgroundColor: isActive ? withAlpha(colors.brand, 0.06) : 'transparent' },
      ]}
      accessibilityLabel={t(isActive ? 'settingsSheet.ratioA11yCurrent' : 'settingsSheet.ratioA11y', { label: format.label })}
      accessibilityHint={t('settingsSheet.ratioHint')}
      accessibilityRole="button"
    >
      <View style={[
        styles.ratioPreview,
        { width: previewW, height: previewH, backgroundColor: isActive ? colors.brand : colors.textMuted },
      ]} />
      <Text style={[styles.ratioBtnText, { color: isActive ? colors.brand : colors.textSecondary }]}>{format.label}</Text>
    </AnimatedPressable>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm },
  title: {
    fontFamily: Typography.family.semibold,
    fontSize: TypographyV2.sectionTitle.size },
  closeBtn: {
    // Grow the drawn close box to the preferred 48pt target; this header has
    // no compact chrome band that needs to remain at 36pt.
    width: Control.row,
    height: Control.row,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: Radius.sm },
  scrollBody: {
    paddingHorizontal: Space.md },
  scrollContent: {
    paddingBottom: Space.xl,
    gap: Space.xs },
  sectionLabel: {
    fontFamily: Typography.family.semibold,
    fontSize: TypographyV2.meta.size,
    color: colors.textSecondary,
    marginTop: Space.sm,
    marginBottom: Space.xs },
  input: {
    borderWidth: Stroke.standard,
    borderColor: colors.border,
    borderRadius: Radius.md,
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm,
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textPrimary },
  inputFocused: {
    borderColor: colors.brand,
    borderWidth: Stroke.emphasis },
  textArea: {
    // The multiline variant of `input` (above), which owns this field's Space.sm padding and its body type.
    // Three lines of that type visible, top-aligned: one style owns the height instead of two.
    minHeight: FieldGeometry.multiline(3, TypographyV2.body, Space.sm),
    lineHeight: TypographyV2.body.lineHeight,
    textAlignVertical: 'top' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: Space.xs },
  rowLabel: {
    fontFamily: Typography.family.medium,
    fontSize: TypographyV2.body.size,
    color: colors.textPrimary },
  ratioRow: {
    flexDirection: 'row',
    gap: Space.sm,
    flexWrap: 'wrap' },
  ratioBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm,
    borderRadius: Radius.md,
    borderWidth: Stroke.standard,
    gap: Space.xs,
    minWidth: 72,
    minHeight: 72 },
  ratioPreview: {
    borderRadius: Radius.sm },
  ratioBtnText: {
    fontFamily: Typography.family.medium,
    fontSize: TypographyV2.meta.size },
  labelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center' },
  charCount: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily },
  draftSection: {
    marginTop: Space.md,
    gap: Space.xs },
  autosaveRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm },
  autosaveLabel: {
    fontFamily: Typography.family.medium,
    fontSize: TypographyV2.meta.size,
    color: colors.textMuted },
  retryBtn: {
    paddingHorizontal: Space.sm,
    paddingVertical: Space.xs,
    borderRadius: Radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border },
  retryText: {
    fontFamily: Typography.family.semibold,
    fontSize: TypographyV2.meta.size,
    color: colors.brand },
  saveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.sm,
    minHeight: ButtonGeometry.lg.minHeight, // ButtonGeometry.lg (48): this button's radius and label already match that rung - only the height was off-grid at 50,
    paddingVertical: Space.md,
    borderRadius: Radius.lg,
    backgroundColor: colors.brand },
  saveBtnDisabled: {
    opacity: 0.4 },
  saveBtnText: {
    fontFamily: Typography.family.semibold,
    fontSize: TypographyV2.bodyStrong.size,
    color: colors.surface },
  attributionBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Space.sm,
    paddingVertical: Space.sm,
    paddingHorizontal: Space.md,
    borderRadius: Radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border },
  attributionContent: {
    flex: 1,
    gap: Space.xxs },
  attributionText: {
    fontFamily: Typography.family.medium,
    fontSize: TypographyV2.meta.size,
    color: colors.textSecondary },
  attributionDetail: {
    fontFamily: Typography.family.regular,
    fontSize: TypographyV2.meta.size,
    color: colors.textMuted },
  // ── Background picker ──
  bgScroll: {
    marginHorizontal: -Space.md },
  bgScrollContent: {
    paddingHorizontal: Space.md,
    gap: Space.sm },
  bgTileWrap: {
    alignItems: 'center',
    gap: Space.xs },
  bgTile: {
    width: MediaTile.xs.width,
    height: MediaTile.xs.height,
    borderRadius: Radius.lg,
    borderWidth: Stroke.emphasis,
    overflow: 'hidden' },
  bgTileFill: {
    width: '100%',
    height: '100%' },
  bgCheckOverlay: {
    position: 'absolute',
    top: Space.xs,
    right: Space.xs,
    width: 20,
    height: 20,
    borderRadius: Radius.full,
    backgroundColor: colors.brand,
    justifyContent: 'center',
    alignItems: 'center' },
  bgTileLabel: {
    fontFamily: Typography.family.medium,
    fontSize: TypographyV2.meta.size,
    letterSpacing: 0.1 } });
}
