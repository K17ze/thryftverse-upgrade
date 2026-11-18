/**
 * TextEditorSheet — bottom sheet for text editing.
 *
 * Per spec 06_TEXT_TYPOGRAPHY_EDITORIAL_SYSTEM §1:
 *   - Real text model with fill (CreatorColor), stroke, shadow, background
 *   - Every visible UI control maps to a distinct persisted value
 *   - Thin/Thick and Soft/Strong render materially differently
 *
 * Provides:
 *   - TextInput (auto-focus on open)
 *   - FontChooserRail using curated FontRegistry (spec §2, §3)
 *   - Fill color via CreatorColorPicker (spec §1)
 *   - Alignment toggle (left/center/right)
 *   - Stroke controls: enable, width slider, color picker
 *   - Shadow controls: enable, blur slider, offset X/Y, color picker
 *   - Background controls: enable, color picker, padding, radius
 *   - Animation selector (fade/rise/type/pop/slide)
 *   - Done button
 *
 * Backward compat: if a layer has old textColor/textEffect/backgroundColor,
 * they are migrated to the new fill/stroke/shadow/background fields on open.
 *
 * Decomposition (pure extraction, zero behavior change):
 *   - useTextEditorState.ts — state, migration, underline anims, handlers
 *   - textEditorShared.ts — types, option sets, helpers
 *   - textEditorStyles.ts — shared StyleSheet
 *   - textEditorPreview.tsx — live preview block
 *   - textEditorTabs.tsx — alignment + animation underline tab bars
 *   - textEditorControls.tsx — MiniSlider, EffectSectionHeader, EffectColorRow
 */
import React from 'react';
import {
  View,
  Text,
  TextInput,
} from 'react-native';
import { AppIcon } from '../../../components/common/AppIcon';
import { IconSize } from '../../../theme/iconTokens';
import { useAppTheme } from '../../../theme/ThemeContext';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import { HitSlop } from '../../../theme/designTokens';
import { SheetContainer } from '../../shared/CreatorAnimations';
// Sheet content scrolls through the sheet's own arbitration, so a downward drag
// scrolls the editor instead of dismissing the panel.
import { SheetScrollView as KeyboardAwareScrollView } from '../../shared/SheetScrollView';
import { FontChooserRail } from './FontChooserRail';
import { fontChoices } from './FontRegistry';
import type { TextStyleConfig } from './textStylePresets';
import { CreatorColorPicker } from '../../color';
import { useTextEditorState } from './useTextEditorState';
import { useEditorStyles } from './textEditorStyles';
import { useHaptic } from '../../../hooks/useHaptic';
import { TextEditorPreview } from './textEditorPreview';
import { TextTreatmentRail } from './TextTreatmentRail';
import { AlignmentTabBar, AnimationTabBar } from './textEditorTabs';
import {
  MiniSlider,
  EmphasisRow,
  EffectSectionHeader,
  EffectColorRow } from './textEditorControls';
import { AnimatedPressable } from '../../../components/AnimatedPressable';
import { KeyboardStickyView } from '../../../platform/keyboard/KeyboardProvider';

const MAX_TEXT_LENGTH = 200;

export interface TextEditorSheetProps {
  visible: boolean;
  onClose: () => void;
  initialText: string;
  initialStyle?: Partial<TextStyleConfig>;
  onConfirm: (text: string, style: TextStyleConfig) => void;
}

// ── Component ─────────────────────────────────────────────────────────

