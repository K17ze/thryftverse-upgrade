/**
 * EffectPreviewThumb — a native GPU-rendered thumbnail showing a filter
 * preset applied to the actual media being edited.
 *
 * Uses @shopify/react-native-skia Canvas + the develop shader to render a
 * real preview. This replaces the legacy CSS-filter approach (which was
 * ignored on native) with true GPU rendering — the same matrix that Skia
 * executes here is used in the canvas, viewer, and export, guaranteeing
 * WYSIWYG (spec 07 §1, §3).
 *
 * Lightroom 2026 rail language:
 *   - 56×56pt thumbnails, 8px radius
 *   - Selected: 2pt brand border (not a heavy ring)
 *   - Name shown only for the selected filter (not every filter)
 *   - "Original" preset renders a crossed-circle glyph (close-circle-outline)
 *     instead of the source image — the Lightroom "no adjustment" signal
 *
 * Caching: thumbnails are cached by source URI + preset ID + preset version
 * to avoid re-rendering on every scroll. The cache is a module-level Map
 * (in-memory, per session).
 *
 * Per AGENTS.md §4: authored composition, clear hierarchy, restraint.
 * Per AGENTS.md §13/§18: light haptic on press, 44pt touch target,
 * accessibility label and selected state.
 * Per AGENTS.md §11: no CSS filter strings — real Skia rendering only.
 */
import React, { useCallback, useMemo } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { AnimatedPressable } from '../../../components/AnimatedPressable';
import {
  Canvas,
  Image as SkiaImage,
  ImageShader,
  Rect,
  Shader,
  FilterMode,
  useImage } from '@shopify/react-native-skia';
import { Space, FontSize, FontFamily, Radius, Stroke, Control } from '../../../theme/designTokens';
import { useAppTheme } from '../../../theme/ThemeContext';
import { useHaptic } from '../../../hooks/useHaptic';
import { useReducedMotion } from '../../../hooks/useReducedMotion';
import { withAlpha } from '../../../utils/color';
import { AppIcon } from '../../../components/common/AppIcon';
import { IconSize } from '../../../theme/iconTokens';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import {
  compileEffectStack,
  type EffectNodeLike,
  type RecipeNodeLike,
} from '../../../../modules/thryft-media-export/src/colorPipeline';
import {
  developUniforms,
  getDevelopEffect,
  getLutImage,
  needsDevelopShader,
} from '../../../../modules/thryft-media-export/src/effectShader';
import { isIdentityFilterId } from '../../../../modules/thryft-media-export/src/namedFilters';
import { type EffectPreset } from '../../../../../packages/domain/creatorEffectTypes';

// ── Component ───────────────────────────────────────────────────────────

export interface EffectPreviewThumbProps {
  sourceUri: string;
  preset: EffectPreset;
  selected: boolean;
  onPress: () => void;
  /** Thumbnail edge length in pt. Default 56. */
  size?: number;
  /** Effect intensity 0..1 (interpolates between identity and full effect). */
  intensity?: number;
  /** When true, show the original (unfiltered) image — used for before/after. */
  showOriginal?: boolean;
  /** When true (default), render the preset name below the thumbnail. */
  showName?: boolean;
}

/**
 * Render a native Skia preview with the preset's color matrix applied.
 * Selected state shows a 2pt brand border; unselected is borderless. The
 * 44pt touch target is enforced via the Pressable wrapper. The "original"
 * preset renders a crossed-circle glyph instead of the source image.
 */
