import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Text, Pressable, StyleSheet, I18nManager, type TextLayoutEvent, type TextStyle, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Path as SvgPath } from 'react-native-svg';
import Reanimated, {
  useSharedValue,
  useAnimatedStyle,
  useAnimatedReaction,
  runOnJS,
  withTiming,
  withSpring,
  withRepeat,
  Easing,
  type SharedValue } from 'react-native-reanimated';
import { Control, Space, Radius } from '../../../theme/designTokens';
import { TypographyV2 } from '../../../theme/typography.v2';
import { useAppTheme } from '../../../theme/ThemeContext';
import { useReducedMotion } from '../../../hooks/useReducedMotion';
import { useMotionConfig } from '../../../hooks/useMotionConfig';
import { Motion } from '../../../theme/motionTokens';
import type { CreatorLayer } from '../../core/projectStore/composition';
import { resolveTextTypography } from '../../../../modules/thryft-media-export/src/textTypography';
import { buildCaptionHighlightPath, type CaptionLineRect } from '../../../../modules/thryft-media-export/src/captionHighlightPath';
import { textColorSegments, type TextColorRange } from '../../../../modules/thryft-media-export/src/textColorRanges';
import {
  normalizeTextTreatment, treatmentCopies, karaokeAccentColor,
  GLITCH_TIME_STEPS, GLITCH_MAX_OFFSET_EM, GLITCH_FALLOFF_CURVE,
  WAVE_PERIOD_CHARS, WAVE_AMPLITUDE_EM, WAVE_BLOCK_MAX_CHARS, BLUR_TWIN_RADIUS_EM,
  DISPLACE_JITTER_EM, DISPLACE_START_SCALE,
  STRETCH_PERIOD_MS, STRETCH_AMPLITUDE,
  BULGE_PERIOD_MS, BULGE_SWELL, BULGE_SHRINK,
  SOFT_MASK_RAMP, SOFT_MASK_DURATION_MS,
  PATH_PERIOD_MS, PATH_TRAVEL, PATH_TRAIL_PHASE,
  CRAFTY_STEP_CYCLE, CRAFTY_PERIOD_MS,
  SPOOKY_LOOP_MS, SPOOKY_POSES_PER_LOOP, SPOOKY_JITTER_EM,
  type TextAnimationId } from '../../../../modules/thryft-media-export/src/textTreatments';
import { toRgbaString } from '../../color/ColorMath';
import { parseHexToColor } from '../../color/ColorParser';
import { WHITE } from '../../color/ColorMath';
import { useCreatorFont } from '../../tools/text/useCreatorFont';
import { TEXT_LAYER_PAD_X, TEXT_LAYER_PAD_Y } from './textLayerFit';

