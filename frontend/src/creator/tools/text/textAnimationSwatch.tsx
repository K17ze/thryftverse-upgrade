/**
 * textAnimationSwatch — live "Aa" preview for the animation rail.
 *
 * Every tile runs the same curve family the canvas driver plays (the
 * worklet maths mirror thryft-media-export/src/textTreatments), so the
 * rail previews the actual motion instead of promising it with an icon —
 * the same no-chrome-without-an-engine rule as TextTreatmentRail.
 */
import React, { useEffect } from 'react';
import { StyleSheet, Text, View, type StyleProp, type TextStyle } from 'react-native';
import Reanimated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { TypographyV2 } from '../../../theme/typography.v2';
import { useReducedMotion } from '../../../hooks/useReducedMotion';
import {
  STRETCH_AMPLITUDE, BULGE_SWELL, BULGE_SHRINK,
  SOFT_MASK_RAMP, DISPLACE_START_SCALE,
} from '../../../../modules/thryft-media-export/src/textTreatments';
import type { AnimationKey } from './textEditorShared';

const SWATCH_TEXT = 'Aa';
const SWATCH_FONT_SIZE = 18;

/** Loop length per animation — the driver's period where the effect
 * loops, a comfortable replay cadence for one-shot entrances/exits. */
const SWATCH_DURATION: Record<Exclude<AnimationKey, 'none'>, number> = {
  fade: 1600,
  rise: 1400,
  type: 1600,
  pop: 1400,
  slide: 1600,
  glitchIn: 1400,
  glitchOut: 1400,
  wave: 1800,
  karaoke: 2200,
  blurIn: 1600,
  blurOut: 1600,
  displaceIn: 1400,
  displaceOut: 1400,
  stretch: 3400,
  bulge: 2600,
  softMaskIn: 1600,
  softMaskOut: 1600,
  path: 3400,
  crafty: 3000,
  spooky: 1600,
};

/** One-shot entrances/exits hold their end state for the tail of the
 * loop so the tile reads as motion-then-rest, not a strobing reset. */
function oneShot(phase: number): number {
  return Math.min(1, phase / 0.72);
}

type TransformEntry =
  | { translateX: number } | { translateY: number }
  | { scale: number } | { scaleX: number } | { scaleY: number }
  | { rotate: string };

interface SwatchProps {
  id: AnimationKey;
  /** The fill the user picked — previews tint from the real colour. */
  color: string;
  /** Complementary accent for the karaoke sweep tile. */
  accentColor: string;
}

/**
 * One glyph in a per-char swatch — the wave phase-shifts by glyph index,
 * the soft-mask edge sweeps by normalized column, the typewriter steps a
 * reveal, karaoke wipes the accent colour per glyph. `index` is the
 * glyph's position in the two-letter swatch.
 */
function SwatchChar({ children, style, id, phase, index }: {
  children: string;
  style: StyleProp<TextStyle>;
  id: AnimationKey;
  phase: SharedValue<number>;
  index: number;
}) {
  const charStyle = useAnimatedStyle(() => {
    const ph = phase.value;
    switch (id) {
      case 'wave':
        return { transform: [{ translateY: Math.cos(ph * Math.PI * 2 + (index * Math.PI * 2) / 8) * 1.6 }] };
      case 'softMaskIn': {
        const p = oneShot(ph) * (1 + 2 * SOFT_MASK_RAMP) - SOFT_MASK_RAMP;
        const t = Math.max(0, Math.min(1, (index - p) / SOFT_MASK_RAMP + 0.5));
        return { opacity: 1 - t * t * (3 - 2 * t) };
      }
      case 'softMaskOut': {
        const p = oneShot(ph) * (1 + 2 * SOFT_MASK_RAMP) - SOFT_MASK_RAMP;
        const t = Math.max(0, Math.min(1, (index - p) / SOFT_MASK_RAMP + 0.5));
        return { opacity: t * t * (3 - 2 * t) };
      }
      case 'type':
        return { opacity: ph > 0.1 + index * 0.45 ? 1 : 0 };
      default:
        return {};
    }
  });
  return (
    <Reanimated.Text allowFontScaling={false} style={[style, charStyle]}>
      {children}
    </Reanimated.Text>
  );
}

