/**
 * Shared product-detail primitives.
 *
 * These primitives establish one media-led detail grammar across the
 * three listing families (direct, auction, Co-Own). They enforce the
 * shape system from `02_SHARED_DETAIL_ARCHITECTURE.md`:
 *
 *   - page background carries the layout (not nested cards);
 *   - hairline dividers and whitespace for ordinary grouping;
 *   - strong card radius only for the transaction surface, critical
 *     state, or a true contained interactive module;
 *   - no nested cards;
 *   - no pill proliferation;
 *   - theme colours via `useAppTheme().colors` (no static `Colors`);
 *   - 44pt minimum hit targets with quiet visible chrome;
 *   - tabular numerals for prices, bids, units, percentages, countdowns;
 *   - missing values use muted copy, not a display-size em dash;
 *   - no `+0.0%` when change is unavailable.
 *
 * Existing screens consume these primitives in place — no V2 screens.
 */

export { CommerceMediaHero } from './CommerceMediaHero';
export type { CommerceMediaHeroProps } from './CommerceMediaHero';
export { CommerceIdentityBlock } from './CommerceIdentityBlock';
export type { CommerceIdentityBlockProps } from './CommerceIdentityBlock';
export { CommerceTrustDossier } from './CommerceTrustDossier';
export type { CommerceTrustDossierProps } from './CommerceTrustDossier';
export { CommerceActionDock } from './CommerceActionDock';
export type { CommerceActionDockProps } from './CommerceActionDock';
export { CommerceDetailHeader } from './CommerceDetailHeader';
export { CommerceDetailIdentity } from './CommerceDetailIdentity';
export { CommerceDetailTransactionSurface } from './CommerceDetailTransactionSurface';
export { CommerceDetailMetricRow } from './CommerceDetailMetricRow';
export { CommerceDetailDisclosureRow } from './CommerceDetailDisclosureRow';
export { CommerceDetailFactRow } from './CommerceDetailFactRow';
export type { CommerceDetailFactRowProps } from './CommerceDetailFactRow';
export { CommerceDetailSection } from './CommerceDetailSection';
export { CommerceSpecTable, CommerceSpecRow } from './CommerceSpecTable';
export type { CommerceSpecTableProps, CommerceSpecRowProps, CommerceSpecRowItem } from './CommerceSpecTable';
export { CommerceDetailSellerRow } from './CommerceDetailSellerRow';
export type { CommerceDetailSellerRowProps, CommerceDetailSellerRowFacts } from './CommerceDetailSellerRow';
export { CommerceDetailUnavailableInline } from './CommerceDetailUnavailableInline';
export { CommerceDetailStateDock } from './CommerceDetailStateDock';
export { CommerceDockButton } from './CommerceDockButton';
export type { CommerceDockButtonProps } from './CommerceDockButton';
export { AnnotatedText } from './AnnotatedText';
export type { AnnotatedTextProps, AnnotatedSegment, AnnotatedRole } from './AnnotatedText';
export { CommerceDetailMediaRail } from './CommerceDetailMediaRail';
export { CommerceDetailOfflineBanner } from './CommerceDetailOfflineBanner';
export { CommerceDetailFreshnessBanner } from './CommerceDetailFreshnessBanner';
export { MakeOfferSheet } from './MakeOfferSheet';
export type { MakeOfferSheetProps, MakeOfferSheetListing } from './MakeOfferSheet';
export { SellerInfoCard } from './SellerInfoCard';
export type { SellerInfoCardProps } from './SellerInfoCard';
export { SellerStandardsBadges } from './SellerStandardsBadges';
export type { SellerStandardsBadgesProps } from './SellerStandardsBadges';
export { ShippingReturnsInfo } from './ShippingReturnsInfo';
export type { ShippingReturnsInfoProps } from './ShippingReturnsInfo';
export { SustainabilityImpact } from './SustainabilityImpact';
export type { SustainabilityImpactProps } from './SustainabilityImpact';
export type {
  CommerceDetailFamily,
  CommerceDetailSectionVariant,
  CommerceDetailIdentityDensity,
  CommerceDetailDockLayout,
} from './types';
export {
  COMMERCE_DETAIL_COMPACT_WIDTH,
  COMMERCE_DETAIL_MEDIA_STAGE_FRACTION,
  commerceDetailMediaStageFraction,
} from './types';