export function TextEditorSheet({
  visible,
  onClose,
  initialText,
  initialStyle,
  onConfirm }: TextEditorSheetProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('creator');
  const styles = useEditorStyles(colors);
  const haptic = useHaptic();
  const {
    inputRef,
    recents,
    addRecent,
    text,
    setText,
    fontId,
    setFontId,
    fillColor,
    setFillColor,
    strokeEnabled,
    setStrokeEnabled,
    strokeWidth,
    setStrokeWidth,
    strokeColor,
    setStrokeColor,
    shadowEnabled,
    setShadowEnabled,
    shadowBlur,
    setShadowBlur,
    shadowOffsetX,
    setShadowOffsetX,
    shadowOffsetY,
    setShadowOffsetY,
    shadowColor,
    setShadowColor,
    bgEnabled,
    setBgEnabled,
    bgRadius,
    setBgRadius,
    bgPaddingX,
    setBgPaddingX,
    bgPaddingY,
    setBgPaddingY,
    bgColor,
    setBgColor,
    bgStyle,
    setBgStyle,
    animation,
    setAnimation,
    treatment,
    setTreatment,
    expandedColor,
    alignment,
    setAlignment,
    bold,
    setBold,
    italic,
    setItalic,
    underline,
    setUnderline,
    boldAvailable,
    italicAvailable,
    setLetterSpacing,
    setLineHeight,
    letterSpacingValue,
    lineHeightValue,
    alignmentLayouts,
    alignmentUnderlineLeft,
    alignmentUnderlineWidth,
    animLayouts,
    animUnderlineLeft,
    animUnderlineWidth,
    animateUnderline,
    handleFillCommit,
    handleStrokeCommit,
    handleShadowCommit,
    handleBgCommit,
    toggleColorSection,
    handleConfirm,
    canConfirm,
    previewTextBase,
    previewColorRanges,
    previewShadow,
    strokeOffsets,
    previewText } = useTextEditorState({ visible, initialText, initialStyle, onConfirm });

  return (
    <SheetContainer visible={visible} onClose={onClose} maxHeight={0.9}>
      <View style={styles.sheetContent}>
        <KeyboardAwareScrollView
          contentContainerStyle={styles.body}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          style={styles.scrollContent}
        >
        {/* Header */}
        <View style={styles.header}>
          <Text style={[styles.title, { color: colors.textPrimary }]}>{t('text.editTitle')}</Text>
          <AnimatedPressable
            onPress={onClose}
            style={styles.closeBtn}
            accessibilityLabel={t('text.closeA11y')}
            accessibilityHint={t('text.closeHint')}
            hitSlop={HitSlop.around(IconSize.lg)}
          >
            <AppIcon name="close" size={IconSize.lg} color="textPrimary" opticalCenter={true} accessible={false} />
          </AnimatedPressable>
        </View>

          {/* ── Live preview ── */}
          <TextEditorPreview
            previewText={previewText}
            previewTextBase={previewTextBase}
            colorRanges={previewColorRanges}
            previewShadow={previewShadow}
            strokeEnabled={strokeEnabled}
            strokeColor={strokeColor}
            strokeOffsets={strokeOffsets}
            treatment={treatment}
            fillColor={fillColor}
            bgEnabled={bgEnabled}
            bgColor={bgColor}
            bgRadius={bgRadius}
            bgPaddingX={bgPaddingX}
            bgPaddingY={bgPaddingY}
            bgStyle={bgStyle}
            colors={colors}
          />

          {/* ── Text input ── */}
          <TextInput
            ref={inputRef}
            style={styles.input}
            placeholder={t('text.inputPlaceholder')}
            placeholderTextColor={colors.textMuted}
            value={text}
            onChangeText={setText}
            multiline
            maxLength={MAX_TEXT_LENGTH}
            accessibilityLabel={t('text.inputA11y')}
            accessibilityHint={t('text.inputHint')}
          />
          <Text
            style={styles.characterCount}
            accessibilityLabel={t('text.charCountA11y', { current: text.length, max: MAX_TEXT_LENGTH })}
          >
            {text.length}/{MAX_TEXT_LENGTH}
          </Text>

          {/* ── Font chooser rail ── */}
          <Text style={styles.sectionLabel}>{t('text.sectionFont')}</Text>
          <FontChooserRail
            text={text}
            fonts={fontChoices()}
            selectedId={fontId}
            onSelect={setFontId}
          />

          {/* ── Fill color ── */}
          <Text style={styles.sectionLabel}>{t('text.sectionColor')}</Text>
          <CreatorColorPicker
            color={fillColor}
            onChange={setFillColor}
            onCommit={handleFillCommit}
            mode={expandedColor === 'fill' ? 'expanded' : 'compact'}
            recents={recents}
            onCommitRecent={addRecent}
            accessibilityLabel={t('text.fillPickerA11y')}
            accessibilityHint={t('text.fillPickerHint')}
            style={styles.colorPicker}
          />

          {/* ── Alignment ── */}
          <Text style={styles.sectionLabel}>{t('text.sectionAlignment')}</Text>
          <AlignmentTabBar
            alignment={alignment}
            onSelect={setAlignment}
            layouts={alignmentLayouts}
            underlineLeft={alignmentUnderlineLeft}
            underlineWidth={alignmentUnderlineWidth}
            animateUnderline={animateUnderline}
            colors={colors}
          />

          {/* ── Emphasis (bold / italic / underline) ── */}
          <Text style={styles.sectionLabel}>{t('text.emphasis')}</Text>
          <EmphasisRow
            bold={bold}
            italic={italic}
            underline={underline}
            boldAvailable={boldAvailable}
            italicAvailable={italicAvailable}
            onToggleBold={() => setBold((v) => !v)}
            onToggleItalic={() => setItalic((v) => !v)}
            onToggleUnderline={() => setUnderline((v) => !v)}
            colors={colors}
          />

          {/* ── Spacing (tracking / leading) ── */}
          <Text style={styles.sectionLabel}>{t('text.spacing')}</Text>
          <MiniSlider
            label={t('text.tracking')}
            accessibilityLabel={t('text.trackingSlider')}
            value={letterSpacingValue}
            min={-2}
            max={4}
            step={0.1}
            valueFormatter={(v) => `${v.toFixed(1)}px`}
            onChange={setLetterSpacing}
            colors={colors}
          />
          <MiniSlider
            label={t('text.lineHeight')}
            accessibilityLabel={t('text.lineHeightSlider')}
            value={lineHeightValue}
            min={0.9}
            max={2}
            step={0.05}
            valueFormatter={(v) => `×${v.toFixed(2)}`}
            onChange={setLineHeight}
            colors={colors}
          />

          {/* ── Stroke section ── */}
          <EffectSectionHeader
            label={t('text.sectionStroke')}
            subject={t('text.subjectStroke')}
            enabled={strokeEnabled}
            onToggle={() => setStrokeEnabled((v) => !v)}
            colors={colors}
          />

          {strokeEnabled && (
            <View style={styles.effectControls}>
              <MiniSlider
                label={t('text.sliderWidth')}
                value={strokeWidth}
                min={0}
                max={20}
                step={0.5}
                valueFormatter={(v) => `${v.toFixed(1)}px`}
                onChange={setStrokeWidth}
                colors={colors}
              />
              <EffectColorRow
                label={t('text.sectionStroke')}
                subject={t('text.subjectStroke')}
                color={strokeColor}
                expanded={expandedColor === 'stroke'}
                onToggle={() => toggleColorSection('stroke')}
                onChange={setStrokeColor}
                onCommit={handleStrokeCommit}
                recents={recents}
                onCommitRecent={addRecent}
                colors={colors}
              />
            </View>
          )}

          {/* ── Shadow section ── */}
          <EffectSectionHeader
            label={t('text.sectionShadow')}
            subject={t('text.subjectShadow')}
            enabled={shadowEnabled}
            onToggle={() => setShadowEnabled((v) => !v)}
            colors={colors}
          />

          {shadowEnabled && (
            <View style={styles.effectControls}>
              <MiniSlider
                label={t('text.sliderBlur')}
                value={shadowBlur}
                min={0}
                max={30}
                step={0.5}
                valueFormatter={(v) => `${v.toFixed(1)}px`}
                onChange={setShadowBlur}
                colors={colors}
              />
              <MiniSlider
                label={t('text.sliderOffsetX')}
                value={shadowOffsetX}
                min={-20}
                max={20}
                step={1}
                valueFormatter={(v) => `${v}px`}
                onChange={setShadowOffsetX}
                colors={colors}
              />
              <MiniSlider
                label={t('text.sliderOffsetY')}
                value={shadowOffsetY}
                min={-20}
                max={20}
                step={1}
                valueFormatter={(v) => `${v}px`}
                onChange={setShadowOffsetY}
                colors={colors}
              />
              <EffectColorRow
                label={t('text.sectionShadow')}
                subject={t('text.subjectShadow')}
                color={shadowColor}
                expanded={expandedColor === 'shadow'}
                onToggle={() => toggleColorSection('shadow')}
                onChange={setShadowColor}
                onCommit={handleShadowCommit}
                recents={recents}
                onCommitRecent={addRecent}
                colors={colors}
              />
            </View>
          )}

          {/* ── Background section ── */}
          <EffectSectionHeader
            label={t('text.sectionBackground')}
            subject={t('text.subjectBackground')}
            enabled={bgEnabled}
            onToggle={() => setBgEnabled((v) => !v)}
            colors={colors}
          />

          {bgEnabled && (
            <View style={styles.effectControls}>
              <View style={styles.sliderHeader}>
                <Text style={[styles.sliderLabel, { color: colors.textSecondary }]}>{t('text.shapeLabel')}</Text>
                <View style={styles.tabBar}>
                  {(['block', 'highlight'] as const).map((shape) => (
                    <AnimatedPressable
                      key={shape}
                      onPress={() => { haptic.selection(); setBgStyle(shape); }}
                      style={styles.shapeOption}
                      accessibilityLabel={shape === 'block' ? t('text.shapeBlockA11y') : t('text.shapeLinesA11y')}
                      accessibilityHint={shape === 'block'
                        ? t('text.shapeBlockHint')
                        : t('text.shapeLinesHint')}
                      accessibilityRole="button"
                      accessibilityState={{ selected: bgStyle === shape }}
                    >
                      <Text style={[styles.sliderValue, { color: bgStyle === shape ? colors.brand : colors.textMuted }]}>
                        {shape === 'block' ? t('text.shapeBlock') : t('text.shapeLines')}
                      </Text>
                    </AnimatedPressable>
                  ))}
                </View>
              </View>
              <MiniSlider
                label={t('text.sliderPaddingH')}
                value={bgPaddingX}
                min={0}
                max={40}
                step={1}
                valueFormatter={(v) => `${v}px`}
                onChange={setBgPaddingX}
                colors={colors}
              />
              <MiniSlider
                label={t('text.sliderPaddingV')}
                value={bgPaddingY}
                min={0}
                max={40}
                step={1}
                valueFormatter={(v) => `${v}px`}
                onChange={setBgPaddingY}
                colors={colors}
              />
              <MiniSlider
                label={t('text.sliderRadius')}
                value={bgRadius}
                min={0}
                max={30}
                step={1}
                valueFormatter={(v) => `${v}px`}
                onChange={setBgRadius}
                colors={colors}
              />
              <EffectColorRow
                label={t('text.sectionBackground')}
                subject={t('text.subjectBackground')}
                color={bgColor}
                expanded={expandedColor === 'background'}
                onToggle={() => toggleColorSection('background')}
                onChange={setBgColor}
                onCommit={handleBgCommit}
                recents={recents}
                onCommitRecent={addRecent}
                colors={colors}
              />
            </View>
          )}

          {/* ── Composed treatment picker — every tile renders the real
             copies the evaluator produces, so what the swatch shows is
             what the layer, the exporter and the server will paint ── */}
          <Text style={styles.sectionLabel}>{t('text.sectionEffect')}</Text>
          <TextTreatmentRail
            treatment={treatment}
            onSelect={setTreatment}
            fillColor={fillColor}
            colors={colors}
          />

          {/* ── Animation selector ── */}
          <Text style={styles.sectionLabel}>{t('text.sectionAnimation')}</Text>
          <AnimationTabBar
            animation={animation}
            onSelect={setAnimation}
            layouts={animLayouts}
            underlineLeft={animUnderlineLeft}
            underlineWidth={animUnderlineWidth}
            animateUnderline={animateUnderline}
            fillColor={fillColor}
            colors={colors}
          />

        </KeyboardAwareScrollView>

        {/* Keep the primary commit action in reach while the styling controls scroll. */}
        <KeyboardStickyView style={styles.footer}>
          <AnimatedPressable
            onPress={handleConfirm}
            style={[styles.confirmBtn, !canConfirm && styles.confirmBtnDisabled]}
            disabled={!canConfirm}
            accessibilityLabel={t('common:buttons.done')}
            accessibilityHint={t('text.doneHint')}
            accessibilityRole="button"
            accessibilityState={{ disabled: !canConfirm }}
          >
            <Text style={[styles.confirmBtnText, !canConfirm && { color: colors.textMuted }]}>{t('common:buttons.done')}</Text>
            <AppIcon
              name="check"
              size={IconSize.sm}
              color={canConfirm ? 'textInverse' : 'textMuted'}
              opticalCenter={true}
              accessible={false}
            />
          </AnimatedPressable>
        </KeyboardStickyView>
      </View>
    </SheetContainer>
  );
}
