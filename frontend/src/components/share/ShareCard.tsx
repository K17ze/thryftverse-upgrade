/**
 * ShareCard — Renderable share card for external surfaces (Depop parity:
 * the `share-template` shop/listing identity card that travels with the
 * link when a user shares out of the app).
 *
 * Two variants, one grammar:
 *   - `shop`    — seller avatar, display name + verified badge, @username,
 *                 trust row (rating · sold), canonical `thryftverse.com/@user`
 *   - `listing` — square hero thumb, title, brand, price, seller handle,
 *                 canonical listing URL
 *
 * Composed for capture/embedding: a single bordered card on `colors.surface`
 * with a hairline-separated URL strip. No shadows, no gradients, no extra
 * chrome — the identity is the content (Anti-AI charter §4).
 *
 * Rendered today inside `ShareSheet` (listing preview, via ItemDetailSheets)
 * and `SharePassportModal` (shop passport on profiles). The same component
 * can be passed to a view-shot/capture pipeline when a rasterised share
 * image is needed.
 */
import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, Radius, Stroke, AvatarSize, ThumbSize } from '../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { CachedImage } from '../CachedImage';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { SHARE_WEB_HOST, buildShopShareUrl, displayShareUrl } from './shareLinks';

export interface ShopShareCardProps {
  variant: 'shop';
  /** Handle without '@' — used for @username and the canonical URL strip. */
  username: string;
  displayName?: string;
  avatarUri?: string | null;
  verified?: boolean;
  /** 0–5 rating; trust row is omitted when neither rating nor soldCount is present. */
  rating?: number | null;
  soldCount?: number;
  testID?: string;
}

export interface ListingShareCardProps {
  variant: 'listing';
  title: string;
  imageUri?: string | null;
  /** Pre-formatted, currency-correct price string (e.g. from useFormattedPrice). */
  formattedPrice?: string;
  brand?: string | null;
  /** Seller handle without '@'; shown in the footer strip when present. */
  sellerUsername?: string | null;
  /** Canonical deep link; footer shows its compact host/path display form. */
  url?: string;
  testID?: string;
}

export type ShareCardProps = ShopShareCardProps | ListingShareCardProps;

export function ShareCard(props: ShareCardProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('share');
  const styles = React.useMemo(() => createStyles(colors), [colors]);

  // The card is one accessible element (`accessibilityRole="summary"`), so every child
  // inside it is merged out of the accessibility tree: what the reader hears is this
  // string and nothing else. A badge drawn inside the card but absent from this string
  // is a trust signal the reader never receives — so the label carries the same facts
  // the card shows, in the order the card shows them, using the shared trust vocabulary.
  const isShop = props.variant === 'shop';
  const verified = isShop && props.verified === true;
  const shopSoldLabel =
    isShop && props.soldCount != null && props.soldCount > 0
      ? t('card.soldCount', { count: props.soldCount })
      : null;
  const a11yLabel = isShop
    ? [
        t('card.shopA11y', { username: props.username }),
        verified ? t('common:trust.verified') : null,
        shopSoldLabel,
      ]
        .filter(Boolean)
        .join(' · ')
    : t('card.listingA11y', { title: props.title });

  const footerText = isShop
    ? displayShareUrl(buildShopShareUrl(props.username))
    : props.sellerUsername
      ? `@${props.sellerUsername} · ${SHARE_WEB_HOST}`
      : props.url
        ? displayShareUrl(props.url)
        : SHARE_WEB_HOST;

  return (
    <View
      style={styles.card}
      accessible
      accessibilityRole="summary"
      accessibilityLabel={a11yLabel}
      testID={props.testID ?? 'share-card'}
    >
      <View style={styles.body}>
        {isShop ? (
          <ShopBody {...props} styles={styles} colors={colors} soldLabel={shopSoldLabel} />
        ) : (
          <ListingBody {...props} styles={styles} colors={colors} />
        )}
      </View>
      <View style={styles.footer}>
        <Text
          style={styles.footerText}
          numberOfLines={1}
          maxFontSizeMultiplier={MAX_FONT_SCALE.utility}
        >
          {footerText}
        </Text>
      </View>
    </View>
  );
}

