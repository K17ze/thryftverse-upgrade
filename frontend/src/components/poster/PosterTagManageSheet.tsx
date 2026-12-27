/**
 * PosterTagManageSheet — the owner's product-tag management surface for a
 * poster frame (Pinterest `product_tags_title` / `idea_pin_product_tagging`
 * grammar, OBSERVED via REA in the Pinterest resource dump).
 *
 * The read side already existed: the viewer renders poster_tags hotspots and
 * records taps (product_tag_clicks grammar). What was missing was the
 * management half — poster_tags rows could only be created by an API client.
 * This sheet closes that gap for the frame's owner:
 *
 *   1. The tags the current frame carries (label + tap demand + remove).
 *   2. 'Add from your listings' — the seller's own active listings, searched
 *      by title; picking one hands the frame to the viewer's tap-to-place
 *      overlay (Pinterest's tag placement preview) via onStartPlacement.
 *
 * Mutations stay with the screen (the viewer owns the refetch + toast, the
 * same grammar as story delete/archive). The sheet drives, it does not own.
 */
import React from 'react';
import { View, Text, TextInput, Pressable, StyleSheet } from 'react-native';
import { ActionSheet } from '../sheets/ActionSheet';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { Space, Radius, Control, HitSlop } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { useFormattedPrice } from '../../hooks/useFormattedPrice';
import { fetchUserListingsFromApi, type ListingApiItem } from '../../services/listingsApi';
import type { PosterTag } from '../../services/postersApi';

export interface PosterTagManageSheetProps {
  visible: boolean;
  /** The frame whose tags are managed — poster_tags rows are keyed by frame id. */
  frameId: string | undefined;
  /** The frame's current tags (the viewer's own fetch — one source of truth). */
  tags: PosterTag[];
  /** The signed-in user whose listings the add flow searches (owner only). */
  ownerId: string | undefined;
  onClose: () => void;
  /** A listing was picked — the viewer closes the sheet and enters
   *  tap-to-place mode on the current frame. */
  onStartPlacement: (listing: { id: string; title: string; priceGbp: number }) => void;
  onDeleteTag: (tag: PosterTag) => void;
}

const SEARCH_DEBOUNCE_MS = 300;
const SEARCH_LIMIT = 20;

