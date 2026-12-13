import React, { useMemo, useState } from 'react';
import { View, Text, TextInput, Pressable, StyleSheet, ScrollView } from 'react-native';
import { BottomSheet } from '../../BottomSheet';
import { CachedImage } from '../../CachedImage';
import { AppIcon } from '../../common/AppIcon';
import { useAppTheme, type ThemeColors } from '../../../theme/ThemeContext';
import { Space, Radius, Typography } from '../../../theme/designTokens';
import { TypographyV2 } from '../../../theme/typography.v2';
import { IconSize } from '../../../theme/iconTokens';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import { useHaptic } from '../../../hooks/useHaptic';
import { getListingCoverUri } from '../../../utils/media';
import { isAuctionPickerEligibleStatus, type AuctionPickerPiece } from './auctionDraft';

interface Props {
  visible: boolean;
  /** The acting seller's own auctionable pieces — narrowed at the screen's
   *  owner-scoped read boundary, never a raw wire payload. */
  listings: AuctionPickerPiece[];
  selectedId: string;
  onSelect: (listingId: string) => void;
  onDismiss: () => void;
}

// Searchable listing picker — the horizontal carousel scaled badly past a
// handful of listings and gave no way to find one. Bottom sheet + filter +
// vertical rows mirrors the reference sell flows.
export function AuctionListingPickerSheet({ visible, listings, selectedId, onSelect, onDismiss }: Props) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('commerce');
  const haptic = useHaptic();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [query, setQuery] = useState('');

  // The sheet is the eligibility boundary too: whatever the caller passes, statuses that cannot
  // carry an auction never render as options. The rule is the shared listing vocabulary's
  // (packages/domain/listingStatus.js). The screen already filters upstream; this keeps the rule
  // true for every caller.
  const filtered = useMemo(() => {
    const eligible = listings.filter((l) => isAuctionPickerEligibleStatus(l.status));
    const q = query.trim().toLowerCase();
    if (!q) return eligible;
    return eligible.filter((l) =>
      (l.title ?? '').toLowerCase().includes(q) || (l.brand ?? '').toLowerCase().includes(q));
  }, [listings, query]);

  return (
    <BottomSheet
      visible={visible}
      onDismiss={onDismiss}
      snapPoint={0.7}
      scrollable={false}
      header={
        <View style={styles.headerWrap}>
          <Text style={styles.title}>{t('auction.create.picker.title')}</Text>
          <TextInput
            style={styles.searchInput}
            value={query}
            onChangeText={setQuery}
            placeholder={t('auction.create.picker.search')}
            placeholderTextColor={colors.textMuted}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
            accessibilityLabel={t('auction.create.picker.search')}
          />
        </View>
      }
    >
      {filtered.length === 0 ? (
        <View style={styles.emptyWrap}>
          <Text style={styles.emptyText}>
            {query.trim() ? t('auction.create.picker.noMatches') : t('auction.create.picker.empty')}
          </Text>
        </View>
      ) : (
        <ScrollView style={styles.list} keyboardShouldPersistTaps="handled">
          {filtered.map((item) => {
            const selected = item.id === selectedId;
            return (
              <Pressable
                key={item.id}
                style={[styles.row, selected && styles.rowSelected]}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                accessibilityLabel={t('auction.create.picker.rowA11y', { title: item.title })}
                onPress={() => {
                  haptic.selection();
                  onSelect(item.id);
                }}
              >
                <CachedImage
                  uri={getListingCoverUri(item.images, '')}
                  style={styles.rowImage}
                  contentFit="cover"
                />
                <View style={styles.rowMeta}>
                  <Text style={styles.rowTitle} numberOfLines={1}>{item.title}</Text>
                  {item.brand ? (
                    <Text style={styles.rowBrand} numberOfLines={1}>{item.brand}</Text>
                  ) : null}
                </View>
                {selected ? (
                  <AppIcon name="checkmark-circle" size={IconSize.sm} color="brand" decorative />
                ) : null}
              </Pressable>
            );
          })}
        </ScrollView>
      )}
    </BottomSheet>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    headerWrap: { gap: Space.sm },
    title: {
      fontSize: TypographyV2.sectionTitle.size,
      fontFamily: TypographyV2.sectionTitle.fontFamily,
      color: colors.textPrimary },
    searchInput: {
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      borderRadius: Radius.md,
      paddingHorizontal: Space.sm,
      paddingVertical: Space.xsSm,
      fontSize: TypographyV2.body.size,
      color: colors.textPrimary,
      backgroundColor: colors.surfaceAlt },
    emptyWrap: { paddingVertical: Space.xl, alignItems: 'center' },
    emptyText: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      color: colors.textSecondary },
    list: { flexGrow: 0 },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
      paddingVertical: Space.xsSm,
      paddingHorizontal: Space.xs,
      borderRadius: Radius.md },
    rowSelected: { backgroundColor: colors.brandSubtle },
    rowImage: {
      width: Space.xxl,
      height: Space.xxl,
      borderRadius: Radius.sm,
      backgroundColor: colors.surfaceAlt },
    rowMeta: { flex: 1, gap: Space.xxs },
    rowTitle: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      color: colors.textPrimary },
    rowBrand: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textSecondary },
  });
}
