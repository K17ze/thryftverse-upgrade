import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { AppIcon } from '../../../components/common/AppIcon';
import { Space, Radius, Stroke } from '../../../theme/designTokens';
import { TypographyV2 } from '../../../theme/typography.v2';
import { useAppTheme } from '../../../theme/ThemeContext';
import type { CreatorLayer } from '../../core/projectStore/composition';
import { createOverlayStyles } from './layerContentShared';
/* The price line is the export's price line too: one rule for the money a listing shows, so the
 * composer, the exported file and the published frame put the same number on the same listing
 * (`modules/thryft-media-export/src/stickerCardGeometry.ts`'s `listingPriceText`; the same sharing
 * `VoteLayerContent.tsx:11` uses for the timer label). `useFormattedPrice().currencySymbol` is the
 * *viewer's* display currency, and this amount is GBP - `layers.ts:262` names it `snapshotPriceGbp`
 * - so stamping that symbol here wrote the wrong currency onto somebody's price. */
import { listingPriceText } from '../../../../modules/thryft-media-export/src/stickerCardGeometry';
import { useAppTranslation } from '../../../i18n/useAppTranslation';

export function ProductLayerContent({ layer }: { layer: Extract<CreatorLayer, { type: 'product' }> }) {
  const { payload } = layer;
  const { colors } = useAppTheme();
  const o = React.useMemo(() => createOverlayStyles(colors), [colors]);
  const { t } = useAppTranslation('creator');
  const isSold = payload.availability === 'sold';
  const isDeleted = payload.availability === 'deleted';
  const hasImage = !!payload.snapshotImageUrl;
  const hasHotspot = !!payload.hotspotLabel;

  if (hasImage) {
    return (
      <View
        style={productImageStyles.imageContainer}
        accessibilityLabel={t('layers.listingLayerA11y', { title: payload.snapshotTitle || t('layers.listingFallback'), price: payload.snapshotPriceGbp !== undefined ? `, ${listingPriceText(payload.snapshotPriceGbp)}` : '', sold: isSold ? `, ${t('layers.soldState')}` : '' })}
        accessibilityHint={t('layers.productHint')}
        accessibilityRole="link"
      >
        <ExpoImage
          source={{ uri: payload.snapshotImageUrl! }}
          style={productImageStyles.thumbnail}
          contentFit="cover"
          cachePolicy="memory-disk"
          recyclingKey={payload.snapshotImageUrl!}
          enforceEarlyResizing
        />
        <View style={productImageStyles.imageOverlay}>
          {/* The ground under these two lines is a fixed 55% black (`:115`), not the
           * theme's surface, so the label on it is coloured the way the SOLD badge
           * on the same photograph is (`:50`) and the way `mediaOverlayScrim` is
           * paired everywhere else in this editor: with the published scrim inks.
           * `overlayLabel` is `colors.textPrimary`, which is near-black in the light
           * theme - on a dark scrim over somebody's photograph that is the one
           * pairing that stops the title being readable. */}
          <Text style={[o.overlayLabel, { color: colors.scrimTextPrimary }]} numberOfLines={1}>
            {payload.snapshotTitle || t('layers.listingFallback')}
          </Text>
          {payload.snapshotPriceGbp !== undefined && (
            /* `overlayPrice`, not `overlayAccent`: an amount is the one thing that role writes, and
             * the design system sets money in tabular figures (`typography.v2.ts:279-283`,
             * `designTokens.ts:444-475`) everywhere else this listing's price appears. */
            <Text style={[o.overlayPrice, { fontSize: TypographyV2.meta.size }, isSold && { color: colors.dangerText }, isDeleted && { color: colors.scrimTextTertiary }]}>
              {/* A listing that has been taken is described as taken, on its photo as
                * well as in the pill (`:91`): the price alone reads as an offer. */}
              {isSold ? t('layers.soldBadge') : isDeleted ? t('layers.unavailableBadge') : listingPriceText(payload.snapshotPriceGbp)}
            </Text>
          )}
        </View>
        {isSold && (
          <View style={[productImageStyles.soldBadge, { backgroundColor: colors.danger }]}>
            <Text style={{ color: colors.scrimTextPrimary, fontFamily: TypographyV2.meta.fontFamily, fontSize: TypographyV2.meta.size }}>{t('layers.soldBadge')}</Text>
          </View>
        )}
      </View>
    );
  }

  if (hasHotspot) {
    return (
      <View
        style={[o.overlayPill, { borderRadius: Radius.full, paddingHorizontal: Space.smMd, paddingVertical: Space.sm, gap: Space.sm }]}
        accessibilityLabel={t('layers.listingHotspotA11y', { label: payload.hotspotLabel, price: payload.snapshotPriceGbp !== undefined ? `, ${listingPriceText(payload.snapshotPriceGbp)}` : '' })}
        accessibilityHint={t('layers.productHint')}
        accessibilityRole="link"
      >
        <View style={{ width: 7, height: 7, borderRadius: Radius.full, backgroundColor: colors.textPrimary, borderWidth: Stroke.standard, borderColor: colors.brand }} />
        <Text style={[o.overlayLabel, { flex: 1 }]} numberOfLines={1}>
          {payload.hotspotLabel}
        </Text>
        {payload.snapshotPriceGbp !== undefined && !isSold && (
          <Text style={[o.overlayPrice, { fontSize: TypographyV2.meta.size }]}>
            {listingPriceText(payload.snapshotPriceGbp)}
          </Text>
        )}
      </View>
    );
  }

  return (
    <View
      style={o.overlayPill}
      accessibilityLabel={t('layers.listingLayerA11y', { title: payload.snapshotTitle || t('layers.listingFallback'), price: payload.snapshotPriceGbp !== undefined ? `, ${listingPriceText(payload.snapshotPriceGbp)}` : '', sold: `${isSold ? `, ${t('layers.soldState')}` : ''}${isDeleted ? `, ${t('layers.unavailableState')}` : ''}` })}
      accessibilityHint={t('layers.productHint')}
      accessibilityRole="link"
    >
      <View style={o.overlayRow}>
        <AppIcon name="bag-handle-outline" size="micro" color="textPrimary" decorative />
        <Text style={[o.overlayLabel, { fontFamily: TypographyV2.body.fontFamily }]} numberOfLines={1}>{payload.snapshotTitle || t('layers.listingFallback')}</Text>
      </View>
      {payload.snapshotPriceGbp !== undefined && (
        <Text style={[o.overlayPrice, isSold && { color: colors.dangerText }, isDeleted && o.overlayMuted]}>
          {isSold ? t('layers.soldBadge') : isDeleted ? t('layers.unavailableBadge') : listingPriceText(payload.snapshotPriceGbp)}
        </Text>
      )}
    </View>
  );
}

const productImageStyles = StyleSheet.create({
  imageContainer: {
    borderRadius: Radius.md,
    overflow: 'hidden',
    width: '100%',
    height: '100%',
  },
  thumbnail: {
    width: '100%',
    height: '100%',
    position: 'absolute',
  },
  imageOverlay: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: 'rgba(0,0,0,0.55)',
    paddingHorizontal: Space.xs,
    paddingVertical: Space.xs,
    gap: Space.xxs,
  },
  soldBadge: {
    position: 'absolute',
    top: Space.sm,
    right: Space.sm,
    borderRadius: Radius.sm,
    paddingHorizontal: Space.sm,
    paddingVertical: Space.xxs,
  },
});
