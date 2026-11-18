/**
 * useTextEditorState — state model for TextEditorSheet.
 *
 * Extracted from TextEditorSheet.tsx (pure extraction, zero behavior change):
 * owns the text style state, legacy-field migration on open, tab underline
 * spring animations, color-commit handlers, derived preview styles, and the
 * confirm payload builder.
 *
 * Backward compat: if a layer has old textColor/textEffect/backgroundColor,
 * they are migrated to the new fill/stroke/shadow/background fields on open.
 */
import { useState, useCallback, useMemo, useRef, useEffect } from 'react';
import { Animated, TextInput, type TextStyle } from 'react-native';
import { Motion } from '../../../theme/motionTokens';
import { normalizeTextColorRanges, rebaseTextColorRanges } from '../../../../modules/thryft-media-export/src/textColorRanges';
import { useHaptic } from '../../../hooks/useHaptic';
import { useReducedMotion } from '../../../hooks/useReducedMotion';
import { authorTextTypography, resolveTextTypography, textStyleDefinition, TEXT_REFERENCE_WIDTH } from '../../../../modules/thryft-media-export/src/textTypography';
import {
  DEFAULT_TEXT_STYLE,
  type TextStyleConfig } from './textStylePresets';
import { getFontById } from './FontRegistry';
import {
  useCreatorColorHistory,
  toHexString,
  BLACK,
  WHITE,
  type CreatorColor } from '../../color';
import {
  ALIGNMENTS,
  ANIMATIONS,
  ANIMATION_TO_PAYLOAD,
  hexToColor,
  colorToRgba,
  type AlignmentKey,
  type AnimationKey,
  type ColorSection,
  type TreatmentKey } from './textEditorShared';

export interface TextEditorStateOptions {
  visible: boolean;
  initialText: string;
  initialStyle?: Partial<TextStyleConfig>;
  onConfirm: (text: string, style: TextStyleConfig) => void;
}

