/**
 * DraftCard — a draft row for CreatorDraftListScreen with stagger
 * entrance and spring thumbnail. Extracted verbatim from
 * CreatorDraftListScreen.tsx.
 */
import React from 'react';
import { View, Text, Pressable } from 'react-native';
import { AppIcon } from '../../../components/common/AppIcon';
import Reanimated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring } from 'react-native-reanimated';
import { Control, HitSlop } from '../../../theme/designTokens';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import type { ThemeColors } from '../../../theme/ThemeContext';
import type { DraftMeta } from '../../core/projectStore/drafts';
import { formatRelativeTime } from '../../../utils/dateFormat';
import { CreatorCanvas } from '../CreatorCanvas';
import { SwipeableRow } from '../../../components/SwipeableRow';
import { Motion } from '../../../theme/motionTokens';
import type { CreatorDocument } from '../../core/projectStore/composition';
import type { createStyles } from './draftListStyles';

// ── DraftCard with stagger entrance and spring thumbnail ───────────
interface DraftCardProps {
  item: DraftMeta;
  doc: CreatorDocument | null | undefined;
  colors: ThemeColors;
  styles: ReturnType<typeof createStyles>;
  reduceMotion: boolean;
  onPress: () => void;
  onMore: () => void;
  onSwipeDelete: () => void;
}

export function DraftCard({
  item,
  doc,
  colors,
  styles,
  reduceMotion,
  onPress,
  onMore,
  onSwipeDelete }: DraftCardProps) {
  const { t } = useAppTranslation('creator');
  // Thumbnail press spring scale
  const thumbScale = useSharedValue(1);
  const thumbAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: thumbScale.value }] }));

  // Fit the complete authored composition, not a square reinterpretation.
  const aspectRatio = doc?.canvas.aspectRatio ?? (item.type === 'look' ? 0.8 : 9 / 16);
  const finalThumbW = Math.min(72, 88 * aspectRatio);
  const finalThumbH = finalThumbW / aspectRatio;

  return (
    <SwipeableRow
        accessibilityLabel={`Open draft ${item.title}`}
        accessibilityHint="Swipe left to delete"
        onPress={onPress}
        rightAction={{
          icon: 'trash-outline',
          label: 'Delete',
          onPress: onSwipeDelete,
          color: colors.dangerText }}
        swipeThreshold={88}
      >
        <View style={styles.draftRow}>
          <Pressable
            onPress={onPress}
            onPressIn={() => { if (!reduceMotion) thumbScale.value = withSpring(0.98, Motion.spring.tap); }}
            onPressOut={() => { if (!reduceMotion) thumbScale.value = withSpring(1, Motion.spring.tap); }}
            accessibilityLabel={`Open draft ${item.title}`}
            accessibilityHint="Opens the draft for editing"
            accessibilityRole="button"
            style={{ width: 72, height: 88, alignItems: 'center', justifyContent: 'center' }}
          >
            <Reanimated.View style={thumbAnimatedStyle} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              {doc?.pages[0] ? (
                <View style={[styles.draftThumb, { width: finalThumbW, height: finalThumbH }]}>
                  <CreatorCanvas
                    document={doc}
                    page={doc.pages[0]}
                    canvasWidth={finalThumbW}
                    canvasHeight={finalThumbH}
                    mode="view"
                    interactionEnabled={false}
                  />
                </View>
              ) : (
                <View
                  style={[styles.draftIcon, { width: finalThumbW, height: finalThumbH, backgroundColor: colors.surfaceAlt }]}
                  accessible={!!item.quarantinedAt}
                  accessibilityLabel={item.quarantinedAt ? t('drafts.quarantinedBadge') : undefined}
                  accessibilityHint={item.quarantinedAt ? t('drafts.quarantinedHint') : undefined}
                >
                  <AppIcon
                    // Quarantined drafts (unrecoverable stored payload)
                    // badge with a warning glyph instead of the type icon.
                    name={item.quarantinedAt ? 'warning-outline' : item.type === 'look' ? 'shirt-outline' : 'film-outline'}
                    size="md"
                    color={item.quarantinedAt ? 'dangerText' : 'textMuted'}
                    decorative
                  />
                </View>
              )}
            </Reanimated.View>
          </Pressable>
          <View style={styles.draftInfo}>
            <Text style={styles.draftTitle} numberOfLines={2}>{item.title}</Text>
            <View style={styles.draftMetaRow}>
              <Text style={styles.draftMeta} numberOfLines={1}>
                {item.type === 'look' ? 'Look' : 'Poster'} � {formatRelativeTime(item.updatedAt)}
              </Text>
            </View>
          </View>
          <Pressable
            onPress={onMore}
            style={({ pressed }) => [styles.actionBtn, pressed && styles.actionBtnPressed]}
            hitSlop={HitSlop.around(Control.hit)}
            accessibilityLabel={`More actions for ${item.title}`}
            accessibilityRole="button"
          >
            <AppIcon concept="more" size="standard" color="textSecondary" decorative />
          </Pressable>
        </View>
      </SwipeableRow>
  );
}
