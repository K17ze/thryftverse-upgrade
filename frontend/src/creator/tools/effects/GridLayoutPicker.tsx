/**
 * GridLayoutPicker — the "Grid collage" rail for media layers.
 *
 * Picks the tiled grid layout (`payload.gridLayout`) — the IG
 * `video_grid_collage`/`video_static_grid`/`video_grid_zoom` family: the
 * media tiles into an N×N grid where every cell shows the whole layer
 * content, optionally revealed by a linear zoom-out intro (the collage
 * manifest's `fixedIntro`, 0.5–5 s).
 *
 * Swatches are REAL previews: each tile renders the layer's own
 * thumbnail as N×N cells — the exact layout the renderer tiles (repeat-
 * tile ImageShader on Skia, cell composite on stills, split→xstack on
 * video export).
 */
import React, { useCallback } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import {
  FontFamily,
  FontSize,
  Radius,
  Space,
  Stroke,
  Control,
} from '../../../theme/designTokens';
import { useAppTheme } from '../../../theme/ThemeContext';
import { useHaptic } from '../../../hooks/useHaptic';
import { useReducedMotion } from '../../../hooks/useReducedMotion';
import { withAlpha } from '../../../components/poster/shared/colorUtils';
import { AppIcon } from '../../../components/common/AppIcon';
import { IconSize } from '../../../theme/iconTokens';
import { CreatorSlider } from '../../controls/CreatorSlider';
import {
  GRID_LAYOUT_MAX_INTRO_MS,
  type GridLayout,
} from '../../../../modules/thryft-media-export/src/gridLayout';

// ── Catalog ─────────────────────────────────────────────────────────

/** The grid sizes the rail offers — 2×2, 3×3, 4×4 (the schema and every
 *  renderer accept up to 8; denser grids read as noise at feed scale). */
export const GRID_LAYOUT_SIZES = [2, 3, 4] as const;

const THUMB_SIZE = 56;

// ── Grid swatch ─────────────────────────────────────────────────────

function GridLayoutThumb({
  sourceUri,
  size,
  selected,
  onPress,
  name,
}: {
  sourceUri: string;
  size: number;
  selected: boolean;
  onPress: () => void;
  name: string;
}) {
  const { colors } = useAppTheme();
  const cell = THUMB_SIZE / size;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      accessibilityLabel={`${name} grid collage`}
      accessibilityHint={selected ? 'Applied to this media' : `Tiles this media into a ${name} grid`}
      style={({ pressed }) => [styles.touch, { opacity: pressed ? 0.85 : 1 }]}
    >
      <View
        style={[
          styles.thumbWrap,
          {
            width: THUMB_SIZE,
            height: THUMB_SIZE,
            borderRadius: Radius.md,
            borderColor: selected ? colors.brand : 'transparent',
            borderWidth: selected ? Stroke.emphasis : 0,
            backgroundColor: selected ? withAlpha(colors.brand, 0.15) : colors.surfaceAlt,
          },
        ]}
      >
        {Array.from({ length: size * size }).map((_, i) => (
          <View
            key={i}
            style={{
              position: 'absolute',
              left: (i % size) * cell,
              top: Math.floor(i / size) * cell,
              width: cell + 0.5,
              height: cell + 0.5,
              overflow: 'hidden',
            }}
          >
            {sourceUri ? (
              <ExpoImage
                source={{ uri: sourceUri }}
                style={{ width: '100%', height: '100%' }}
                contentFit="cover"
              />
            ) : (
              <View style={[styles.placeholder, { backgroundColor: colors.surfaceAlt }]} />
            )}
          </View>
        ))}
      </View>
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
        {name}
      </Text>
    </Pressable>
  );
}

// ── Picker rail ─────────────────────────────────────────────────────

export interface GridLayoutPickerProps {
  /** Media thumbnail for the swatches (empty string renders flat tiles). */
  sourceUri: string;
  /** Currently applied layout, or null for none. */
  value: GridLayout | null;
  /** Commits a selection; null clears the layout. */
  onSelect: (layout: GridLayout | null) => void;
  /** Committed intro change (one history entry). */
  onIntroCommit?: (introMs: number) => void;
}

