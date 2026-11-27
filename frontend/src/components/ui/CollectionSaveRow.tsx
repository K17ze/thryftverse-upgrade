import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { AppIcon } from '../common/AppIcon';
import { CachedImage } from '../CachedImage';
import { Control, Radius, Space } from '../../theme/designTokens';
import { SheetChrome } from '../../theme/sheetChrome';
import { TypographyV2 } from '../../theme/typography.v2';
import { useAppTheme } from '../../theme/ThemeContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';

interface Props {
  name: string;
  count: number;
  imageUri?: string;
  isPrivate: boolean;
  local: boolean;
  selected: boolean;
  busy: boolean;
  disabled: boolean;
  onPress: () => void;
}

export function CollectionSaveRow({ name, count, imageUri, isPrivate, local, selected, busy, disabled, onPress }: Props) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('collection');
  // Every surface that names a collection states the same two facts about it —
  // how many items it holds and whether it is private or only on this device.
  // They are read from the catalogue here so the board card, the collection
  // header and this row cannot drift into three different phrasings.
  const details = [
    t('count', { count }),
    isPrivate && t('privateBadge'),
    local && t('onThisDevice'),
  ].filter(Boolean).join(' · ');

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="checkbox"
      accessibilityLabel={`${name}, ${details}`}
      accessibilityState={{ checked: selected, busy, disabled }}
      style={({ pressed }) => [styles.row, { borderBottomColor: colors.borderSubtle }, pressed && styles.pressed]}
    >
      {imageUri ? (
        <CachedImage uri={imageUri} contentFit="cover" style={styles.thumbnail} />
      ) : (
        <View style={[styles.thumbnail, styles.center, { backgroundColor: colors.surfaceAlt }]}>
          <AppIcon concept="folder" size="compact" color="textSecondary" decorative />
        </View>
      )}
      <View style={styles.identity}>
        <Text style={[styles.name, { color: colors.textPrimary }]} numberOfLines={2}>{name}</Text>
        <Text style={[styles.meta, { color: colors.textSecondary }]}>{details}</Text>
      </View>
      <View style={[styles.indicator, styles.center]}>
        {busy ? <ActivityIndicator size="small" color={colors.textSecondary} /> : (
          <AppIcon
            name={selected ? 'checkmark-circle' : 'ellipse-outline'}
            size="standard"
            color={selected ? 'brand' : disabled ? 'textMuted' : 'textSecondary'}
            decorative
          />
        )}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: SheetChrome.refineRow.minHeight,
    paddingVertical: Space.xs,
    gap: Space.smMd,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  thumbnail: {
    width: Control.row - Space.sm,
    height: Control.row - Space.sm,
    borderRadius: Radius.sm,
    overflow: 'hidden',
  },
  center: { alignItems: 'center', justifyContent: 'center' },
  identity: { flex: 1 },
  name: { fontFamily: TypographyV2.bodyStrong.fontFamily, fontSize: TypographyV2.bodyStrong.size, lineHeight: TypographyV2.bodyStrong.lineHeight },
  meta: { fontFamily: TypographyV2.meta.fontFamily, fontSize: TypographyV2.meta.size, lineHeight: TypographyV2.meta.lineHeight },
  indicator: { width: Control.row },
  pressed: { opacity: 0.65 },
});
