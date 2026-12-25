import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, ActivityIndicator } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Control, Radius, Space } from '../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { AnimatedPressable } from '../AnimatedPressable';
import { CachedImage } from '../CachedImage';
import { AppIcon } from '../common/AppIcon';
import { BottomSheet } from '../BottomSheet';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { openProfile } from '../../navigation/openProfile';
import { formatRelativeTime } from '../../utils/dateFormat';
import { fetchListingLikers, type ListingLiker } from '../../services/listingsApi';

interface Props {
  visible: boolean;
  listingId: string | null;
  onClose: () => void;
}

/**
 * ListingLikersSheet — the Depop ProductLikersActivity identity layer
 * (OBSERVED via REA on Depop Android 2.415): the buyers who hearted the
 * item, browsable, each row opening their profile. The PDP's demand line
 * already states the count; this is the people behind it.
 *
 * Honest by construction: the read is fetched on open, a failed read says so
 * (never an empty list pretending to be truth), and the boundedness note
 * states "most recent N of M" when the page is shorter than the total.
 */
export function ListingLikersSheet({ visible, listingId, onClose }: Props) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('listing');
  const navigation = useNavigation<any>();
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [total, setTotal] = useState(0);
  const [likers, setLikers] = useState<ListingLiker[]>([]);

  const styles = useMemo(() => createStyles(colors), [colors]);

  useEffect(() => {
    if (!visible || !listingId) return;
    let cancelled = false;
    setLoading(true);
    setFailed(false);
    void fetchListingLikers(listingId).then((data) => {
      if (cancelled) return;
      setLoading(false);
      if (!data) {
        setFailed(true);
        setLikers([]);
        setTotal(0);
        return;
      }
      setTotal(data.total);
      setLikers(data.likers);
    });
    return () => {
      cancelled = true;
    };
  }, [visible, listingId]);

  const handleOpenProfile = useCallback(
    (liker: ListingLiker) => {
      onClose();
      openProfile(navigation, liker.id, undefined);
    },
    [navigation, onClose],
  );

  return (
    <BottomSheet visible={visible} onDismiss={onClose} snapPoint={0.6} scrollable={false}>
      <View style={styles.content}>
        <View style={styles.header}>
          <View style={styles.headerLeft}>
            <View style={styles.headerIconWrap}>
              <AppIcon concept="heart" size="md" color="brand" accessible={false} />
            </View>
            <View>
              <Text style={styles.title} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
                {t('likers.title')}
              </Text>
              {!loading && !failed && total > 0 ? (
                <Text style={styles.subtitle} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
                  {t('likers.subtitle', { count: total })}
                </Text>
              ) : null}
            </View>
          </View>
          <AnimatedPressable
            onPress={onClose}
            style={styles.closeTarget}
            scaleValue={0.98}
            hapticFeedback="light"
            accessibilityRole="button"
            accessibilityLabel={t('likers.closeA11y')}
          >
            <Text style={styles.closeText}>{t('likers.close')}</Text>
          </AnimatedPressable>
        </View>

        {loading ? (
          <View style={styles.stateBlock}>
            <ActivityIndicator size="small" color={colors.textMuted} />
          </View>
        ) : failed ? (
          <View style={styles.stateBlock}>
            <Text style={styles.stateText} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
              {t('likers.loadFailed')}
            </Text>
          </View>
        ) : likers.length === 0 ? (
          <View style={styles.stateBlock}>
            <Text style={styles.stateText} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
              {t('likers.empty')}
            </Text>
          </View>
        ) : (
          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}
          >
            {likers.map((liker) => (
              <AnimatedPressable
                key={liker.id}
                onPress={() => handleOpenProfile(liker)}
                style={styles.row}
                scaleValue={0.985}
                hapticFeedback="light"
                accessibilityRole="button"
                accessibilityLabel={t('likers.openProfileA11y', { username: liker.username })}
              >
                {liker.avatarUrl ? (
                  <CachedImage uri={liker.avatarUrl} style={styles.avatar} contentFit="cover" />
                ) : (
                  <View style={[styles.avatar, styles.avatarFallback]} />
                )}
                <View style={styles.rowText}>
                  <Text style={styles.rowName} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
                    {liker.displayName || liker.username}
                  </Text>
                  <Text style={styles.rowMeta} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
                    @{liker.username}
                    {liker.likedAt ? ` · ${t('likers.likedAgo', { when: formatRelativeTime(liker.likedAt) })}` : ''}
                  </Text>
                </View>
              </AnimatedPressable>
            ))}
            {likers.length < total ? (
              <Text style={styles.boundedNote} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
                {t('likers.boundedNote', { shown: likers.length, total })}
              </Text>
            ) : null}
          </ScrollView>
        )}
      </View>
    </BottomSheet>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    content: {
      paddingHorizontal: Space.md,
      paddingBottom: Space.lg,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: Space.smMd,
    },
    headerLeft: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.smMd,
      flex: 1,
    },
    headerIconWrap: {
      width: 40,
      height: 40,
      borderRadius: Radius.full,
      backgroundColor: colors.brandSubtle,
      alignItems: 'center',
      justifyContent: 'center',
    },
    title: {
      ...TypographyV2.itemTitle,
      color: colors.textPrimary,
    },
    subtitle: {
      ...TypographyV2.meta,
      color: colors.textMuted,
      marginTop: Space.xxs,
    },
    closeTarget: {
      minHeight: Control.row,
      justifyContent: 'center',
      paddingLeft: Space.sm,
    },
    closeText: {
      ...TypographyV2.label,
      color: colors.textSecondary,
    },
    stateBlock: {
      paddingVertical: Space.xl,
      alignItems: 'center',
    },
    stateText: {
      ...TypographyV2.body,
      color: colors.textMuted,
      textAlign: 'center',
    },
    scroll: {
      maxHeight: 420,
    },
    scrollContent: {
      paddingBottom: Space.sm,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.smMd,
      minHeight: Control.row + Space.sm,
      paddingVertical: Space.xs,
    },
    avatar: {
      width: 40,
      height: 40,
      borderRadius: Radius.full,
      backgroundColor: colors.surfaceAlt,
    },
    avatarFallback: {
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
    },
    rowText: {
      flex: 1,
      minWidth: 0,
    },
    rowName: {
      ...TypographyV2.body,
      color: colors.textPrimary,
      fontWeight: '600',
    },
    rowMeta: {
      ...TypographyV2.meta,
      color: colors.textMuted,
      marginTop: Space.xxs,
    },
    boundedNote: {
      ...TypographyV2.meta,
      color: colors.textMuted,
      marginTop: Space.sm,
      textAlign: 'center',
    },
  });