export function useTextEditorState({
  visible,
  initialText,
  initialStyle,
  onConfirm }: TextEditorStateOptions) {
  const haptic = useHaptic();
  const reducedMotion = useReducedMotion();
  const inputRef = useRef<TextInput>(null);
  const confirmed = useRef(false);
  const { recents, commitColor: addRecent } = useCreatorColorHistory();

  // ── State ──
  const [text, setTextValue] = useState(initialText);
  const textDraft = useRef({ text: initialText, colorRanges: normalizeTextColorRanges(initialText, initialStyle?.colorRanges) });
  const setText = useCallback((value: string) => {
    textDraft.current = { text: value,
      colorRanges: rebaseTextColorRanges(textDraft.current.text, value, textDraft.current.colorRanges) };
    setTextValue(value);
  }, []);
  const [fontId, setFontId] = useState<string>(initialStyle?.textStyle ?? DEFAULT_TEXT_STYLE.textStyle);

  // Fill color (CreatorColor)
  const [fillColor, setFillColor] = useState<CreatorColor>(
    initialStyle?.fill ?? (initialStyle?.textColor ? hexToColor(initialStyle.textColor) : WHITE),
  );

  // Alignment
  const [alignment, setAlignment] = useState<AlignmentKey>(
    initialStyle?.alignment ?? DEFAULT_TEXT_STYLE.alignment,
  );

  // Emphasis — Snap's text action carries bold/italic/underline as orthogonal
  // attributes. Underline renders everywhere; bold/italic only resolve into a
  // real font file for faces that bundle the weight (Inter, Playfair).
  const [bold, setBold] = useState(initialStyle?.bold ?? false);
  const [italic, setItalic] = useState(initialStyle?.italic ?? false);
  const [underline, setUnderline] = useState(initialStyle?.underline ?? false);

  // Spacing — undefined means "the active preset's own tracking/leading",
  // matching how resolveTextTypography falls back for unauthored fields.
  const [letterSpacing, setLetterSpacing] = useState<number | undefined>(initialStyle?.letterSpacing);
  const [lineHeight, setLineHeight] = useState<number | undefined>(initialStyle?.lineHeight);

  // Stroke
  const [strokeEnabled, setStrokeEnabled] = useState(Boolean(initialStyle?.stroke));
  const [strokeWidth, setStrokeWidth] = useState(initialStyle?.stroke?.width ?? 2);
  const [strokeColor, setStrokeColor] = useState<CreatorColor>(initialStyle?.stroke?.color ?? BLACK);

  // Shadow
  const [shadowEnabled, setShadowEnabled] = useState(Boolean(initialStyle?.shadow));
  const [shadowBlur, setShadowBlur] = useState(initialStyle?.shadow?.blur ?? 4);
  const [shadowOffsetX, setShadowOffsetX] = useState(initialStyle?.shadow?.offsetX ?? 0);
  const [shadowOffsetY, setShadowOffsetY] = useState(initialStyle?.shadow?.offsetY ?? 2);
  const [shadowColor, setShadowColor] = useState<CreatorColor>(initialStyle?.shadow?.color ?? BLACK);

  // Background
  const [bgEnabled, setBgEnabled] = useState(Boolean(initialStyle?.background));
  const [bgRadius, setBgRadius] = useState(initialStyle?.background?.radius ?? 4);
  const [bgPaddingX, setBgPaddingX] = useState(initialStyle?.background?.paddingX ?? 8);
  const [bgPaddingY, setBgPaddingY] = useState(initialStyle?.background?.paddingY ?? 4);
  const [bgColor, setBgColor] = useState<CreatorColor>(initialStyle?.background?.color ?? BLACK);
  const [bgStyle, setBgStyle] = useState<'block' | 'highlight'>(initialStyle?.background?.style ?? 'block');

  // Animation
  const [animation, setAnimation] = useState<AnimationKey>('none');

  // Composed glyph treatment (extrude / block / chromatic / offset / lift)
  const [treatment, setTreatment] = useState<TreatmentKey>(initialStyle?.textTreatment ?? 'none');

  // Track which color section is expanded (only one at a time)
  const [expandedColor, setExpandedColor] = useState<ColorSection | null>(null);

  // Only faces that bundle a heavier weight or an italic cut can draw the
  // matching emphasis — the toggles are disabled otherwise so a flag that
  // renders nothing can never be authored.
  const boldAvailable = getFontById(fontId)?.weights.some((weight) => weight >= 700) ?? false;
  const italicAvailable = getFontById(fontId)?.italicAvailable ?? false;

  // ── Tab underline animations ──────────────────────────────────────
  // Alignment tabs (3 fixed-width)
  const alignmentLayouts = useRef<Array<{ x: number; width: number }>>([]);
  const alignmentUnderlineLeft = useRef(new Animated.Value(0)).current;
  const alignmentUnderlineWidth = useRef(new Animated.Value(0)).current;

  // Animation tabs (horizontal scroll, variable width)
  const animLayouts = useRef<Array<{ x: number; width: number }>>([]);
  const animUnderlineLeft = useRef(new Animated.Value(0)).current;
  const animUnderlineWidth = useRef(new Animated.Value(0)).current;

  const animateUnderline = useCallback(
    (
      layouts: Array<{ x: number; width: number }>,
      leftVal: Animated.Value,
      widthVal: Animated.Value,
      index: number,
    ) => {
      const layout = layouts[index];
      if (!layout) return;
      if (reducedMotion) {
        leftVal.setValue(layout.x);
        widthVal.setValue(layout.width);
      } else {
        Animated.parallel([
          Animated.spring(leftVal, {
            toValue: layout.x,
            useNativeDriver: false, // left/width are not native-driver supported
            stiffness: Motion.spring.indicator.stiffness,
            damping: Motion.spring.indicator.damping }),
          Animated.spring(widthVal, {
            toValue: layout.width,
            useNativeDriver: false, // left/width are not native-driver supported
            stiffness: Motion.spring.indicator.stiffness,
            damping: Motion.spring.indicator.damping }),
        ]).start();
      }
    },
    [reducedMotion],
  );

  // Animate alignment underline when alignment changes
  useEffect(() => {
    const idx = ALIGNMENTS.findIndex((a) => a.key === alignment);
    if (idx >= 0) {
      animateUnderline(alignmentLayouts.current, alignmentUnderlineLeft, alignmentUnderlineWidth, idx);
    }
  }, [alignment, animateUnderline, alignmentUnderlineLeft, alignmentUnderlineWidth]);

  // Animate animation underline when animation changes
  useEffect(() => {
    const idx = ANIMATIONS.findIndex((a) => a.key === animation);
    if (idx >= 0) {
      animateUnderline(animLayouts.current, animUnderlineLeft, animUnderlineWidth, idx);
    }
  }, [animation, animateUnderline, animUnderlineLeft, animUnderlineWidth]);

  // ── Migrate legacy fields on open ──
  // Treat the incoming layer data as the editor session's initial snapshot.
  // Callers key the sheet by the edited layer; depending on the style object
  // identity here would rehydrate the whole form on ordinary parent renders
  // (and discard unsaved text/style changes).
  useEffect(() => {
    if (visible) {
      confirmed.current = false;
      textDraft.current = { text: initialText, colorRanges: normalizeTextColorRanges(initialText, initialStyle?.colorRanges) };
      setTextValue(initialText);
      setFontId(initialStyle?.textStyle ?? DEFAULT_TEXT_STYLE.textStyle);

      // Migrate textColor → fill
      if (initialStyle?.fill) {
        setFillColor(initialStyle.fill);
      } else if (initialStyle?.textColor) {
        setFillColor(hexToColor(initialStyle.textColor));
      } else {
        setFillColor(WHITE);
      }

      setAlignment(initialStyle?.alignment ?? DEFAULT_TEXT_STYLE.alignment);
      setBold(initialStyle?.bold ?? false);
      setItalic(initialStyle?.italic ?? false);
      setUnderline(initialStyle?.underline ?? false);
      setLetterSpacing(initialStyle?.letterSpacing);
      setLineHeight(initialStyle?.lineHeight);

      // Migrate textEffect → stroke/shadow
      const effect = initialStyle?.textEffect;
      if (initialStyle?.stroke) {
        setStrokeEnabled(true);
        setStrokeWidth(initialStyle.stroke.width);
        setStrokeColor(initialStyle.stroke.color);
      } else if (effect === 'outline' || effect === 'glow') {
        setStrokeEnabled(true);
        setStrokeWidth(effect === 'glow' ? 4 : 2);
        setStrokeColor(BLACK);
      } else {
        setStrokeEnabled(false);
        setStrokeWidth(2);
        setStrokeColor(BLACK);
      }

      if (initialStyle?.shadow) {
        setShadowEnabled(true);
        setShadowBlur(initialStyle.shadow.blur);
        setShadowOffsetX(initialStyle.shadow.offsetX);
        setShadowOffsetY(initialStyle.shadow.offsetY);
        setShadowColor(initialStyle.shadow.color);
      } else if (effect === 'shadow' || effect === 'neon') {
        setShadowEnabled(true);
        setShadowBlur(effect === 'neon' ? 12 : 4);
        setShadowOffsetX(0);
        setShadowOffsetY(2);
        setShadowColor(effect === 'neon' ? { ...WHITE, a: 0.8 } : { ...BLACK, a: 0.8 });
      } else {
        setShadowEnabled(false);
        setShadowBlur(4);
        setShadowOffsetX(0);
        setShadowOffsetY(2);
        setShadowColor(BLACK);
      }

      // Migrate backgroundColor → background
      if (initialStyle?.background) {
        setBgEnabled(true);
        setBgRadius(initialStyle.background.radius);
        setBgPaddingX(initialStyle.background.paddingX);
        setBgPaddingY(initialStyle.background.paddingY);
        setBgColor(initialStyle.background.color);
        setBgStyle(initialStyle.background.style ?? 'block');
      } else if (initialStyle?.backgroundColor) {
        setBgEnabled(true);
        setBgRadius(4);
        setBgPaddingX(8);
        setBgPaddingY(4);
        setBgColor(hexToColor(initialStyle.backgroundColor));
      } else {
        setBgEnabled(false);
        setBgRadius(4);
        setBgPaddingX(8);
        setBgPaddingY(4);
        setBgColor(BLACK);
        setBgStyle('block');
      }

      // 'rise' and 'slide' share one payload value — resolve to the tab
      // whose key names the payload exactly, else the first payload match,
      // so a 'slide' payload highlights Slide rather than its alias.
      setAnimation((
        ANIMATIONS.find(option => option.key === initialStyle?.textAnimation)
        ?? ANIMATIONS.find(option => ANIMATION_TO_PAYLOAD[option.key] === initialStyle?.textAnimation)
      )?.key ?? 'none');
      setTreatment(initialStyle?.textTreatment ?? 'none');
      setExpandedColor(null);

      // Auto-focus the input on open.
      const t = setTimeout(() => inputRef.current?.focus(), 120);
      return () => clearTimeout(t);
    }
  // The sheet is keyed by editing-layer identity at its composition points.
  // Re-read the latest props when it opens, but preserve the draft for the
  // lifetime of that open session.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  // ── Color picker handlers ──
  const handleFillCommit = useCallback((c: CreatorColor) => {
    setFillColor(c);
    addRecent(c);
  }, [addRecent]);

  const handleStrokeCommit = useCallback((c: CreatorColor) => {
    setStrokeColor(c);
    addRecent(c);
  }, [addRecent]);

  const handleShadowCommit = useCallback((c: CreatorColor) => {
    setShadowColor(c);
    addRecent(c);
  }, [addRecent]);

  const handleBgCommit = useCallback((c: CreatorColor) => {
    setBgColor(c);
    addRecent(c);
  }, [addRecent]);

  const toggleColorSection = useCallback((section: ColorSection) => {
    haptic.selection();
    setExpandedColor((prev) => (prev === section ? null : section));
  }, [haptic]);

  // ── Confirm ──
  const handleConfirm = useCallback(() => {
    const value = textDraft.current.text;
    if (confirmed.current || !value.trim()) return;
    confirmed.current = true;

    const style: TextStyleConfig = {
      ...initialStyle,
      text: value,
      colorRanges: textDraft.current.colorRanges,
      textStyle: fontId,
      // Legacy fields (backward compat)
      textColor: toHexString(fillColor),
      backgroundColor: bgEnabled ? toHexString(bgColor) : undefined,
      alignment,
      opacity: initialStyle?.opacity ?? 1,
      textEffect: strokeEnabled ? 'outline' : shadowEnabled ? 'shadow' : 'none',
      // 'none' is never persisted — the field is simply omitted, matching
      // the schema's optional() shape.
      textTreatment: treatment === 'none' ? undefined : treatment,
      textAnimation: ANIMATION_TO_PAYLOAD[animation],
      // Emphasis attributes stay orthogonal to the style id, but are only
      // written when the active face can actually draw them.
      bold: bold && boldAvailable ? true : undefined,
      italic: italic && italicAvailable ? true : undefined,
      underline: underline || undefined,
      letterSpacing,
      lineHeight,
      // New canonical fields
      fill: fillColor,
      stroke: strokeEnabled ? { color: strokeColor, width: strokeWidth } : undefined,
      shadow: shadowEnabled
        ? { color: shadowColor, blur: shadowBlur, offsetX: shadowOffsetX, offsetY: shadowOffsetY }
        : undefined,
      background: bgEnabled
        ? { color: bgColor, radius: bgRadius, paddingX: bgPaddingX, paddingY: bgPaddingY, style: bgStyle }
        : undefined };

    haptic.light();
    const authored = authorTextTypography(style);
    if (fontId === initialStyle?.textStyle && initialStyle.fontFamilyId) {
      authored.fontFamilyId = initialStyle.fontFamilyId;
    }
    onConfirm(value, authored);
  }, [
    text, fontId, fillColor, alignment, bold, italic, underline, letterSpacing, lineHeight,
    boldAvailable, italicAvailable,
    strokeEnabled, strokeWidth, strokeColor,
    shadowEnabled, shadowBlur, shadowOffsetX, shadowOffsetY, shadowColor,
    bgEnabled, bgColor, bgRadius, bgPaddingX, bgPaddingY, bgStyle, animation, treatment,
    haptic, onConfirm, initialStyle,
  ]);

  // ── Preview style ──
  // The resolver only applies bold/italic and authored spacing to *authored*
  // payloads (fontReferenceWidth set), so force the authored context at the
  // reference width. For an unauthored initialStyle this resolves identical
  // size/leading/tracking as before — only the font file gains emphasis.
  const previewFontStyle = useMemo(
    () => resolveTextTypography({ ...initialStyle, textStyle: fontId,
      fontFamilyId: fontId === initialStyle?.textStyle && initialStyle.fontFamilyId
        ? initialStyle.fontFamilyId : textStyleDefinition(fontId).fontId,
      fontReferenceWidth: initialStyle?.fontReferenceWidth ?? TEXT_REFERENCE_WIDTH,
      fontSize: initialStyle?.fontReferenceWidth !== undefined ? initialStyle?.fontSize : undefined,
      bold, italic, letterSpacing, lineHeight }, TEXT_REFERENCE_WIDTH),
    [fontId, initialStyle, bold, italic, letterSpacing, lineHeight],
  );

  const canConfirm = text.trim().length > 0;

  // ── Preview text style with effects ──
  const previewTextBase: TextStyle = {
    fontSize: previewFontStyle.fontSize,
    fontFamily: previewFontStyle.fontId,
    lineHeight: previewFontStyle.fontSize * previewFontStyle.lineHeight,
    letterSpacing: previewFontStyle.letterSpacing,
    includeFontPadding: false,
    textTransform: previewFontStyle.uppercase ? 'uppercase' : 'none',
    textAlign: alignment,
    opacity: initialStyle?.opacity ?? 1,
    textDecorationLine: underline ? 'underline' : 'none',
    color: colorToRgba(fillColor) };

  // Shadow style for preview
  const previewShadow: TextStyle = shadowEnabled
    ? {
        textShadowColor: colorToRgba(shadowColor),
        textShadowOffset: { width: shadowOffsetX, height: shadowOffsetY },
        textShadowRadius: shadowBlur }
    : {};

  // Stroke preview: use multi-shadow technique (8 directions)
  const strokeOffsets = useMemo(() => {
    if (!strokeEnabled || strokeWidth <= 0) return [];
    const w = strokeWidth;
    return [
      { width: -w, height: 0 },
      { width: w, height: 0 },
      { width: 0, height: -w },
      { width: 0, height: w },
      { width: -w, height: -w },
      { width: w, height: -w },
      { width: -w, height: w },
      { width: w, height: w },
    ];
  }, [strokeEnabled, strokeWidth]);

  const previewText = text.trim() ? text : 'Your text preview';

  return {
    inputRef,
    recents,
    addRecent,
    text,
    setText,
    fontId,
    setFontId,
    fillColor,
    setFillColor,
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
    letterSpacing,
    setLetterSpacing,
    lineHeight,
    setLineHeight,
    // Concrete slider values — the authored number, else the preset's own.
    letterSpacingValue: letterSpacing ?? textStyleDefinition(fontId).spacing,
    lineHeightValue: lineHeight ?? textStyleDefinition(fontId).lineHeight,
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
    previewColorRanges: text.trim() ? textDraft.current.colorRanges : undefined,
    previewShadow,
    strokeOffsets,
    previewText };
}
