/**
 * TransitionPreviewRail — horizontal scrollable rail of transition previews.
 *
 * Each cell renders a LIVE mini-preview of the actual transition engine:
 * the tile runs the same `evaluateTransition` spec (from
 * `engine/transitionGraph.ts`) through the same `TransitionStage`
 * compositor the canvas uses during playback — so what the rail shows is
 * exactly what the transition does. Placeholder "frames" are two solid
 * tiles; when `fromThumbnailUri`/`toThumbnailUri` are provided the tile
 * previews the user's own frame pair. Reduced motion renders the spec at
 * its midpoint instead of animating.
 *
 * Selecting a preset fires a light haptic and calls `onSelect`. The
 * selected item gets a 2pt brand border (Stroke.emphasis — selection
 * grammar per designTokens). `cut` is the explicit no-transition option
 * and shows selected when nothing else is set.
 *
 * Design references:
 *   - AGENTS.md §11: selecting a preset performs a real action via onSelect.
 *   - designTokens Stroke.emphasis (2pt) for selection borders only.
 *   - useHaptic `selection` for the tap acknowledgement.
 */
import React from 'react';
import { View, StyleSheet, ScrollView, Image, Text } from 'react-native';
import type { TransitionPreset } from './TransitionTypes';
import { evaluateTransition, type TransitionFrameSpec } from '../../../../modules/thryft-media-export/src/transitionGraph';
import { TransitionStage } from './engine/TransitionStage';
import { useAppTheme } from '../../../theme/ThemeContext';
import { useHaptic } from '../../../hooks/useHaptic';
import { useMotionConfig } from '../../../hooks/useMotionConfig';
import { Control, Space, Radius, Stroke, FontFamily, FontSize, LetterSpacing } from '../../../theme/designTokens';
import { AnimatedPressable } from '../../../components/AnimatedPressable';
import { useAppTranslation } from '../../../i18n/useAppTranslation';