export function TextLayerContent({ layer, canvasWidth }: { layer: Extract<CreatorLayer, { type: 'text' }>; canvasWidth: number }) {
  const { payload } = layer;
  const { colors } = useAppTheme();
  const reducedMotion = useReducedMotion();
  const { spring } = useMotionConfig();

  // Text animation driver. Shared values stay at rest state unless the
  // active animation drives them — the style worklet below only reads the
  // ones the current id uses, so adding an animation never changes the
  // rest path.
  const animProgress = useSharedValue(0);
  const animOpacity = useSharedValue(0);
  const animTranslateY = useSharedValue(0);
  const animTranslateX = useSharedValue(0);
  const animScale = useSharedValue(1);
  // glitchClock: 0→1 stepped-jitter progress (glitchIn/glitchOut/displace*).
  const glitchClock = useSharedValue(0);
  // glitchOutro: 0 = jitter decays toward rest (in), 1 = jitter grows (out).
  const glitchOutro = useSharedValue(0);
  // glitchAmp: jitter amplitude in px — em units × resolved font size.
  const glitchAmp = useSharedValue(0);
  // wavePhase: continuous loop phase for the wave animation; waveAmp is
  // the resolved px amplitude for the whole-block fallback path.
  const wavePhase = useSharedValue(0);
  const waveAmp = useSharedValue(0);
  // blurSharp: 1 = fully sharp fill, 0 = fully defocused (blur twin shown).
  const blurSharp = useSharedValue(1);
  // karaokeSV: 0→1 sweep progress for the karaoke highlight.
  const karaokeSV = useSharedValue(1);
  // loopPhase: 0→1 repeating clock for the round-2 loop families
  // (stretch / bulge / crafty / spooky); loopKind selects which curve the
  // animStyle worklet evaluates; loopAmp resolves em amplitudes to px.
  const loopPhase = useSharedValue(0);
  const loopKind = useSharedValue(0); // 0 none, 1 stretch, 2 bulge, 3 crafty, 4 spooky
  const loopAmp = useSharedValue(0);
  // maskSV: soft-mask wipe progress (0→1); maskOutro flips the edge
  // (0 = reveal in, 1 = wipe out) — the IG `outro` uniform.
  const maskSV = useSharedValue(1);
  const maskOutro = useSharedValue(0);
  // pathPhase: 0→1 repeating marquee phase; pathSpan is the measured clip
  // width in px the drift multiplies.
  const pathPhase = useSharedValue(0);
  const pathSpan = useSharedValue(0);
  const [typewriterText, setTypewriterText] = useState(payload.text);
  const [karaokeEnd, setKaraokeEnd] = useState(0);

  // Resolved before the animation effect so glitch/displace amplitudes
  // can scale by the real on-canvas font size.
  const typography = resolveTextTypography(payload, canvasWidth);

  useEffect(() => {
    const animation = (payload.textAnimation ?? 'none') as TextAnimationId;
    const textLen = payload.text?.length ?? 0;
    animProgress.value = 0;
    animOpacity.value = 0;
    animTranslateY.value = 0;
    animTranslateX.value = 0;
    animScale.value = 1;
    glitchClock.value = 0;
    glitchOutro.value = 0;
    glitchAmp.value = 0;
    wavePhase.value = 0;
    waveAmp.value = 0;
    blurSharp.value = 1;
    karaokeSV.value = 1;
    loopPhase.value = 0;
    loopKind.value = 0;
    loopAmp.value = 0;
    maskSV.value = 1;
    maskOutro.value = 0;
    pathPhase.value = 0;
    setKaraokeEnd(0);
    if (animation === 'none' || reducedMotion) {
      // Show text immediately with no animation when Reduce Motion is on
      animOpacity.value = 1;
      animProgress.value = 1;
      karaokeSV.value = 1;
      maskSV.value = 1;
      setKaraokeEnd(textLen);
      setTypewriterText(payload.text);
      return;
    }
    if (animation === 'fade') {
      animOpacity.value = withTiming(1, { duration: Motion.duration.crawl, easing: Motion.easing.entrance });
      setTypewriterText(payload.text);
    } else if (animation === 'slide') {
      animTranslateY.value = 24;
      animOpacity.value = 0;
      animOpacity.value = withTiming(1, { duration: Motion.duration.slower, easing: Motion.easing.entrance });
      animTranslateY.value = withTiming(0, { duration: Motion.duration.slower, easing: Motion.easing.entrance });
      setTypewriterText(payload.text);
    } else if (animation === 'bounce') {
      animOpacity.value = 1;
      animTranslateY.value = -16;
      animTranslateY.value = withSpring(0, spring.success);
      setTypewriterText(payload.text);
    } else if (animation === 'typewriter') {
      animOpacity.value = 1;
      setTypewriterText('');
      animProgress.value = withTiming(1, { duration: Math.max(800, (payload.text?.length ?? 0) * 60), easing: Easing.linear });
    } else if (animation === 'glitchIn') {
      // Posterized band jitter resolving to rest (IG text_glitch_in):
      // offsets decay with the stepped progress curve in the worklet.
      animOpacity.value = 1;
      glitchOutro.value = 0;
      glitchAmp.value = GLITCH_MAX_OFFSET_EM * typography.fontSize;
      glitchClock.value = withTiming(1, { duration: 750, easing: Easing.linear });
      setTypewriterText(payload.text);
    } else if (animation === 'glitchOut') {
      animOpacity.value = 1;
      glitchOutro.value = 1;
      glitchAmp.value = GLITCH_MAX_OFFSET_EM * typography.fontSize;
      glitchClock.value = withTiming(1, { duration: 750, easing: Easing.linear });
      setTypewriterText(payload.text);
    } else if (animation === 'wave') {
      // Per-glyph cosine loop (IG text_wave_loop) — phase advances 2π per
      // repeat and each glyph is offset by its index in the worklet. The
      // amplitude value also feeds the whole-block fallback when the
      // per-glyph path is not taken (long text / highlight background).
      animOpacity.value = 1;
      waveAmp.value = WAVE_AMPLITUDE_EM * typography.fontSize;
      wavePhase.value = withRepeat(
        withTiming(Math.PI * 2, { duration: 1800, easing: Easing.linear }), -1, false);
      setTypewriterText(payload.text);
    } else if (animation === 'karaoke') {
      animOpacity.value = 1;
      karaokeSV.value = 0;
      karaokeSV.value = withRepeat(
        withTiming(1, { duration: 2200, easing: Easing.linear }), -1, false);
      setTypewriterText(payload.text);
    } else if (animation === 'blurIn') {
      // Defocus → sharp: the blurred twin crossfades out (IG text_blur_in).
      blurSharp.value = 0;
      blurSharp.value = withTiming(1, { duration: Motion.duration.crawl, easing: Motion.easing.entrance });
      animOpacity.value = withTiming(1, { duration: Motion.duration.crawl, easing: Motion.easing.entrance });
      setTypewriterText(payload.text);
    } else if (animation === 'blurOut') {
      blurSharp.value = withTiming(0, { duration: Motion.duration.crawl });
      animOpacity.value = withTiming(0, { duration: Motion.duration.crawl });
      setTypewriterText(payload.text);
    } else if (animation === 'displaceIn') {
      // Scale overshoot + decaying jitter (IG text_displace_in).
      animScale.value = DISPLACE_START_SCALE;
      animScale.value = withTiming(1, { duration: 650, easing: Motion.easing.entrance });
      animOpacity.value = withTiming(1, { duration: 500 });
      glitchOutro.value = 0;
      glitchAmp.value = DISPLACE_JITTER_EM * typography.fontSize;
      glitchClock.value = withTiming(1, { duration: 650, easing: Easing.linear });
      setTypewriterText(payload.text);
    } else if (animation === 'displaceOut') {
      animScale.value = 1;
      animScale.value = withTiming(0.6, { duration: 650 });
      animOpacity.value = withTiming(0, { duration: 650 });
      glitchOutro.value = 1;
      glitchAmp.value = DISPLACE_JITTER_EM * typography.fontSize;
      glitchClock.value = withTiming(1, { duration: 650, easing: Easing.linear });
      setTypewriterText(payload.text);
    } else if (animation === 'stretch') {
      // Looping non-uniform squash (IG text_stretch): the two LUT channels
      // become phase-shifted sines evaluated in animStyle.
      animOpacity.value = 1;
      loopKind.value = 1;
      loopPhase.value = withRepeat(
        withTiming(1, { duration: STRETCH_PERIOD_MS, easing: Easing.linear }), -1, false);
      setTypewriterText(payload.text);
    } else if (animation === 'bulge') {
      // Looping pinch-and-pop scale pulse (IG text_bulge).
      animOpacity.value = 1;
      loopKind.value = 2;
      loopPhase.value = withRepeat(
        withTiming(1, { duration: BULGE_PERIOD_MS, easing: Easing.linear }), -1, false);
      setTypewriterText(payload.text);
    } else if (animation === 'crafty') {
      // Choppy posterized warp (IG text_crafty): a stepped rigid pose per
      // tick of the 4 Hz quantized clock carries the stop-motion energy.
      animOpacity.value = 1;
      loopKind.value = 3;
      loopAmp.value = typography.fontSize;
      loopPhase.value = withRepeat(
        withTiming(1, { duration: CRAFTY_PERIOD_MS, easing: Easing.linear }), -1, false);
      setTypewriterText(payload.text);
    } else if (animation === 'spooky') {
      // Stop-motion jitter + flicker (IG text_spooky): the metaball
      // droplet emitter has no rigid-body equivalent — the stepped clock,
      // the wobble and the pinch-off cadence are what carries over.
      animOpacity.value = 1;
      loopKind.value = 4;
      loopAmp.value = typography.fontSize;
      loopPhase.value = withRepeat(
        withTiming(1, { duration: SPOOKY_LOOP_MS, easing: Easing.linear }), -1, false);
      setTypewriterText(payload.text);
    } else if (animation === 'softMaskIn' || animation === 'softMaskOut') {
      // Directional alpha wipe (IG text_soft_mask_in/out): short text
      // fans out per glyph and each SoftMaskChar evaluates the swept
      // edge against its column; long/highlighted text falls back to a
      // whole-block fade — same edge, coarser granularity.
      const outro = animation === 'softMaskOut';
      maskOutro.value = outro ? 1 : 0;
      maskSV.value = 0;
      maskSV.value = withTiming(1, { duration: SOFT_MASK_DURATION_MS, easing: Easing.linear });
      const perChar = !(payload.background?.style === 'highlight')
        && textLen > 0 && textLen <= WAVE_BLOCK_MAX_CHARS;
      animOpacity.value = perChar
        ? 1
        : withTiming(outro ? 0 : 1, { duration: SOFT_MASK_DURATION_MS, easing: Easing.linear });
      setTypewriterText(payload.text);
    } else if (animation === 'path') {
      // Marquee drift (IG text_path): two copies half a period apart
      // sweep −1.5…+1.5 measured clip widths inside an overflow-hidden
      // box — the filter's 2-iteration trail.
      animOpacity.value = 1;
      pathPhase.value = withRepeat(
        withTiming(1, { duration: PATH_PERIOD_MS, easing: Easing.linear }), -1, false);
      setTypewriterText(payload.text);
    }
  }, [payload.textAnimation, payload.text, payload.background?.style, typography.fontSize,
    animProgress, animOpacity, animTranslateY, animTranslateX, animScale,
    glitchClock, glitchOutro, glitchAmp, wavePhase, waveAmp, blurSharp, karaokeSV,
    loopPhase, loopKind, loopAmp, maskSV, maskOutro, pathPhase, pathSpan,
    reducedMotion, spring]);

  // Typewriter: react to the revealed CHARACTER COUNT, not to raw progress.
  // Progress is a linear 0→1 timing, so reacting to it posted a bridge hop and a
  // substring allocation every frame for the whole reveal even when the visible
  // text had not changed. The karaoke reaction below already guards this way.
  useAnimatedReaction(
    () => Math.ceil(animProgress.value * (payload.text?.length ?? 0)),
    (chars, prev) => {
      if (chars === prev) return;
      const full = payload.text ?? '';
      runOnJS(setTypewriterText)(full.substring(0, chars));
    },
    [payload.text],
  );

  // Karaoke: the sweep is a progress-driven colour range — the reaction
  // turns the loop phase into a character count, and the ranges memo
  // below paints everything left of it in the accent colour.
  useAnimatedReaction(
    () => Math.round(karaokeSV.value * (payload.text?.length ?? 0)),
    (end, prev) => {
      if (end !== prev) runOnJS(setKaraokeEnd)(end);
    },
    [payload.text],
  );

  const animStyle = useAnimatedStyle(() => {
    // Stepped glitch/displace jitter — the maths mirrors
    // glitchOffsetEm in thryft-media-export/src/textTreatments but is
    // inlined here so the Reanimated worklet owns it (worklets cannot
    // call un-workletized module functions).
    const fract = (x: number) => x - Math.floor(x);
    let jx = 0;
    let jy = 0;
    let stepOpacity = 1;
    if (glitchAmp.value > 0) {
      const p = glitchClock.value;
      const posterized = Math.ceil(p * GLITCH_TIME_STEPS) / GLITCH_TIME_STEPS;
      const nx = fract(Math.sin((0 * 56.2 + posterized * 7.13) * 113.45) * 43758.5453);
      const ny = fract(Math.sin((0 * 19.7 + posterized * 11.31) * 89.13) * 24634.6345);
      if (glitchOutro.value > 0.5) {
        // Outro: jitter grows from 0 to max as progress runs.
        const curve = Math.pow(Math.max(0, posterized), GLITCH_FALLOFF_CURVE);
        jx = (nx - 0.5) * 2 * glitchAmp.value * curve;
        jy = (ny - 0.5) * 0.6 * glitchAmp.value * curve;
        stepOpacity = p >= 0.999 ? 0 : 1;
      } else {
        // Intro: jitter decays from max to rest.
        const curve = Math.pow(Math.max(0, 1 - posterized), GLITCH_FALLOFF_CURVE);
        jx = (nx - 0.5) * 2 * glitchAmp.value * curve;
        jy = (ny - 0.5) * 0.6 * glitchAmp.value * curve;
        stepOpacity = p <= 0.001 ? 0 : 1;
      }
    }
    // Round-2 loop families — the curves mirror stretchScale / bulgeScale /
    // craftyStepPose / spookyStepPose in the shared module, inlined so the
    // Reanimated worklet owns them.
    let loopScaleX = 1;
    let loopScaleY = 1;
    let stepRotDeg = 0;
    let stepFlicker = 1;
    let sjx = 0;
    let sjy = 0;
    if (loopKind.value === 1) {
      // stretch — decorrelated x/y sines (the two LUT channels).
      const ph = loopPhase.value * Math.PI * 2;
      loopScaleX = 1 + STRETCH_AMPLITUDE * Math.sin(ph);
      loopScaleY = 1 + STRETCH_AMPLITUDE * Math.sin(ph + 0.23 * Math.PI * 2);
    } else if (loopKind.value === 2) {
      // bulge — asymmetric cosine: brief swell, dominant pinch.
      const c = Math.cos(loopPhase.value * Math.PI * 2);
      const s = 1 + (c >= 0 ? c * BULGE_SWELL : c * BULGE_SHRINK);
      loopScaleX = s;
      loopScaleY = s;
    } else if (loopKind.value === 3) {
      // crafty — 4 Hz stepped pose: horizontal shift, vertical squash,
      // slight rotation (the shader's triangle warp as a rigid pose).
      const step = Math.floor(loopPhase.value * CRAFTY_STEP_CYCLE) % CRAFTY_STEP_CYCLE;
      const div = Math.sin(step * 0.43) + Math.cos(step * 0.63) + Math.sin(step) + 3;
      const tri = Math.abs(2 * (div - Math.floor(div)) - 1);
      const u = fract(Math.sin((step * 7.31 + 0.5) * 113.45) * 43758.5453);
      sjx = (tri - 0.5) * 0.2 * loopAmp.value;
      stepRotDeg = (u - 0.5) * 4;
      loopScaleY = 1 + (tri - 0.5) * 0.2;
    } else if (loopKind.value === 4) {
      // spooky — 12.5 fps pose clock: near-rigid wobble plus the drip
      // cadence read as an occasional alpha dip.
      const step = Math.floor(loopPhase.value * SPOOKY_POSES_PER_LOOP) % SPOOKY_POSES_PER_LOOP;
      sjx = (fract(Math.sin((step * 3.71 + 11.3) * 113.45) * 43758.5453) - 0.5)
        * 2 * SPOOKY_JITTER_EM * loopAmp.value;
      sjy = (fract(Math.sin((step * 5.13 + 29.7) * 113.45) * 43758.5453) - 0.5)
        * 2 * SPOOKY_JITTER_EM * loopAmp.value;
      stepFlicker = fract(Math.sin((step * 7.77 + 3.1) * 113.45) * 43758.5453) > 0.82 ? 0.7 : 1;
    }
    return {
      opacity: animOpacity.value * stepOpacity * stepFlicker,
      transform: [
        { translateX: animTranslateX.value + jx + sjx },
        { translateY: animTranslateY.value + jy + sjy },
        { rotate: `${stepRotDeg}deg` },
        { scaleX: animScale.value * loopScaleX },
        { scaleY: animScale.value * loopScaleY },
      ],
    };
  });

  // Blur twin opacity: sharp fill fades in as the blurred copy fades out.
  const blurTwinStyle = useAnimatedStyle(() => ({
    opacity: animOpacity.value * (1 - blurSharp.value),
  }));
  const sharpFillStyle = useAnimatedStyle(() => ({
    opacity: blurSharp.value,
  }));
  // Whole-block wave bob — used only when per-glyph wave is not rendered
  // (text too long to fan out into one node per char, or a highlight
  // background owns the layout measurement).
  const waveBlockStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: Math.cos(wavePhase.value) * waveAmp.value }],
  }));

  const unitScale = typography.unitScale;
  const authored = payload.fontReferenceWidth !== undefined;
  const font = useCreatorFont(typography.fontId);
  // Text effect styles — prefer the canonical structured fields (fill /
  // stroke / shadow / background) and fall back to the legacy
  // textColor / backgroundColor / textEffect mirrors so older documents
  // still render.
  const textColor = payload.fill ? toRgbaString(payload.fill) : payload.textColor;

  const legacyShadow = !authored && !payload.textEffect
    ? ({ headline: 4, editorial: 3, clean: 2 } as Record<string, number>)[payload.textStyle] : undefined;
  const effectStyle: TextStyle = legacyShadow ? { textShadowColor: colors.mediaOverlayScrim,
    textShadowOffset: { width: 0, height: 1 }, textShadowRadius: legacyShadow } : {};
  if (payload.shadow) {
    effectStyle.textShadowColor = toRgbaString(payload.shadow.color);
    effectStyle.textShadowOffset = { width: payload.shadow.offsetX * unitScale, height: payload.shadow.offsetY * unitScale };
    effectStyle.textShadowRadius = payload.shadow.blur * unitScale;
  } else if (payload.textEffect === 'shadow') {
    effectStyle.textShadowColor = colors.mediaOverlayScrim;
    effectStyle.textShadowOffset = { width: 2, height: 2 };
    effectStyle.textShadowRadius = 4;
  } else if (payload.textEffect === 'neon') {
    effectStyle.textShadowColor = payload.textColor;
    effectStyle.textShadowOffset = { width: 0, height: 0 };
    effectStyle.textShadowRadius = 8;
  } else if (payload.textEffect === 'glow') {
    effectStyle.textShadowColor = payload.textColor;
    effectStyle.textShadowOffset = { width: 0, height: 0 };
    effectStyle.textShadowRadius = 12;
  }

  // Stroke: RN has no text stroke — approximate with 8-directional shadow
  // copies behind the fill text (same technique as TextEditorSheet's
  // preview and the export renderer's paint-order stroke).
  const strokeWidth = (payload.stroke?.width ?? 0) * unitScale;
  const strokeOffsets = useMemo(() => {
    if (!payload.stroke || strokeWidth <= 0) return null;
    const w = strokeWidth;
    return [
      { width: -w, height: 0 }, { width: w, height: 0 },
      { width: 0, height: -w }, { width: 0, height: w },
      { width: -w, height: -w }, { width: w, height: -w },
      { width: -w, height: w }, { width: w, height: w },
    ];
  }, [payload.stroke, strokeWidth]);
  const legacyOutline =
    !payload.stroke && (payload.textEffect === 'outline' || payload.textEffect === 'glow')
      ? { color: 'transparent' as const, textShadowColor: colors.textPrimary, textShadowOffset: { width: 0, height: 0 }, textShadowRadius: 1 }
      : null;

  const textBase: TextStyle[] = [
    textStyles.text,
    { color: textColor },
    { fontFamily: typography.fontId, fontSize: typography.fontSize,
      lineHeight: typography.fontSize * typography.lineHeight, letterSpacing: typography.letterSpacing,
      textTransform: typography.uppercase ? 'uppercase' : 'none',
      // Underline is a property of the text, not of how it was authored: the
      // edit surface (`InlineTextEditor`) and the server renderer
      // (`creatorTextRenderer`) both paint it from the payload alone, so a
      // layer that never went through the authoring flow used to lose its
      // underline on the canvas while the sheet next to it showed one.
      textDecorationLine: payload.underline ? 'underline' : 'none', includeFontPadding: false },
    payload.alignment ? { textAlign: payload.alignment } : null,
  ].filter(Boolean) as TextStyle[];

  // Karaoke: the sweep is expressed as a progress-driven colour range —
  // the same mechanism authored colour ranges use — painted in the
  // complementary accent so the highlight reads against any fill. It is
  // appended last so it wins over authored ranges while it is active.
  const isKaraoke = (payload.textAnimation ?? 'none') === 'karaoke';
  const effectiveRanges = useMemo(() => {
    const authoredRanges = payload.colorRanges ?? [];
    if (!isKaraoke || karaokeEnd <= 0) return authoredRanges;
    const fillColor = payload.fill ?? parseHexToColor(payload.textColor ?? '') ?? WHITE;
    const sweep = { start: 0, end: karaokeEnd, fill: karaokeAccentColor(fillColor) };
    return [...authoredRanges, sweep];
  }, [isKaraoke, karaokeEnd, payload.colorRanges, payload.fill, payload.textColor]);

  const coloredText = useMemo(() => effectiveRanges.length
    ? textColorSegments(typewriterText, effectiveRanges).map((segment, index) => (
      <Text key={index} style={segment.fill ? { color: toRgbaString(segment.fill) } : undefined}>{segment.text}</Text>
    )) : typewriterText, [effectiveRanges, typewriterText]);

  // Composed glyph treatment: the shared evaluator returns the tinted
  // silhouette copies for this treatment at this font size; the canvas
  // stamps each copy with the same shadowed-copy technique the stroke
  // stack uses (transparency + textShadow), so the effect previews here,
  // in the sheet swatches, in the Skia exporter and on the server.
  const fillForTreatment = payload.fill ?? parseHexToColor(payload.textColor ?? '') ?? WHITE;
  const treatment = normalizeTextTreatment(payload.textTreatment);
  const underlayCopies = useMemo(() => {
    const copies: Array<{ key: string; offset: { width: number; height: number }; color: string; blur: number }> = [];
    if (treatment) {
      for (const copy of treatmentCopies(treatment, fillForTreatment, typography.fontSize)) {
        copies.push({
          key: `fx-${copies.length}`,
          offset: { width: copy.dx, height: copy.dy },
          color: toRgbaString(copy.color),
          blur: copy.blur,
        });
      }
    }
    if (strokeOffsets) {
      const strokeColor = toRgbaString(payload.stroke!.color);
      strokeOffsets.forEach((offset, i) => copies.push({
        key: `stroke-${i}`, offset, color: strokeColor, blur: 0,
      }));
    }
    return copies.length ? copies : null;
  }, [treatment, fillForTreatment, typography.fontSize, strokeOffsets, payload.stroke]);

  // Per-glyph fan-out: short text animates per character — each glyph is
  // wrapped in its own Reanimated.Text (words stay intact so wrapping
  // never splits mid-word). The wave bobs each glyph by its global index;
  // the soft-mask wipe sweeps each glyph's alpha by its normalized column
  // inside its own line. Long text or a highlight background keeps a
  // single node and the block-level fallback plays instead.
  const animation = (payload.textAnimation ?? 'none') as TextAnimationId;
  const isWave = animation === 'wave';
  const isSoftMask = animation === 'softMaskIn' || animation === 'softMaskOut';
  const isPath = animation === 'path';
  const waveHasHighlight = payload.background?.style === 'highlight';
  const charUnits = useMemo(() => {
    if (!isWave && !isSoftMask) return null;
    const chars = Array.from(typewriterText);
    if (chars.length === 0 || chars.length > WAVE_BLOCK_MAX_CHARS || waveHasHighlight) return null;
    // Per-code-point fill: expand the effective ranges into a colour per
    // char so coloured text keeps its colours while it waves/wipes.
    const fills = perCharFills(typewriterText, effectiveRanges);
    type Unit = { ch: string; fill?: string; index: number; frac: number };
    const lines: Unit[][][] = [];
    let line: Unit[][] = [[]];
    let index = 0;
    for (const ch of chars) {
      if (ch === '\n') { lines.push(line); line = [[]]; index += 1; continue; }
      const unit: Unit = { ch, fill: fills[index], index, frac: 0.5 };
      if (ch === ' ') { line.push([unit]); line.push([]); }
      else line[line.length - 1].push(unit);
      index += 1;
    }
    lines.push(line);
    // Normalized column inside the line — the soft-mask edge sweeps each
    // line simultaneously the way the shader sweeps the frame, not the
    // flattened index order.
    for (const l of lines) {
      const count = l.reduce((n, word) => n + word.length, 0);
      let i = 0;
      for (const word of l) for (const unit of word) {
        unit.frac = count > 1 ? i / (count - 1) : 0.5;
        i += 1;
      }
    }
    return lines;
  }, [isWave, isSoftMask, typewriterText, effectiveRanges, waveHasHighlight]);

  /* Joined per-line highlight (Snap caption grammar): the text is measured
   * through `onTextLayout` — RN reports each typographic line's origin and
   * advance, the same geometry the Skia exporter reads from
   * `paragraph.getLineMetrics()`. The authored padding pads every line
   * rectangle; the path builder joins them into one silhouette. While the
   * layout is unknown the shape is simply not drawn — the text itself is
   * always visible. */
  const highlightBg = payload.background?.style === 'highlight';
  // Raw typographic lines (unpadded) — the padding lives in the memo so a
  // padding edit redraws the shape even when the text layout does not refire.
  const [rawLines, setRawLines] = useState<Array<{ x: number; y: number; width: number; height: number }> | null>(null);
  const onTextLayout = useCallback((event: TextLayoutEvent) => {
    setRawLines(event.nativeEvent.lines);
  }, []);
  const highlightPath = useMemo(() => {
    if (!highlightBg || !payload.background || !rawLines || rawLines.length === 0) return null;
    const padX = payload.background.paddingX * unitScale;
    const padY = payload.background.paddingY * unitScale;
    const highlightLines: CaptionLineRect[] = rawLines.map((line) => ({
      left: line.x - padX,
      top: line.y - padY,
      right: line.x + line.width + padX,
      bottom: line.y + line.height + padY,
    }));
    return {
      d: buildCaptionHighlightPath(highlightLines, {
        cornerRadius: Math.max(1, payload.background.radius * unitScale),
        alignment: payload.alignment === 'justify' ? 'left' : payload.alignment,
        rtl: I18nManager.isRTL,
        snapUnit: typography.fontSize * 0.2,
      }),
      fill: toRgbaString(payload.background.color),
      minX: Math.min(...highlightLines.map((l) => l.left)),
      minY: Math.min(...highlightLines.map((l) => l.top)),
      maxX: Math.max(...highlightLines.map((l) => l.right)),
      maxY: Math.max(...highlightLines.map((l) => l.bottom)),
    };
  }, [highlightBg, rawLines, payload.background, payload.alignment, unitScale, typography.fontSize]);

  // The defocused twin for blur in/out — a blurred silhouette copy of the
  // fill painted under it, crossfaded by blurSharp (IG text_blur_in/out).
  const isBlur = payload.textAnimation === 'blurIn' || payload.textAnimation === 'blurOut';
  const blurTwin = isBlur ? (
    <Reanimated.Text
      allowFontScaling={false}
      style={[...textBase, {
        position: 'absolute',
        color: 'transparent',
        textShadowColor: toRgbaString(fillForTreatment),
        textShadowOffset: { width: 0, height: 0 },
        textShadowRadius: typography.fontSize * BLUR_TWIN_RADIUS_EM,
      }, blurTwinStyle]}
    >
      {typewriterText}
    </Reanimated.Text>
  ) : null;

  // Fill: per-glyph wave renders each char in its own Reanimated.Text so
  // the worklet can bob it by index; every other path stays a single
  // nested-<Text> run so colour ranges and textLayout measuring work.
  const waveJustify: ViewStyle = payload.alignment === 'left'
    ? { justifyContent: 'flex-start' }
    : payload.alignment === 'right' ? { justifyContent: 'flex-end' } : { justifyContent: 'center' };

  const fillText = charUnits ? (
    <View style={textStyles.waveWrap}>
      {charUnits.map((line, li) => (
        <View key={li} style={[textStyles.waveLine, waveJustify]}>
          {line.map((word, wi) => word.length ? (
            <View key={wi} style={textStyles.waveWord}>
              {word.map((unit) => isSoftMask ? (
                <SoftMaskChar
                  key={unit.index}
                  progress={maskSV}
                  outro={maskOutro}
                  frac={unit.frac}
                  style={[...textBase, effectStyle, unit.fill ? { color: unit.fill } : null]}
                >
                  {unit.ch}
                </SoftMaskChar>
              ) : (
                <WaveChar
                  key={unit.index}
                  phase={wavePhase}
                  index={unit.index}
                  fontSize={typography.fontSize}
                  style={[...textBase, effectStyle, unit.fill ? { color: unit.fill } : null]}
                >
                  {unit.ch}
                </WaveChar>
              ))}
            </View>
          ) : null)}
        </View>
      ))}
    </View>
  ) : isBlur ? (
    // The sharp copy's opacity rides the blur crossfade — wrapped in a
    // Reanimated.View only while a blur animation is active so the plain
    // path keeps its bare <Text> node.
    <Reanimated.View style={sharpFillStyle}>
      <Text allowFontScaling={false} onTextLayout={onTextLayout} style={[...textBase, effectStyle, legacyOutline]}>
        {coloredText}
      </Text>
    </Reanimated.View>
  ) : (
    <Text allowFontScaling={false} onTextLayout={onTextLayout} style={[...textBase, effectStyle, legacyOutline]}>
      {coloredText}
    </Text>
  );

  // Underlay copies (treatment silhouettes, then the stroke ring) stack
  // absolute beneath the fill — back-to-front, the IG compose order.
  const textBody = underlayCopies ? (
    <View>
      {underlayCopies.map((copy) => (
        <Text
          allowFontScaling={false}
          key={copy.key}
          style={[
            ...textBase,
            {
              position: 'absolute',
              color: 'transparent',
              textShadowColor: copy.color,
              textShadowOffset: copy.offset,
              textShadowRadius: copy.blur,
            },
          ]}
        >
          {typewriterText}
        </Text>
      ))}
      {blurTwin}
      {fillText}
    </View>
  ) : (
    <View>
      {blurTwin}
      {fillText}
    </View>
  );

  const textWithHighlight = highlightPath ? (
    <View style={textStyles.highlightWrap}>
      <Svg
        style={[
          textStyles.highlightSvg,
          { left: highlightPath.minX, top: highlightPath.minY,
            width: Math.max(1, highlightPath.maxX - highlightPath.minX),
            height: Math.max(1, highlightPath.maxY - highlightPath.minY) },
        ]}
        viewBox={`${highlightPath.minX} ${highlightPath.minY} ${Math.max(1, highlightPath.maxX - highlightPath.minX)} ${Math.max(1, highlightPath.maxY - highlightPath.minY)}`}
      >
        <SvgPath d={highlightPath.d} fill={highlightPath.fill} />
      </Svg>
      {textBody}
    </View>
  ) : textBody;

  // Path marquee: the clip box measures its own width so the worklet can
  // translate each copy by ±1.5 frame widths — fully out both sides, the
  // way the shader's clipped out-of-bounds sampling behaves. Two copies
  // half a period apart reproduce the 2-iteration trail.
  const pathCopyA = useAnimatedStyle(() => {
    const t = pathPhase.value - Math.floor(pathPhase.value);
    return { transform: [{ translateX: (-PATH_TRAVEL + t * 2 * PATH_TRAVEL) * pathSpan.value }] };
  });
  const pathCopyB = useAnimatedStyle(() => {
    const t = (pathPhase.value + PATH_TRAIL_PHASE) - Math.floor(pathPhase.value + PATH_TRAIL_PHASE);
    return { transform: [{ translateX: (-PATH_TRAVEL + t * 2 * PATH_TRAVEL) * pathSpan.value }] };
  });
  const textDrift = isPath ? (
    <View
      style={textStyles.pathClip}
      onLayout={(e) => { pathSpan.value = e.nativeEvent.layout.width; }}
    >
      <Reanimated.View style={pathCopyA}>{textWithHighlight}</Reanimated.View>
      <Reanimated.View style={[textStyles.pathTrail, pathCopyB]}>
        {textWithHighlight}
      </Reanimated.View>
    </View>
  ) : textWithHighlight;

  return (
    <View
      style={[
        textStyles.container, { paddingHorizontal: TEXT_LAYER_PAD_X * unitScale, paddingVertical: TEXT_LAYER_PAD_Y * unitScale },
        { opacity: payload.opacity ?? 1 },
        payload.background && !highlightBg
          ? {
              backgroundColor: toRgbaString(payload.background.color),
              borderRadius: payload.background.radius * unitScale,
              paddingHorizontal: payload.background.paddingX * unitScale,
              paddingVertical: payload.background.paddingY * unitScale }
          : payload.backgroundColor
            ? { backgroundColor: payload.backgroundColor }
            : null,
        payload.alignment === 'left' && { alignItems: 'flex-start' },
        payload.alignment === 'right' && { alignItems: 'flex-end' },
      ]}
      accessibilityLabel={`Text, ${payload.text}`}
      accessibilityHint="Displays this text on the canvas"
      accessibilityRole="text"
      accessibilityState={{ busy: !font.ready && !font.failed }}
    >
      {font.failed ? (
        <Pressable onPress={font.retry} style={({ pressed }) => ({ minWidth: 44, minHeight: Control.hit,
          justifyContent: 'center', opacity: pressed ? 0.7 : 1 })}
          accessibilityRole="button" accessibilityLabel="Retry loading this text font"
          accessibilityHint="Loads the selected font without changing your text">
          <Text style={{ color: colors.scrimTextPrimary }}>Retry font</Text>
        </Pressable>
      ) : font.ready ? (
        <Reanimated.View style={animStyle}>
          {isWave && !charUnits && !reducedMotion ? (
            <Reanimated.View style={waveBlockStyle}>{textDrift}</Reanimated.View>
          ) : textDrift}
        </Reanimated.View>
      ) : <View style={{ width: '50%', height: typography.fontSize, backgroundColor: colors.mediaOverlayScrim }} />}
    </View>
  );
}