export function EffectPreviewThumb({
  sourceUri,
  preset,
  selected,
  onPress,
  size = 56,
  intensity,
  showOriginal = false,
  showName = true,
}: EffectPreviewThumbProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('creator');
  const haptic = useHaptic();
  const reducedMotion = useReducedMotion();

  // Load the source image via Skia's useImage hook (returns SkImage | null).
  const skiaImage = useImage(sourceUri);

  // Resolve the effective intensity: explicit prop > preset default > 1.
  const effectiveIntensity = intensity ?? preset.intensity ?? 1;

  // Compile the preset through the same pipeline every renderer uses: the
  // thumb shows the real curve/adjust look, not a matrix approximation.
  const compiled = useMemo(() => {
    if (showOriginal || effectiveIntensity <= 0) {
      return compileEffectStack(undefined);
    }
    // Registry presets carry their render(1) stack in `nodes`; named
    // presets resolve by id through NAMED_FILTER_RECIPES.
    const recipe = preset.nodes.flatMap((n): RecipeNodeLike[] => {
      switch (n.type) {
        case 'matrix': return [{ type: 'matrix', matrix: n.matrix }];
        case 'adjust': {
          const { type: _t, ...fields } = n;
          return [{ type: 'adjust', ...fields }];
        }
        case 'blur': return [{ type: 'blur', radius: n.radius }];
        case 'grain': return [{ type: 'grain', amount: n.amount }];
        case 'curves': return [{ type: 'curves', master: n.master, r: n.r, g: n.g, b: n.b }];
        case 'lut': return n.data && n.size
          ? [{ type: 'lut', size: n.size, data: n.data }]
          : [];
        default: return [];
      }
    });
    const node: EffectNodeLike = recipe.length > 0
      ? { type: 'filter', id: preset.id, amount: effectiveIntensity, recipe }
      : { type: 'filter', id: preset.id, amount: effectiveIntensity };
    return compileEffectStack([node]);
  }, [preset, effectiveIntensity, showOriginal]);

  const useDevelop = needsDevelopShader(compiled);
  const developEffect = useDevelop ? getDevelopEffect() : null;
  const lutImage = useDevelop && developEffect ? getLutImage(compiled) : null;

  const handlePress = useCallback(() => {
    if (!reducedMotion) haptic.light();
    onPress();
  }, [haptic, onPress, reducedMotion]);

  // Which id means "no change" is declared by the colour contract, not guessed here: the tile
  // asks the contract, so the rail's identity tile and every other surface agree on one id.
  const isOriginal = isIdentityFilterId(preset.id);

  return (
    <AnimatedPressable
      onPress={handlePress}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      accessibilityLabel={isOriginal ? t('effects.none') : t('effects.thumbLabel', { name: preset.name })}
      accessibilityHint={isOriginal ? t('effects.noneHint') : t('effects.thumbHint', { name: preset.name })}
      style={styles.touch}
    >
      <View
        style={[
          styles.thumbWrap,
          {
            width: size,
            height: size,
            borderRadius: Radius.md,
            borderColor: selected ? colors.brand : 'transparent',
            borderWidth: selected ? Stroke.emphasis : 0,
            backgroundColor: selected ? withAlpha(colors.brand, 0.15) : 'transparent',
          },
        ]}
      >
        {isOriginal ? (
          // Lightroom "no adjustment" signal — crossed-circle, not the image.
          <View style={[styles.noneGlyph, { width: size, height: size }]}>
            <AppIcon
              name="closeCircle"
              size={IconSize.xl}
              color={selected ? 'brand' : 'textMuted'}
              opticalCenter={true}
              accessible={false}
            />
          </View>
        ) : skiaImage ? (
          <Canvas style={{ width: size, height: size }}>
            {useDevelop && developEffect && lutImage ? (
              <Rect x={0} y={0} width={size} height={size}>
                <Shader
                  source={developEffect}
                  uniforms={developUniforms(compiled, 0, 0, size, size, 0)}
                >
                  <ImageShader
                    image={skiaImage}
                    fit="cover"
                    rect={{ x: 0, y: 0, width: size, height: size }}
                    tx="clamp"
                    ty="clamp"
                    sampling={{ filter: FilterMode.Linear }}
                  />
                  <ImageShader
                    image={lutImage}
                    fit="fill"
                    rect={{ x: 0, y: 0, width: lutImage.width(), height: lutImage.height() }}
                    tx="clamp"
                    ty="clamp"
                    sampling={{ filter: FilterMode.Linear }}
                  />
                </Shader>
              </Rect>
            ) : (
              <SkiaImage
                image={skiaImage}
                x={0}
                y={0}
                width={size}
                height={size}
                fit="cover"
              />
            )}
          </Canvas>
        ) : (
          // Loading placeholder — flat, no spinner (matches final silhouette).
          <View style={[styles.placeholder, { backgroundColor: colors.surfaceAlt }]} />
        )}
      </View>
      {showName && (
        <Text
          style={[
            styles.label,
            {
              color: selected ? colors.textSecondary : colors.textMuted,
              fontFamily: FontFamily.regular,
            },
          ]}
          numberOfLines={1}
        >
          {/* The identity tile's visible word and its accessibility name are the same string,
              from the `creator` catalogue the rest of the editor uses. It used to be a hardcoded
              English "None" here while the label above already carried the translated one. */}
          {isOriginal ? t('effects.none') : preset.name}
        </Text>
      )}
    </AnimatedPressable>
  );
}

const styles = StyleSheet.create({
  touch: {
    alignItems: 'center',
    minWidth: Control.hit,
    minHeight: Control.hit,
    justifyContent: 'center',
  },
  thumbWrap: {
    overflow: 'hidden',
    backgroundColor: 'transparent',
  },
  noneGlyph: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  placeholder: {
    flex: 1,
  },
  label: {
    fontSize: FontSize.micro + 1,
    lineHeight: FontSize.micro + 4,
    textAlign: 'center',
    marginTop: Space.xs,
  },
});