export function GridLayoutPicker({
  sourceUri,
  value,
  onSelect,
  onIntroCommit,
}: GridLayoutPickerProps) {
  const { colors } = useAppTheme();
  const haptic = useHaptic();
  const reducedMotion = useReducedMotion();

  const handleSelect = useCallback(
    (layout: GridLayout | null) => {
      if (!reducedMotion) haptic.light();
      onSelect(layout);
    },
    [haptic, onSelect, reducedMotion],
  );

  return (
    <View style={styles.container}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.content}
        style={styles.scroll}
        accessibilityLabel="Grid collage layouts"
        accessibilityHint="Scrolls through tiled grid layouts for this media"
      >
        {/* "None" — same crossed-circle grammar as the motion rail. */}
        <Pressable
          onPress={() => handleSelect(null)}
          accessibilityRole="button"
          accessibilityState={{ selected: value === null }}
          accessibilityLabel="No grid collage"
          accessibilityHint="Removes the grid layout from this media"
          style={({ pressed }) => [styles.touch, { opacity: pressed ? 0.85 : 1 }]}
        >
          <View
            style={[
              styles.thumbWrap,
              {
                width: THUMB_SIZE,
                height: THUMB_SIZE,
                borderRadius: Radius.md,
                borderColor: value === null ? colors.brand : 'transparent',
                borderWidth: value === null ? Stroke.emphasis : 0,
                backgroundColor: value === null ? withAlpha(colors.brand, 0.15) : 'transparent',
              },
            ]}
          >
            <View style={styles.noneGlyph}>
              <AppIcon
                name="closeCircle"
                size={IconSize.xl}
                color={value === null ? 'brand' : 'textMuted'}
                opticalCenter={true}
                accessible={false}
              />
            </View>
          </View>
          <Text
            style={[
              styles.label,
              {
                color: value === null ? colors.textSecondary : colors.textMuted,
                fontFamily: FontFamily.regular,
              },
            ]}
            numberOfLines={1}
          >
            None
          </Text>
        </Pressable>
        {GRID_LAYOUT_SIZES.map((size) => (
          <GridLayoutThumb
            key={size}
            sourceUri={sourceUri}
            size={size}
            selected={value?.size === size}
            onPress={() =>
              handleSelect({ size, introMs: value?.introMs ?? 0 })
            }
            name={`${size}×${size}`}
          />
        ))}
      </ScrollView>

      {/* Intro reveal slider — the collage manifest's `fixedIntro`
          duration (0.5–5 s, linear). 0 = static grid. */}
      {value && onIntroCommit && (
        <View style={styles.sliderWrap}>
          <Text style={[styles.sliderLabel, { color: colors.textMuted, fontFamily: FontFamily.regular }]}>
            Intro {value.introMs > 0 ? `${(value.introMs / 1000).toFixed(1)}s` : 'off'}
          </Text>
          <CreatorSlider
            value={value.introMs}
            min={0}
            max={GRID_LAYOUT_MAX_INTRO_MS}
            step={250}
            onValueChange={() => {}}
            onCommit={(v) => onIntroCommit(Math.round(v))}
            accessibilityLabel="Grid intro duration"
            accessibilityHint="How long the zoom-out reveal into the grid lasts"
          />
        </View>
      )}
    </View>
  );
}

// ── Styles ──────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  container: {
    flexGrow: 0,
    backgroundColor: 'transparent',
  },
  scroll: {
    flexGrow: 0,
    backgroundColor: 'transparent',
  },
  content: {
    paddingHorizontal: Space.md,
    gap: Space.xs,
    alignItems: 'flex-start',
  },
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
    flex: 1,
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
  sliderWrap: {
    paddingHorizontal: Space.md,
    paddingTop: Space.sm,
  },
  sliderLabel: {
    fontSize: FontSize.micro + 1,
    marginBottom: Space.xs,
  },
});