/** The accent copy of one glyph for the karaoke wipe — its opacity
 * climbs as the sweep reaches `revealAt`. */
function KaraokeChar({ children, style, phase, revealAt }: {
  children: string;
  style: StyleProp<TextStyle>;
  phase: SharedValue<number>;
  revealAt: number;
}) {
  const accentStyle = useAnimatedStyle(() => ({
    opacity: Math.max(0, Math.min(1, (phase.value - revealAt) * 3)),
  }));
  return (
    <Reanimated.Text allowFontScaling={false} accessible={false}
      style={[style, { position: 'absolute', left: 0, top: 0 }, accentStyle]}>
      {children}
    </Reanimated.Text>
  );
}

export function AnimationSwatch({ id, color, accentColor }: SwatchProps) {
  const reducedMotion = useReducedMotion();
  const phase = useSharedValue(1);

  useEffect(() => {
    if (id === 'none' || reducedMotion) {
      phase.value = 1;
      return;
    }
    phase.value = 0;
    phase.value = withRepeat(
      withTiming(1, { duration: SWATCH_DURATION[id], easing: Easing.linear }), -1, false);
    return () => { phase.value = 1; };
  }, [id, reducedMotion, phase]);

  const base: TextStyle = {
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    fontSize: SWATCH_FONT_SIZE,
    includeFontPadding: false,
    color,
  };

  // Whole-block signature — one transform/opacity worklet per family.
  const blockStyle = useAnimatedStyle(() => {
    const ph = phase.value;
    const fract = (x: number) => x - Math.floor(x);
    const noise = (seed: number) => fract(Math.sin(seed * 113.45) * 43758.5453);
    const transform: TransformEntry[] = [];
    let opacity = 1;
    switch (id) {
      case 'fade': {
        opacity = oneShot(ph);
        break;
      }
      case 'rise': {
        const p = oneShot(ph);
        opacity = p;
        transform.push({ translateY: (1 - p) * 8 });
        break;
      }
      case 'slide': {
        const p = oneShot(ph);
        opacity = p;
        transform.push({ translateX: (1 - p) * 10 });
        break;
      }
      case 'pop': {
        const p = oneShot(ph);
        transform.push({ scale: 0.65 + 0.35 * Math.min(1, p * 1.4) });
        opacity = Math.min(1, p * 2);
        break;
      }
      case 'glitchIn':
      case 'glitchOut': {
        const p = oneShot(ph);
        const posterized = Math.ceil(p * 25) / 25;
        const nx = noise(posterized * 7.13);
        const ny = noise(posterized * 11.31 + 4.2);
        const curve = id === 'glitchIn'
          ? Math.pow(Math.max(0, 1 - posterized), 5)
          : Math.pow(Math.max(0, posterized), 5);
        transform.push({ translateX: (nx - 0.5) * 2 * 6 * curve });
        transform.push({ translateY: (ny - 0.5) * 3 * curve });
        break;
      }
      case 'displaceIn': {
        const p = oneShot(ph);
        transform.push({ scale: DISPLACE_START_SCALE + (1 - DISPLACE_START_SCALE) * p });
        transform.push({ translateX: (noise(Math.ceil(p * 25) / 25 * 7.13) - 0.5) * 4 * (1 - p) });
        break;
      }
      case 'displaceOut': {
        const p = oneShot(ph);
        transform.push({ scale: 1 - 0.4 * p });
        transform.push({ translateX: (noise(Math.ceil(p * 25) / 25 * 7.13) - 0.5) * 4 * p });
        opacity = 1 - p;
        break;
      }
      case 'stretch': {
        const t = ph * Math.PI * 2;
        transform.push({ scaleX: 1 + STRETCH_AMPLITUDE * Math.sin(t) });
        transform.push({ scaleY: 1 + STRETCH_AMPLITUDE * Math.sin(t + 0.23 * Math.PI * 2) });
        break;
      }
      case 'bulge': {
        const c = Math.cos(ph * Math.PI * 2);
        const s = 1 + (c >= 0 ? c * BULGE_SWELL : c * BULGE_SHRINK);
        transform.push({ scaleX: s });
        transform.push({ scaleY: s });
        break;
      }
      case 'path': {
        transform.push({ translateX: (-1.5 + ph * 3) * 14 });
        break;
      }
      case 'crafty': {
        const step = Math.floor(ph * 12) % 12;
        const div = Math.sin(step * 0.43) + Math.cos(step * 0.63) + Math.sin(step) + 3;
        const tri = Math.abs(2 * (div - Math.floor(div)) - 1);
        const u = noise(step * 7.31 + 0.5);
        transform.push({ translateX: (tri - 0.5) * 3 });
        transform.push({ rotate: `${(u - 0.5) * 4}deg` });
        transform.push({ scaleY: 1 + (tri - 0.5) * 0.2 });
        break;
      }
      case 'spooky': {
        const step = Math.floor(ph * 20) % 20;
        transform.push({ translateX: (noise(step * 3.71 + 11.3) - 0.5) * 1.5 });
        transform.push({ translateY: (noise(step * 5.13 + 29.7) - 0.5) * 1.5 });
        opacity = noise(step * 7.77 + 3.1) > 0.82 ? 0.7 : 1;
        break;
      }
      case 'blurIn': {
        opacity = oneShot(ph);
        break;
      }
      case 'blurOut': {
        opacity = 1 - oneShot(ph);
        break;
      }
      default:
        break;
    }
    return { opacity, transform };
  });

  // Blur twin for blur in/out — a defocused silhouette crossfading with
  // the sharp fill, the canvas' blurSharp pair.
  const blurTwinStyle = useAnimatedStyle(() => {
    if (id === 'blurIn') return { opacity: 1 - oneShot(phase.value) };
    if (id === 'blurOut') return { opacity: oneShot(phase.value) };
    return { opacity: 0 };
  });

  if (id === 'none') {
    return (
      <View style={swatchStyles.box}>
        <Text style={base}>{SWATCH_TEXT}</Text>
      </View>
    );
  }

  const perChar = id === 'wave' || id === 'softMaskIn' || id === 'softMaskOut'
    || id === 'type' || id === 'karaoke';
  const isBlur = id === 'blurIn' || id === 'blurOut';

  return (
    <View style={swatchStyles.box}>
      {isBlur ? (
        <Reanimated.Text
          allowFontScaling={false}
          style={[base, swatchStyles.overlay, {
            color: 'transparent',
            textShadowColor: color,
            textShadowOffset: { width: 0, height: 0 },
            textShadowRadius: SWATCH_FONT_SIZE * 0.3,
          }, blurTwinStyle]}
          accessible={false}
        >
          {SWATCH_TEXT}
        </Reanimated.Text>
      ) : null}
      {perChar ? (
        <View style={swatchStyles.charRow}>
          {['A', 'a'].map((ch, i) => (
            <View key={ch}>
              <SwatchChar style={base} id={id} phase={phase} index={i}>{ch}</SwatchChar>
              {id === 'karaoke' ? (
                <KaraokeChar
                  style={[base, { color: accentColor }]}
                  phase={phase}
                  revealAt={0.1 + i * 0.5}
                >
                  {ch}
                </KaraokeChar>
              ) : null}
            </View>
          ))}
        </View>
      ) : (
        <Reanimated.Text allowFontScaling={false} style={[base, blockStyle]}>
          {SWATCH_TEXT}
        </Reanimated.Text>
      )}
    </View>
  );
}

const swatchStyles = StyleSheet.create({
  box: {
    minWidth: SWATCH_FONT_SIZE * 1.8,
    minHeight: SWATCH_FONT_SIZE * 1.3,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  overlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    textAlign: 'center',
  },
  charRow: {
    flexDirection: 'row',
  },
});
