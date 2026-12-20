import { useFormattedPrice } from '../../hooks/useFormattedPrice';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { FlagshipGuidanceCard } from '../flagship/FlagshipGuidanceCard';

export interface MakeOfferExplainerCardProps {
  /** Seller-declared offer floor in GBP — null when the listing has none. */
  offerFloorGbp: number | null;
  /** Fixed validity window on the listing detail sheet. */
  expiryHours?: number;
  /** True when the listing's own seller is composing (a private offer from
   *  their chat with the buyer) — the copy then speaks from the seller's
   *  side of the table: "they can accept, decline or counter", never
   *  "the seller can", which would describe the reader themself. */
  authorIsSeller?: boolean;
}

/**
 * Explains the seller's options and the offer window before review.
 * The full-screen composer lets buyers pick the window. The listing
 * detail sheet uses a fixed window, so its copy states that duration.
 *
 * Rendered through the family's one guidance primitive
 * (FlagshipGuidanceCard): the offer terms are step-once dismissible
 * guidance, and the dismissal ledger is the repo's persisted-flags grammar
 * (services/guidanceDismissal). The card grammar — surfaceAlt fill, hairline
 * top rule, minHeight — lives in the primitive; this file owns only the
 * offer copy and its facts.
 */
export function MakeOfferExplainerCard({ offerFloorGbp, expiryHours, authorIsSeller = false }: MakeOfferExplainerCardProps) {
  const { t } = useAppTranslation('offers');
  const { formatFromFiat } = useFormattedPrice();

  const lines: string[] = [
    expiryHours == null
      ? t(authorIsSeller
        ? 'offers:make.explainer.sellerHowItWorks'
        : 'offers:make.explainer.howItWorks')
      : t(authorIsSeller
        ? 'offers:make.explainer.sellerFixedExpiry'
        : 'offers:make.explainer.fixedExpiry', { hours: expiryHours }),
  ];
  if (offerFloorGbp != null) {
    lines.push(t('offers:make.explainer.withFloor', { amount: formatFromFiat(offerFloorGbp, 'GBP') }));
  }

  return (
    <FlagshipGuidanceCard
      guideId="make-offer-explainer"
      testID="offer-explainer-card"
      lines={lines}
      dismissLabel={t('offers:make.explainer.dismiss')}
    />
  );
}