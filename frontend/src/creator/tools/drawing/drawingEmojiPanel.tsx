/**
 * DrawingEmojiPanel — emoji-brush configuration panel for the drawing
 * workspace (Snapchat emoji-brush parity).
 *
 * Extracted from DrawingWorkspace.tsx (pure extraction, zero behavior change):
 * category tabs with a spring-animated underline, the emoji grid, and the
 * stamp size / spacing sliders.
 */
import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Reanimated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring } from 'react-native-reanimated';
import { AppIcon } from '../../../components/common/AppIcon';
import { useReducedMotion } from '../../../hooks/useReducedMotion';
import { useHaptic } from '../../../hooks/useHaptic';
import {
  Space,
  Radius,
  FontFamily,
  Control,
  Stroke as StrokeToken,
} from '../../../theme/designTokens';
import { TypographyV2 } from '../../../theme/typography.v2';
import { Motion, REDUCED_SPRING } from '../../../theme/motionTokens';
import { useAppTheme, type ThemeColors } from '../../../theme/ThemeContext';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import { AnimatedPressable } from '../../../components/AnimatedPressable';
import { CreatorSlider } from '../../controls';
import type { EmojiBrushConfig } from '../../core/projectStore/composition/drawingTypes';
import { EmojiArtworkIcon } from '../../shared/emojiArtworkIcon';
import { DRAWING_EMOJI_ARTWORK_ID } from '../../../../modules/thryft-media-export/src/drawingEmojiArtwork';
import { CREATOR_EMOJI_BRUSH_CATEGORIES } from '../../../../../packages/domain/creatorCatalogs';

// ── Emoji picker catalog (Snapchat emoji-brush parity) ────────────────────
const EMOJI_CATEGORIES = CREATOR_EMOJI_BRUSH_CATEGORIES;

// Category ids are stable domain data; display names resolve through i18n at
// render time so the shared catalog never freezes a locale.
const EMOJI_CATEGORY_LABEL_KEYS: Record<string, string> = {
  faces: 'drawing.emojiCat.faces',
  hearts: 'drawing.emojiCat.hearts',
  hands: 'drawing.emojiCat.hands',
  animals: 'drawing.emojiCat.animals',
  food: 'drawing.emojiCat.food',
  symbols: 'drawing.emojiCat.symbols' };

function emojiCategoryLabel(
  cat: (typeof CREATOR_EMOJI_BRUSH_CATEGORIES)[number],
  t: (key: string) => string,
): string {
  const key = EMOJI_CATEGORY_LABEL_KEYS[cat.id];
  return key ? t(key) : cat.name;
}

const EMOJI_MIN_SIZE = 16;
const EMOJI_MAX_SIZE = 80;
const EMOJI_MIN_SPACING = 8;
const EMOJI_MAX_SPACING = 80;

// ─────────────────────────────────────────────────────────────────────────────
// Component
// ─────────────────────────────────────────────────────────────────────────────
export interface DrawingEmojiPanelProps {
  emojiBrush: EmojiBrushConfig;
  setEmojiBrush: React.Dispatch<React.SetStateAction<EmojiBrushConfig>>;
}

