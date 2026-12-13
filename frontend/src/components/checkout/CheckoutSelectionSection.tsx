import React from 'react';
import { View } from 'react-native';
import { CheckoutItemSummary } from './CheckoutItemSummary';
import { CheckoutSelectionRow } from './CheckoutSelectionRow';
import { CheckoutOnezeOption } from './CheckoutOnezeOption';
import { CheckoutTrustCluster } from './CheckoutTrustCluster';
import type { CheckoutProtectionTrust } from './checkoutViewModels';
import type { CheckoutReviewTree } from '../../../../packages/contracts/checkoutReview';
import {
  CheckoutReviewDeliveryNode,
  CheckoutReviewItemSummaryNode,
  groupCheckoutReviewNodes,
  type CheckoutReviewRenderContext,
} from './checkoutReviewRegistry';

interface SellerInfo {
  id: string;
  username: string | null;
  avatar: string | null;
  /** Optional seller trust facts — rendered on the item card when real. */
  rating?: number | null;
  reviewCount?: number | null;
}

interface Props {
  title: string;
  imageUrl: string;
  seller: SellerInfo;
  priceLabel: string;
  quantity?: number;
  onPressSeller?: () => void;
  onPressMessage?: () => void;
  /** Row-config objects — the screen owns all derived text/conditional
   *  logic, this component owns the stacking order and layout. */
  addressRow: React.ComponentProps<typeof CheckoutSelectionRow>;
  deliveryRow: React.ComponentProps<typeof CheckoutSelectionRow>;
  paymentRow: React.ComponentProps<typeof CheckoutSelectionRow>;
  /** When set, the 1ZE wallet option row renders beneath payment. */
  onezeOption?: {
    onezeBalance: number;
    neededAmount: number;
    onPress: () => void;
  };
  /** Evidence-backed returns label for the trust cluster — resolved by
   *  the screen from the order snapshot or selected shipping quote.
   *  Undefined/null hides the returns row entirely. */
  returnsLabel?: string | null;
  /** Buyer-protection evidence from `resolveCheckoutProtectionTrust` — the fee this
   *  order actually pays for protection. Null hides the protection row: the claim is
   *  bought, so an order that pays nothing for it is not described as protected. */
  protection?: CheckoutProtectionTrust | null;
  /** Whether the selected funding source settles through card credentials
   *  (`isCheckoutCardBackedTender`). Only then does the card-encryption row appear. */
  cardBackedTender?: boolean;
  /** D2 v1 — the server-composed review-section tree (POST /shipping/quote
   *  `reviewTree`, behind the backend's default-off flag). When present AND
   *  a `reviewFormatPrice` is supplied, the server-owned slots (item
   *  summary, delivery row) render through the component registry; unknown
   *  componentIds are skipped and logged inside the registry. When absent —
   *  the flag-off default — today's render path runs untouched. */
  reviewTree?: CheckoutReviewTree;
  /** The screen's GBP formatter, required to activate the tree render: an
   *  incomplete tree context fails closed to today's path rather than
   *  rendering an unformatted figure. */
  reviewFormatPrice?: (gbp: number) => string;
}

// The selection stack: item/seller summary, delivery address, delivery
// method, payment method, optional 1ZE wallet option and the inline trust
// cluster — rendered as one contiguous group inside the scroll content.
export function CheckoutSelectionSection({
  title,
  imageUrl,
  seller,
  priceLabel,
  quantity,
  onPressSeller,
  onPressMessage,
  addressRow,
  deliveryRow,
  paymentRow,
  onezeOption,
  returnsLabel,
  protection,
  cardBackedTender,
  reviewTree,
  reviewFormatPrice,
}: Props) {
  // D2 v1 — server-composed review section. The tree activates only with a
  // complete context (formatter supplied); otherwise today's path runs.
  // Unknown componentIds are skipped + logged inside groupCheckoutReviewNodes,
  // so a newer backend never breaks this client.
  const reviewActive = reviewTree != null && reviewFormatPrice != null;
  const reviewSlots = reviewActive ? groupCheckoutReviewNodes(reviewTree!) : null;
  const reviewContext: CheckoutReviewRenderContext | null = reviewActive
    ? {
        itemSummary: { imageUrl, seller, priceLabel, quantity, onPressSeller, onPressMessage },
        deliveryRow,
        formatPrice: reviewFormatPrice!,
      }
    : null;

  return (
    <View>
      {reviewSlots?.itemSummary && reviewContext ? (
        <CheckoutReviewItemSummaryNode node={reviewSlots.itemSummary} context={reviewContext} />
      ) : (
        <CheckoutItemSummary
          title={title}
          imageUrl={imageUrl}
          seller={seller}
          priceLabel={priceLabel}
          quantity={quantity}
          onPressSeller={onPressSeller}
          onPressMessage={onPressMessage}
        />
      )}

      {/* 3. Delivery address */}
      <CheckoutSelectionRow {...addressRow} />

      {/* 4. Delivery method */}
      {reviewSlots?.delivery && reviewContext ? (
        <CheckoutReviewDeliveryNode node={reviewSlots.delivery} context={reviewContext} />
      ) : (
        <CheckoutSelectionRow {...deliveryRow} />
      )}

      {/* 5. Payment method — unified with address/delivery row family */}
      <CheckoutSelectionRow {...paymentRow} />

      {/* 5a. 1ZE wallet payment option — shown alongside card payment so
          the user sees both options side by side. Toggling switches the
          funding source between 1ZE wallet and card without changing any
          other checkout detail. */}
      {onezeOption && (
        <CheckoutOnezeOption
          onezeBalance={onezeOption.onezeBalance}
          neededAmount={onezeOption.neededAmount}
          onPress={onezeOption.onPress}
        />
      )}

      {/* Trust rows, inline under the payment row where card-security anxiety peaks
          rather than in a footer badge (2026 checkout research: a secure-checkout line
          beside the card field outperforms footer badges). Each row is printed only for
          the order it describes — protection requires the fee that buys it, the payment row
          requires a tender that actually carries card credentials, returns require a policy
          this order or quote holds. With no evidence the cluster renders nothing.
          Client-resolved by design: its evidence (order-frozen returns policy, the
          protection fee) is order-vs-quote precedence the quote route cannot see. */}
      <CheckoutTrustCluster
        protection={protection}
        returnsLabel={returnsLabel}
        cardBackedTender={cardBackedTender}
      />
    </View>
  );
}