function ShopBody({
  username,
  displayName,
  avatarUri,
  verified,
  rating,
  soldLabel,
  styles,
  colors,
}: ShopShareCardProps & {
  soldLabel: string | null;
  styles: ShareCardStyles;
  colors: ThemeColors;
}) {
  const hasRating = rating != null && rating > 0;
  const hasTrust = hasRating || soldLabel != null;
  return (
    <>
      {avatarUri ? (
        <CachedImage uri={avatarUri} style={styles.avatar} contentFit="cover" />
      ) : (
        <View style={[styles.avatar, styles.monogram]}>
          <Text style={styles.monogramText} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
            {(displayName || username || '?').charAt(0).toUpperCase()}
          </Text>
        </View>
      )}
      <View style={styles.textCol}>
        <View style={styles.nameRow}>
          <Text style={styles.title} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.heading}>
            {displayName || username}
          </Text>
          {verified ? (
            <AppIcon concept="verified" variant="filled" size={IconSize.sm} color="brand" decorative />
          ) : null}
        </View>
        <Text style={styles.handle} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
          @{username}
        </Text>
        {hasTrust ? (
          <View style={styles.trustRow}>
            {hasRating ? (
              <View style={styles.trustItem}>
                <AppIcon name="star" variant="filled" size={IconSize.xs} color="warning" decorative />
                <Text style={styles.trustText} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
                  {rating!.toFixed(1)}
                </Text>
              </View>
            ) : null}
            {hasRating && soldLabel ? <Text style={styles.trustDivider}>·</Text> : null}
            {soldLabel ? (
              <Text style={styles.trustText} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
                {soldLabel}
              </Text>
            ) : null}
          </View>
        ) : null}
      </View>
    </>
  );
}

function ListingBody({
  title,
  imageUri,
  formattedPrice,
  brand,
  styles,
}: ListingShareCardProps & { styles: ShareCardStyles; colors: ThemeColors }) {
  return (
    <>
      <View style={styles.thumbWrap}>
        {imageUri ? (
          <CachedImage uri={imageUri} style={styles.thumb} contentFit="cover" />
        ) : (
          <View style={styles.thumbFallback}>
            <AppIcon concept="image" size={IconSize.lg} color="textMuted" decorative />
          </View>
        )}
      </View>
      <View style={styles.textCol}>
        <Text style={styles.title} numberOfLines={2} maxFontSizeMultiplier={MAX_FONT_SCALE.heading}>
          {title}
        </Text>
        {brand ? (
          <Text style={styles.handle} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
            {brand}
          </Text>
        ) : null}
        {formattedPrice ? (
          <Text style={styles.price} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>
            {formattedPrice}
          </Text>
        ) : null}
      </View>
    </>
  );
}

type ShareCardStyles = ReturnType<typeof createStyles>;

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    card: {
      backgroundColor: colors.surface,
      borderRadius: Radius.lg,
      borderWidth: Stroke.hairline,
      borderColor: colors.border,
      overflow: 'hidden',
    },
    body: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.smMd,
      padding: Space.smMd,
    },
    avatar: {
      width: AvatarSize.lg,
      height: AvatarSize.lg,
      borderRadius: AvatarSize.lg / 2,
      borderWidth: Stroke.hairline,
      borderColor: colors.borderSubtle,
    },
    monogram: {
      backgroundColor: colors.surfaceAlt,
      alignItems: 'center',
      justifyContent: 'center',
    },
    monogramText: {
      fontSize: TypographyV2.sectionTitle.size,
      lineHeight: TypographyV2.sectionTitle.lineHeight,
      fontFamily: TypographyV2.sectionTitle.fontFamily,
      color: colors.textPrimary,
    },
    thumbWrap: {
      width: ThumbSize.md,
      height: ThumbSize.md,
      borderRadius: Radius.md,
      overflow: 'hidden',
      backgroundColor: colors.surfaceAlt,
    },
    thumb: {
      width: '100%',
      height: '100%',
    },
    thumbFallback: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
    },
    textCol: {
      flex: 1,
      gap: Space.xxs,
    },
    nameRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs,
    },
    title: {
      fontSize: TypographyV2.bodyStrong.size,
      lineHeight: TypographyV2.bodyStrong.lineHeight,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      color: colors.textPrimary,
      flexShrink: 1,
    },
    handle: {
      fontSize: TypographyV2.body.size,
      lineHeight: TypographyV2.body.lineHeight,
      fontFamily: TypographyV2.body.fontFamily,
      color: colors.textSecondary,
    },
    trustRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs,
      marginTop: Space.xxs,
    },
    trustItem: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs,
    },
    trustText: {
      fontSize: TypographyV2.captionElevated.size,
      lineHeight: TypographyV2.captionElevated.lineHeight,
      fontFamily: TypographyV2.captionElevated.fontFamily,
      color: colors.textSecondary,
    },
    trustDivider: {
      fontSize: TypographyV2.captionElevated.size,
      color: colors.textMuted,
    },
    price: {
      fontSize: TypographyV2.priceList.size,
      lineHeight: TypographyV2.priceList.lineHeight,
      fontFamily: TypographyV2.priceList.fontFamily,
      color: colors.textPrimary,
      marginTop: Space.xxs,
    },
    footer: {
      borderTopWidth: Stroke.hairline,
      borderTopColor: colors.borderSubtle,
      paddingHorizontal: Space.smMd,
      paddingVertical: Space.sm,
    },
    footerText: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textMuted,
    },
  });
}