export function PosterTagManageSheet({
  visible,
  frameId,
  tags,
  ownerId,
  onClose,
  onStartPlacement,
  onDeleteTag,
}: PosterTagManageSheetProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('poster');
  const { formatFromFiat } = useFormattedPrice();
  const styles = React.useMemo(() => createStyles(colors), [colors]);

  const [query, setQuery] = React.useState('');
  const [results, setResults] = React.useState<ListingApiItem[]>([]);
  const [searchState, setSearchState] = React.useState<'idle' | 'loading' | 'empty' | 'error'>('idle');

  // Reset the search whenever the sheet re-opens on a different frame — a
  // stale result set from another frame would tag the wrong hotspot.
  React.useEffect(() => {
    if (!visible) {
      setQuery('');
      setResults([]);
      setSearchState('idle');
    }
  }, [visible, frameId]);

  // Debounced title search over the owner's OWN active listings. Abort-safe:
  // a superseded query's response never lands after a newer one.
  React.useEffect(() => {
    if (!visible || !ownerId) return;
    const trimmed = query.trim();
    if (trimmed.length < 1) {
      setResults([]);
      setSearchState('idle');
      return;
    }
    const controller = new AbortController();
    setSearchState('loading');
    const timer = setTimeout(() => {
      fetchUserListingsFromApi(ownerId, { status: 'active', q: trimmed, limit: SEARCH_LIMIT, signal: controller.signal })
        .then((res) => {
          const items = res.items ?? [];
          setResults(items);
          setSearchState(items.length > 0 ? 'idle' : 'empty');
        })
        .catch(() => {
          if (!controller.signal.aborted) setSearchState('error');
        });
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [visible, ownerId, query]);

  return (
    <ActionSheet visible={visible} onDismiss={onClose} snapPoint={0.6}>
      <View
        accessibilityRole="menu"
        accessibilityLabel={t('tags.title')}
        onAccessibilityEscape={onClose}
      >
        <View style={styles.headerRow}>
          <Text style={styles.headerText}>{t('tags.title')}</Text>
          <Pressable
            onPress={onClose}
            hitSlop={HitSlop.around(IconSize.compact)}
            accessibilityRole="button"
            accessibilityLabel={t('tags.close')}
          >
            <AppIcon name="close" size={IconSize.md} color="textMuted" accessible={false} />
          </Pressable>
        </View>

        {tags.length === 0 ? (
          <Text style={styles.emptyText}>{t('tags.frameEmpty')}</Text>
        ) : (
          tags.map((tag) => (
            <View key={tag.id} style={styles.tagRow}>
              <View style={styles.tagRowMain}>
                <Text style={styles.tagLabel} numberOfLines={1}>{tag.label}</Text>
                <Text style={styles.tagMeta}>{t('tags.tapCount', { count: tag.clickCount })}</Text>
              </View>
              <Pressable
                onPress={() => onDeleteTag(tag)}
                hitSlop={HitSlop.around(IconSize.compact)}
                accessibilityRole="button"
                accessibilityLabel={t('tags.removeLabel')}
              >
                <AppIcon name="trash" size={IconSize.md} color="dangerText" accessible={false} />
              </Pressable>
            </View>
          ))
        )}

        <View style={styles.divider} />

        <Text style={styles.sectionLabel}>{t('tags.addSection')}</Text>
        <TextInput
          style={styles.searchInput}
          value={query}
          onChangeText={setQuery}
          placeholder={t('tags.searchPlaceholder')}
          placeholderTextColor={colors.textMuted}
          accessibilityLabel={t('tags.searchPlaceholder')}
          returnKeyType="search"
        />

        {searchState === 'loading' && (
          <Text style={styles.statusText}>{t('tags.searching')}</Text>
        )}
        {searchState === 'empty' && (
          <Text style={styles.statusText}>{t('tags.noResults')}</Text>
        )}
        {searchState === 'error' && (
          <Text style={styles.statusText}>{t('tags.searchError')}</Text>
        )}
        {searchState === 'idle' && results.map((listing) => (
          <Pressable
            key={listing.id}
            style={styles.resultRow}
            onPress={() => onStartPlacement({ id: listing.id, title: listing.title, priceGbp: listing.priceGbp })}
            accessibilityRole="menuitem"
            accessibilityLabel={`${listing.title} — ${formatFromFiat(listing.priceGbp, 'GBP')}`}
          >
            <Text style={styles.resultTitle} numberOfLines={1}>{listing.title}</Text>
            <Text style={styles.resultPrice}>{formatFromFiat(listing.priceGbp, 'GBP')}</Text>
          </Pressable>
        ))}
      </View>
    </ActionSheet>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    headerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: Space.lg,
      paddingBottom: Space.sm,
    },
    headerText: {
      fontSize: TypographyV2.sectionTitle.size,
      fontFamily: TypographyV2.sectionTitle.fontFamily,
      color: colors.textPrimary,
    },
    emptyText: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      color: colors.textMuted,
      paddingHorizontal: Space.lg,
      paddingBottom: Space.sm,
    },
    tagRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.md,
      minHeight: Control.row,
      paddingHorizontal: Space.lg,
      paddingVertical: Space.xs,
    },
    tagRowMain: { flex: 1, gap: Space.xxs },
    tagLabel: {
      fontSize: TypographyV2.bodyStrong.size,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      color: colors.textPrimary,
    },
    tagMeta: {
      fontSize: TypographyV2.caption.size,
      fontFamily: TypographyV2.caption.fontFamily,
      color: colors.textMuted,
    },
    divider: {
      height: StyleSheet.hairlineWidth,
      backgroundColor: colors.border,
      marginVertical: Space.sm,
    },
    sectionLabel: {
      fontSize: TypographyV2.caption.size,
      fontFamily: TypographyV2.caption.fontFamily,
      color: colors.textMuted,
      paddingHorizontal: Space.lg,
      paddingBottom: Space.xs,
    },
    searchInput: {
      marginHorizontal: Space.lg,
      marginBottom: Space.xs,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: Radius.md,
      paddingHorizontal: Space.md,
      paddingVertical: Space.sm,
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      color: colors.textPrimary,
    },
    statusText: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      color: colors.textMuted,
      paddingHorizontal: Space.lg,
      paddingVertical: Space.sm,
    },
    resultRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.md,
      minHeight: Control.row,
      paddingHorizontal: Space.lg,
      paddingVertical: Space.sm,
    },
    resultTitle: {
      flex: 1,
      fontSize: TypographyV2.bodyStrong.size,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      color: colors.textPrimary,
    },
    resultPrice: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      color: colors.textPrimary,
    },
  });
}