export function DrawingEmojiPanel({ emojiBrush, setEmojiBrush }: DrawingEmojiPanelProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('creator');
  const styles = useMemo(() => createStyles(colors), [colors]);
  const reduceMotion = useReducedMotion();

  const [activeEmojiCategory, setActiveEmojiCategory] = useState<string>('faces');

  // ── Emoji category underline indicator (spring-animated, brand color) ──
  const haptic = useHaptic();
  const emojiTabLayouts = useRef<{ x: number; width: number }[]>([]);
  const emojiUnderlineXSV = useSharedValue(0);
  const emojiUnderlineWSV = useSharedValue(0);
  const emojiSpringCfg = reduceMotion ? REDUCED_SPRING : Motion.spring.indicator;

  const applyEmojiUnderline = useCallback(
    (idx: number) => {
      const lay = emojiTabLayouts.current[idx];
      if (!lay) return;
      if (reduceMotion) {
        emojiUnderlineXSV.value = lay.x;
        emojiUnderlineWSV.value = lay.width;
      } else {
        emojiUnderlineXSV.value = withSpring(lay.x, emojiSpringCfg);
        emojiUnderlineWSV.value = withSpring(lay.width, emojiSpringCfg);
      }
    },
    [reduceMotion, emojiSpringCfg, emojiUnderlineXSV, emojiUnderlineWSV],
  );

  const handleSelectEmojiCategory = useCallback(
    (idx: number, id: string) => {
      haptic.selection();
      setActiveEmojiCategory(id);
      applyEmojiUnderline(idx);
    },
    [haptic, applyEmojiUnderline],
  );

  const emojiUnderlineStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: emojiUnderlineXSV.value }],
    width: emojiUnderlineWSV.value }));

  return (
    <View style={styles.emojiPanel}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.emojiTabsContent}
        style={styles.emojiTabs}
      >
        {EMOJI_CATEGORIES.map((cat, idx) => {
          const active = cat.id === activeEmojiCategory;
          return (
            <AnimatedPressable
              key={cat.id}
              accessibilityLabel={t('drawing.emojiCatA11y', { name: emojiCategoryLabel(cat, t) })}
              accessibilityHint={t('drawing.emojiCatHint')}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              onPress={() => handleSelectEmojiCategory(idx, cat.id)}
              onLayout={(e) => {
                emojiTabLayouts.current[idx] = {
                  x: e.nativeEvent.layout.x,
                  width: e.nativeEvent.layout.width };
                if (active) applyEmojiUnderline(idx);
              }}
              style={styles.emojiTab}
            >
              <Text
                style={[styles.emojiTabLabel, active && styles.emojiTabLabelActive]}
                numberOfLines={1}
              >
                {emojiCategoryLabel(cat, t)}
              </Text>
            </AnimatedPressable>
          );
        })}
        <Reanimated.View
          style={[styles.emojiTabUnderline, { backgroundColor: colors.brand }, emojiUnderlineStyle]}
          pointerEvents="none"
        />
      </ScrollView>

      <View style={styles.emojiGrid}>
        {(EMOJI_CATEGORIES.find((c) => c.id === activeEmojiCategory) ?? EMOJI_CATEGORIES[0]!).emojis.map(
          (em) => {
            const selected = em === emojiBrush.emoji;
            return (
              <AnimatedPressable
                key={em}
                onPress={() => setEmojiBrush((prev) => ({ ...prev, emoji: em, artworkId: DRAWING_EMOJI_ARTWORK_ID }))}
                accessibilityLabel={t('drawing.emojiSelectA11y', { emoji: em })}
                accessibilityHint={t('drawing.emojiSelectHint')}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                style={[
                  styles.emojiCell,
                  { borderColor: selected ? colors.brand : 'transparent' },
                ]}
              >
                <EmojiArtworkIcon emoji={em} size={28} required />
              </AnimatedPressable>
            );
          },
        )}
      </View>

      <View style={styles.sizeRow}>
        <View style={styles.emojiSizePreview}><EmojiArtworkIcon emoji={emojiBrush.emoji} size={32} required /></View>
        <CreatorSlider
          value={emojiBrush.size}
          min={EMOJI_MIN_SIZE}
          max={EMOJI_MAX_SIZE}
          step={2}
          onValueChange={(v) => setEmojiBrush((prev) => ({ ...prev, size: v }))}
          onCommit={(v) => setEmojiBrush((prev) => ({ ...prev, size: v }))}
          accessibilityLabel={t('drawing.emojiSizeA11y')}
          accessibilityHint={t('drawing.emojiSizeHint')}
        />
      </View>

      <View style={styles.sizeRow}>
        <View
          accessible
          accessibilityLabel={t('drawing.spacingA11y')}
          accessibilityHint={t('drawing.spacingHint')}
        >
          <AppIcon
            name="resize-outline"
            size="sm"
            color="textSecondary"
            decorative
          />
        </View>
        <CreatorSlider
          value={emojiBrush.spacing}
          min={EMOJI_MIN_SPACING}
          max={EMOJI_MAX_SPACING}
          step={2}
          onValueChange={(v) => setEmojiBrush((prev) => ({ ...prev, spacing: v }))}
          onCommit={(v) => setEmojiBrush((prev) => ({ ...prev, spacing: v }))}
          accessibilityLabel={t('drawing.emojiSpacingA11y')}
          accessibilityHint={t('drawing.emojiSpacingHint')}
        />
      </View>
    </View>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Styles
// ─────────────────────────────────────────────────────────────────────────────
function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    emojiPanel: {
      gap: Space.sm },
    emojiTabs: {
      flexGrow: 0 },
    emojiTabsContent: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.md,
      paddingRight: Space.md,
      position: 'relative' },
    emojiTab: {
      height: Control.row,
      alignItems: 'center',
      justifyContent: 'center' },
    emojiTabUnderline: {
      position: 'absolute',
      bottom: 0,
      left: 0,
      height: StrokeToken.emphasis,
      borderRadius: StrokeToken.emphasis },
    emojiTabLabel: {
      fontFamily: FontFamily.regular,
      fontSize: TypographyV2.bodyStrong.size,
      lineHeight: TypographyV2.bodyStrong.lineHeight,
      color: colors.textSecondary },
    emojiTabLabelActive: {
      fontFamily: FontFamily.semibold,
      color: colors.textPrimary },
    emojiGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: Space.xs },
    emojiCell: {
      width: Control.hit,
      height: Control.hit,
      borderRadius: Radius.sm,
      borderWidth: StrokeToken.emphasis,
      alignItems: 'center',
      justifyContent: 'center' },
    emojiSizePreview: {
      width: Control.chrome,
      alignItems: 'center' },
    sizeRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm } });
}