/**
 * One waving glyph — its Reanimated style worklets off the shared loop
 * phase, offset by the glyph's position in the text (IG text_wave_loop's
 * per-glyph cosine).
 */
function WaveChar({ children, phase, index, fontSize, style }: {
  children: string;
  phase: SharedValue<number>;
  index: number;
  fontSize: number;
  style: StyleProp<TextStyle>;
}) {
  const charStyle = useAnimatedStyle(() => ({
    transform: [{
      translateY: Math.cos(phase.value + (index * Math.PI * 2) / WAVE_PERIOD_CHARS)
        * WAVE_AMPLITUDE_EM * fontSize,
    }],
  }));
  return <Reanimated.Text allowFontScaling={false} style={[style, charStyle]}>{children}</Reanimated.Text>;
}

/**
 * One glyph in the soft-mask wipe — its alpha follows the swept edge
 * (IG text_soft_mask_in/out): the shader's smoothstep against the
 * progress-driven threshold, inlined for the worklet, evaluated at this
 * glyph's normalized column inside its own line.
 */
function SoftMaskChar({ children, progress, outro, frac, style }: {
  children: string;
  progress: SharedValue<number>;
  outro: SharedValue<number>;
  frac: number;
  style: StyleProp<TextStyle>;
}) {
  const charStyle = useAnimatedStyle(() => {
    const p = progress.value * (1 + 2 * SOFT_MASK_RAMP) - SOFT_MASK_RAMP;
    const t = (frac - p) / SOFT_MASK_RAMP + 0.5;
    const c = Math.max(0, Math.min(1, t));
    const v = c * c * (3 - 2 * c);
    return { opacity: outro.value > 0.5 ? v : 1 - v };
  });
  return <Reanimated.Text allowFontScaling={false} style={[style, charStyle]}>{children}</Reanimated.Text>;
}

