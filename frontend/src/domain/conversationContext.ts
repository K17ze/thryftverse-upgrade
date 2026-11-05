export interface ConversationContext {
  listing?: {
    id: string;
    title: string;
    price: number;
    currency: string;
    imageUrl?: string;
    /** Backend mapListingStatus's full range (routes/chat.ts): a draft or a risk-pending
     *  listing is a real state a thread can hold, and a contract that cannot name it renders
     *  one of those rows as nothing. */
    status: 'active' | 'sold' | 'paused' | 'deleted' | 'draft' | 'risk_pending';
    condition?: string;
    /** The listing's owner — the seat every seller affordance in the thread is gated on. */
    sellerId?: string;
    /** The owner's published standing, read server-side from the same published-review rule
     *  the shared-listing card uses. This is the thread's persistent item card, so it is where
     *  the claim about the person being traded with belongs; a rating of null means no scored
     *  review exists and nothing renders. Absent means the standing was not read. */
    sellerRating?: number | null;
    sellerReviewCount?: number;
  };
  offer?: {
    id: string;
    amount: number;
    currency: string;
    status: 'pending' | 'countered' | 'accepted' | 'rejected' | 'expired' | 'withdrawn';
    expiresAt: string;
  };
  order?: {
    id: string;
    status: 'pending' | 'paid' | 'shipped' | 'delivered' | 'completed' | 'cancelled' | 'refunded';
    totalAmount: number;
    currency: string;
    createdAt: string;
  };
  protection?: {
    status: 'active' | 'expired' | 'claimed' | 'resolved';
    expiresAt?: string;
  };
  counterparty?: {
    /** Seller-view only: delivered/completed orders where the viewer sold
     *  to this DM counterparty (Depop "sold to this buyer before" parity).
     *  Server-scoped to seller_id = viewer and emitted only when > 0 — a
     *  buyer or a group thread never carries it. */
    priorCompletedOrders: number;
    /** Buyer-view mirror: delivered/completed orders where the viewer bought
     *  from this counterparty. Also viewer-scoped and emitted only when > 0, so a
     *  thread that cannot prove repeat trade carries no label. */
    priorPurchasesFromSeller?: number;
  };
}