export interface TransitionPreviewRailProps {
  presets: TransitionPreset[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  fromThumbnailUri?: string;
  toThumbnailUri?: string;
}

const CELL_WIDTH = 72;
const PREVIEW_WIDTH = 52;
const PREVIEW_HEIGHT = 34;
/** Preview loop: hold the outgoing frame, run the transition, hold the
 *  incoming frame, restart. */
const LOOP_CYCLE_MS = 2400;
const LOOP_RAMP_MS = 900;
const LOOP_HOLD_LEAD_MS = 700;
const TICK_MS = 50;

/** Loop progress: dwell → ramp 0→1 → dwell → restart. */
function loopPhase(elapsedMs: number): number {
  const t = elapsedMs % LOOP_CYCLE_MS;
  return Math.min(1, Math.max(0, (t - LOOP_HOLD_LEAD_MS) / LOOP_RAMP_MS));
}

// ── Per-cell tile ────────────────────────────────────────────────────

function TileFrame({ uri, color }: { uri?: string; color: string }) {
  if (uri) {
    return <Image source={{ uri }} style={styles.tileImage} />;
  }
  return <View style={[styles.tileFill, { backgroundColor: color }]} />;
}

const TransitionPreviewTile = React.memo(function TransitionPreviewTile({
  preset,
  progress,
  fromUri,
  toUri,
  fromColor,
  toColor,
}: {
  preset: TransitionPreset;
  progress: number;
  fromUri?: string;
  toUri?: string;
  fromColor: string;
  toColor: string;
}) {
  const spec: TransitionFrameSpec | null = React.useMemo(
    () => (preset.family === 'cut' ? null : evaluateTransition(preset.id, progress)),
    [preset.family, preset.id, progress],
  );

  return (
    <View style={styles.previewFrame}>
      {spec ? (
        <TransitionStage
          spec={spec}
          width={PREVIEW_WIDTH}
          height={PREVIEW_HEIGHT}
          a={<TileFrame uri={fromUri} color={fromColor} />}
          b={<TileFrame uri={toUri} color={toColor} />}
        />
      ) : (
        // 'cut' — a hard boundary: outgoing and incoming frames split the
        // tile with no blend, the honest picture of "no transition".
        <View style={styles.cutRow}>
          <View style={styles.cutHalf}>
            <TileFrame uri={fromUri} color={fromColor} />
          </View>
          <View style={styles.cutHalf}>
            <TileFrame uri={toUri} color={toColor} />
          </View>
        </View>
      )}
    </View>
  );
});

export function TransitionPreviewRail({
  presets,
  selectedId,
  onSelect,
  fromThumbnailUri,
  toThumbnailUri,
}: TransitionPreviewRailProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('creator');
  const haptic = useHaptic();
  const { isReducedMotion } = useMotionConfig();

  // One JS-thread ticker drives every tile's loop — the spec math is cheap
  // and the rail is transient. Reduced motion pins the spec at its
  // midpoint: still an honest picture of the preset.
  const [elapsedMs, setElapsedMs] = React.useState(0);
  React.useEffect(() => {
    if (isReducedMotion) return;
    const id = setInterval(() => setElapsedMs((t) => t + TICK_MS), TICK_MS);
    return () => clearInterval(id);
  }, [isReducedMotion]);
  const progress = isReducedMotion ? 0.5 : loopPhase(elapsedMs);

  const effectiveSelectedId = selectedId ?? 'cut';

  const handleSelect = (id: string) => {
    haptic.selection();
    onSelect(id);
  };

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.content}
      accessibilityRole="list"
      accessibilityLabel={t('poster.transitions.railA11y')}
      accessibilityHint={t('poster.transitions.railHint')}
    >
      {presets.map((preset) => {
        const selected = preset.id === effectiveSelectedId;
        const presetName = t(preset.nameKey);
        return (
          <AnimatedPressable
            key={preset.id}
            onPress={() => handleSelect(preset.id)}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            accessibilityLabel={selected
              ? t('poster.transitions.itemA11ySelected', { name: presetName })
              : t('poster.transitions.itemA11y', { name: presetName })}
            accessibilityHint={t('poster.transitions.itemHint', { name: presetName })}
            style={[
              styles.cell,
              {
                width: CELL_WIDTH,
                borderColor: selected ? colors.brand : 'transparent',
                backgroundColor: selected ? colors.brandSubtle : colors.surface,
              },
            ]}
            hitSlop={Control.glyphHitSlop}>
            <TransitionPreviewTile
              preset={preset}
              progress={progress}
              fromUri={fromThumbnailUri}
              toUri={toThumbnailUri}
              fromColor={colors.surfaceAlt}
              toColor={colors.brand}
            />
            <Text
              style={[
                styles.name,
                {
                  color: selected ? colors.brand : colors.textSecondary,
                },
              ]}
              numberOfLines={1}
            >
              {presetName}
            </Text>
          </AnimatedPressable>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingHorizontal: Space.sm,
    gap: Space.sm,
    alignItems: 'center',
    paddingVertical: Space.xs,
  },
  cell: {
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: Radius.md,
    borderWidth: Stroke.emphasis,
    paddingVertical: Space.xs,
    paddingHorizontal: Space.xxs,
    minHeight: 64,
  },
  previewFrame: {
    width: PREVIEW_WIDTH,
    height: PREVIEW_HEIGHT,
    marginBottom: Space.xs,
    borderRadius: Radius.sm,
    overflow: 'hidden',
  },
  tileFill: {
    flex: 1,
  },
  tileImage: {
    width: '100%',
    height: '100%',
    resizeMode: 'cover',
  },
  cutRow: {
    flex: 1,
    flexDirection: 'row',
  },
  cutHalf: {
    flex: 1,
    overflow: 'hidden',
  },
  name: {
    marginTop: Space.xxs,
    fontFamily: FontFamily.medium,
    fontSize: FontSize.caption,
    letterSpacing: LetterSpacing.normal,
  },
});
