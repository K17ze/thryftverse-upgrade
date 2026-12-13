import React, { useState, useCallback } from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import Reanimated from 'react-native-reanimated';
import { AnimatedPressable } from '../AnimatedPressable';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, Control } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { useHaptic } from '../../hooks/useHaptic';
import { useFillMomentSequence } from '../../hooks/useFillMomentSequence';
import { useToast } from '../../context/ToastContext';
import {
  likeLookOnApi,
  unlikeLookOnApi,
  saveLookOnApi,
  unsaveLookOnApi } from '../../services/looksApi';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { useAppTranslation } from '../../i18n/useAppTranslation';

export interface LookSocialActionsProps {
  lookId: string;
  initialLikeCount: number;
  commentCount: number;
  initialSaveCount: number;
  initialLikedByViewer: boolean;
  initialSavedByViewer: boolean;
  isAuthenticated: boolean;
  onCommentPress: () => void;
  onSharePress: () => void;
  onSignInRequired?: () => void;
  /** Fired after a successful like/unlike with the new state. */
  onLikeChange?: (liked: boolean) => void;
  /** Fired after a successful save/unsave with the new state. */
  onSaveChange?: (saved: boolean) => void;
}

export function LookSocialActions({
  lookId,
  initialLikeCount,
  commentCount,
  initialSaveCount,
  initialLikedByViewer,
  initialSavedByViewer,
  isAuthenticated,
  onCommentPress,
  onSharePress,
  onSignInRequired,
  onLikeChange,
  onSaveChange }: LookSocialActionsProps) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const haptic = useHaptic();
  const { show } = useToast();
  const { t } = useAppTranslation('looks');

  const [likeCount, setLikeCount] = useState(initialLikeCount);
  const [liked, setLiked] = useState(initialLikedByViewer);
  const [saveCount, setSaveCount] = useState(initialSaveCount);
  const [saved, setSaved] = useState(initialSavedByViewer);
  const [isLikeBusy, setIsLikeBusy] = useState(false);
  const [isSaveBusy, setIsSaveBusy] = useState(false);

  // Asymmetric feedback grammar (G6 — TikTok U4 add/cancel, §27.9): the
  // affirmation earns the authored fill moment; the cancel is the quiet
  // reversal — a light tap and a quick deflate, no pop. The fill moment is
  // the shared hook grammar (`AnimatedHeart`, the feed like badge, the
  // discovery tile), so a like or a save reads as one system across
  // surfaces. Fired at the optimistic flip — feedback lands within one
  // frame of the tap, not at the API response.
  const { animatedStyle: likeFillStyle, playFillMoment: playLikeFillMoment } = useFillMomentSequence();
  const { animatedStyle: saveFillStyle, playFillMoment: playSaveFillMoment } = useFillMomentSequence();

  const handleLike = useCallback(async () => {
    if (isLikeBusy) return;
    if (!isAuthenticated) {
      haptic.light();
      onSignInRequired?.();
      return;
    }
    const prevLiked = liked;
    const prevCount = likeCount;
    // §27.9: a like affirmation is S1 — the icon flip and fill moment carry
    // the meaning, no haptic. The cancel keeps its light tap. This aligns
    // the detail bar with the feed's look-like badge, which fires none on
    // the affirmation either. (The former `medium` fired identically in
    // both directions — commit-weight punctuation on an S1 action.)
    if (prevLiked) haptic.light();
    playLikeFillMoment(!prevLiked);
    setLiked(!prevLiked);
    setLikeCount(prevLiked ? Math.max(0, prevCount - 1) : prevCount + 1);
    setIsLikeBusy(true);
    try {
      if (prevLiked) {
        const res = await unlikeLookOnApi(lookId);
        setLikeCount(res.likeCount);
        setLiked(false);
      } else {
        const res = await likeLookOnApi(lookId);
        setLikeCount(res.likeCount);
        setLiked(true);
      }
      onLikeChange?.(!prevLiked);
    } catch {
      setLiked(prevLiked);
      setLikeCount(prevCount);
      show(t('social.likeFailed'), 'error');
    } finally {
      setIsLikeBusy(false);
    }
  }, [isLikeBusy, liked, likeCount, lookId, haptic, show, t, isAuthenticated, onSignInRequired, onLikeChange, playLikeFillMoment]);

  const handleSave = useCallback(async () => {
    if (isSaveBusy) return;
    if (!isAuthenticated) {
      haptic.light();
      onSignInRequired?.();
      return;
    }
    const prevSaved = saved;
    const prevCount = saveCount;
    // The affirm gets the save punctuation (press-time — the tile's save
    // control fires the same pattern at press); the cancel a light tap.
    if (prevSaved) haptic.light(); else haptic.patterns.save();
    playSaveFillMoment(!prevSaved);
    setSaved(!prevSaved);
    setSaveCount(prevSaved ? Math.max(0, prevCount - 1) : prevCount + 1);
    setIsSaveBusy(true);
    try {
      if (prevSaved) {
        const res = await unsaveLookOnApi(lookId);
        setSaveCount(res.saveCount);
        setSaved(false);
      } else {
        const res = await saveLookOnApi(lookId);
        setSaveCount(res.saveCount);
        setSaved(true);
      }
      onSaveChange?.(!prevSaved);
    } catch {
      setSaved(prevSaved);
      setSaveCount(prevCount);
      show(t('social.saveFailed'), 'error');
    } finally {
      setIsSaveBusy(false);
    }
  }, [isSaveBusy, saved, saveCount, lookId, haptic, show, t, isAuthenticated, onSignInRequired, onSaveChange, playSaveFillMoment]);

  const handleComment = useCallback(() => {
    haptic.light();
    if (!isAuthenticated) {
      onSignInRequired?.();
      return;
    }
    onCommentPress();
  }, [haptic, isAuthenticated, onCommentPress, onSignInRequired]);

  const handleShare = useCallback(() => {
    haptic.light();
    onSharePress();
  }, [haptic, onSharePress]);

  return (
    <View style={styles.container}>
      <AnimatedPressable
        style={styles.actionBtn}
        onPress={handleLike}
        activeOpacity={0.85}
        accessibilityRole="button"
        accessibilityLabel={likeCount > 0
          ? t(liked ? 'social.unlikeWithCount' : 'social.likeWithCount', { likes: likeCount })
          : (liked ? t('social.unlike') : t('social.like'))}
      >
        <Reanimated.View style={likeFillStyle}>
          <AppIcon
            name="heart"
            size={IconSize.md}
            color={liked ? 'dangerText' : 'textPrimary'}
            focused={liked}
            accessible={false}
          />
        </Reanimated.View>
        <Text style={styles.actionText}>{likeCount}</Text>
      </AnimatedPressable>

      <AnimatedPressable
        style={styles.actionBtn}
        onPress={handleComment}
        activeOpacity={0.85}
        accessibilityRole="button"
        accessibilityLabel={isAuthenticated ? t('social.viewComments') : t('detail.signInComment')}
      >
        <AppIcon name="comment" size={IconSize.md} color="textPrimary" accessible={false} />
        <Text style={styles.actionText}>{commentCount}</Text>
      </AnimatedPressable>

      <AnimatedPressable
        style={styles.actionBtn}
        onPress={handleSave}
        activeOpacity={0.85}
        accessibilityRole="button"
        accessibilityLabel={saveCount > 0
          ? t(saved ? 'social.removeSavedWithCount' : 'social.saveWithCount', { saves: saveCount })
          : (saved ? t('social.removeSaved') : t('social.save'))}
      >
        <Reanimated.View style={saveFillStyle}>
          <AppIcon
            name="bookmark"
            size={IconSize.md}
            color={saved ? 'brand' : 'textPrimary'}
            focused={saved}
            accessible={false}
          />
        </Reanimated.View>
        <Text style={styles.actionText}>{saveCount}</Text>
      </AnimatedPressable>

      <AnimatedPressable
        style={styles.actionBtn}
        onPress={handleShare}
        activeOpacity={0.85}
        accessibilityRole="button"
        accessibilityLabel={t('social.share')}
      >
        <AppIcon name="share" size={IconSize.md} color="textPrimary" accessible={false} />
        <Text style={styles.actionText}>{t('social.share')}</Text>
      </AnimatedPressable>
    </View>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  // Flat bar with hairline separator — per AGENTS.md: no card-on-card.
  // The social actions are a utility bar, not a contained surface.
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    marginHorizontal: Space.md,
    marginTop: Space.lg,
    paddingVertical: Space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border },
  actionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.sm,
    minHeight: Control.row,
    paddingVertical: Space.xs },
  actionText: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textPrimary } });
