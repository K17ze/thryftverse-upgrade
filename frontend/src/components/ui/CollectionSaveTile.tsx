import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { CachedImage } from '../CachedImage';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme } from '../../theme/ThemeContext';
import { TypographyV2 } from '../../theme/typography.v2';
import { Radius, Space } from '../../theme/designTokens';
import { IconSize } from '../../theme/iconTokens';

export function CollectionSaveTile({ name, count, images, selected, busy, disabled, width, onPress }: {
  name: string; count: number; images: string[]; selected: boolean; busy: boolean;
  disabled: boolean; width: number; onPress: () => void;
}) {
  const { colors } = useAppTheme();
  return (
    <Pressable
      onPress={onPress} disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={`${selected ? 'Remove from' : 'Save to'} ${name}, ${count} ${count === 1 ? 'item' : 'items'}`}
      accessibilityState={{ selected, busy, disabled }}
      style={({ pressed }) => [styles.tile, { width, opacity: pressed ? 0.7 : 1 }]}
    >
      <View style={[styles.cover, { backgroundColor: colors.surfaceAlt }]}>
        {images[0] ? <CachedImage uri={images[0]} contentFit="cover" style={styles.mainImage} /> : (
          <View style={styles.emptyCover}>
            <AppIcon name="folder-open-outline" size={IconSize.lg} color="textMuted" accessible={false} />
          </View>
        )}
        {images.length > 1 ? <View style={styles.sideImages}>
          {images.slice(1, 3).map((uri) => <CachedImage key={uri} uri={uri} contentFit="cover" style={styles.sideImage} />)}
        </View> : null}
        {selected || busy ? <View style={[styles.selection, { backgroundColor: colors.background }]}>
          {busy ? <ActivityIndicator size="small" color={colors.textPrimary} />
            : <AppIcon name="checkmark" size={IconSize.compact} color="textPrimary" accessible={false} />}
        </View> : null}
      </View>
      <Text style={[styles.name, { color: colors.textPrimary }]} numberOfLines={2}>{name}</Text>
      <Text style={[styles.count, { color: colors.textMuted }]}>{count} {count === 1 ? 'item' : 'items'}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  tile: { paddingBottom: Space.md },
  cover: { aspectRatio: 1.45, flexDirection: 'row', gap: Space.xxs, borderRadius: Radius.lg, overflow: 'hidden' },
  mainImage: { flex: 2, height: '100%' },
  sideImages: { flex: 1, gap: Space.xxs },
  sideImage: { flex: 1, width: '100%' },
  emptyCover: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  selection: { position: 'absolute', top: 8, right: 8, width: 28, height: 28, borderRadius: Radius.full, alignItems: 'center', justifyContent: 'center' },
  name: { fontFamily: TypographyV2.bodyStrong.fontFamily, fontSize: TypographyV2.bodyStrong.size, lineHeight: TypographyV2.bodyStrong.lineHeight, marginTop: Space.sm },
  count: { fontSize: TypographyV2.meta.size, lineHeight: TypographyV2.meta.lineHeight, fontFamily: TypographyV2.meta.fontFamily, marginTop: Space.xxs },
});