/**
 * Fill colour (rgba string) per code point — expands the effective colour
 * ranges so per-glyph rendering (the wave) keeps authored colours and the
 * karaoke sweep. Ranges are UTF-16 offsets; later ranges win on overlap,
 * matching textColorSegments precedence.
 */
function perCharFills(text: string, ranges: readonly TextColorRange[]): Array<string | undefined> {
  const chars = Array.from(text);
  const fills: Array<string | undefined> = new Array(chars.length).fill(undefined);
  let cursor = 0; // UTF-16 cursor — ranges are UTF-16 offsets
  let ri = 0;
  for (let i = 0; i < chars.length; i++) {
    const start = cursor;
    cursor += chars[i].length;
    const end = cursor;
    while (ri < ranges.length && ranges[ri].end <= start) ri += 1;
    let fill: TextColorRange['fill'] | undefined;
    for (let j = ri; j < ranges.length && ranges[j].start < end; j += 1) {
      fill = ranges[j].fill;
    }
    if (fill) fills[i] = toRgbaString(fill);
  }
  return fills;
}

const textStyles = StyleSheet.create({
  highlightWrap: {
    overflow: 'visible',
  },
  highlightSvg: {
    position: 'absolute',
  },
  waveWrap: {
    flexDirection: 'column',
    alignItems: 'stretch',
  },
  waveLine: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  waveWord: {
    flexDirection: 'row',
  },
  pathClip: {
    overflow: 'hidden',
  },
  pathTrail: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
  },
  container: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: Space.smPlus,
    paddingVertical: Space.xsSm,
    borderRadius: Radius.sm },
  text: {
    fontFamily: TypographyV2.body.fontFamily,
    fontSize: TypographyV2.body.size + 1,
    textAlign: 'center',
    flexWrap: 'wrap' } });
