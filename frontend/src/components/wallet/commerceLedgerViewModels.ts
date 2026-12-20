import { namespaceT } from '../../i18n/i18n';
import type { CommerceLedgerCategory } from '../../services/commerceApi';
import { humanizeLedgerKind } from './ledgerViewModels';

/**
 * Commerce-ledger row grammar — the unified money ledger (GET
 * /users/:userId/transactions over `ledger_entries`) read through the same
 * family grammar the wallet ledger established: one classifier decides the
 * row's category, label and icon, and the server's category filter uses the
 * SAME classification (backend CATEGORY_PREDICATES in
 * index.ts mirrors these rules exactly — one classification, both ends).
 *
 * What this replaces was the screen's private `labelForType`/`iconForType`
 * pair: hardcoded English labels in one place, a private Ionicons map in
 * another, and a fallback that humanized only when nothing matched. The
 * family pattern (walletViewModels' earnings-hold resolvers) is the model:
 * labels resolve through the i18n runtime at call time, unknown kinds fail
 * closed to a humanized raw name — never dropped, never dressed up as a
 * known transaction type.
 */

export type CommerceLedgerDirection = 'in' | 'out';

export interface CommerceLedgerKindMeta {
  /** The named category this row belongs to — 'other' when no named category
   *  claims it. The server filter accepts the same values. */
  category: CommerceLedgerCategory;
  /** Display label in the reader's language. Unknown line types arrive
   *  humanized from the raw value, truthfully. */
  label: string;
  /** Glyph name from the ledger family's icon grammar (the same names
   *  LEDGER_KIND_META carries) — one icon family across the money lists. */
  icon: string;
  /** The category's canonical money direction. The row's accent still reads
   *  the entry's own `direction` (credit/debit) — this is the category's
   *  nature, for surfaces that group by it. */
  direction: CommerceLedgerDirection;
}

/**
 * The classifier — the order and the predicates the surface has always used
 * (refund, withdrawal, sale proceeds, purchase, payout, then humanized
 * fallback), stated once. The backend's category predicates mirror these
 * five rules; a change here is a change there.
 */
export function resolveCommerceLedgerCategory(type: string, lineType: string): CommerceLedgerCategory {
  if (lineType.includes('refund') || type === 'refund') return 'refund';
  if (lineType.includes('withdrawal') || type === 'withdrawal') return 'withdrawal';
  if (lineType.includes('seller_payable') || type === 'sale') return 'sale';
  if (lineType.includes('buyer_spend') || type === 'purchase') return 'purchase';
  if (lineType.includes('payout') || type === 'payout') return 'payout';
  return 'other';
}

const CATEGORY_LABEL_KEYS: Record<Exclude<CommerceLedgerCategory, 'other'>, string> = {
  sale: 'commerce:wallet.ordersLedger.kindSale',
  purchase: 'commerce:wallet.ordersLedger.kindPurchase',
  refund: 'commerce:wallet.ordersLedger.kindRefund',
  withdrawal: 'commerce:wallet.ordersLedger.kindWithdrawal',
  payout: 'commerce:wallet.ordersLedger.kindPayout',
};

/** The icon each named category draws — the ledger family's own glyphs
 *  (LEDGER_KIND_META carries the same set: bag, return arrow, withdraw
 *  arrow, cash), so the commerce list and the wallet lists share one icon
 *  grammar. */
const CATEGORY_ICONS: Record<Exclude<CommerceLedgerCategory, 'other'>, string> = {
  sale: 'bag-outline',
  purchase: 'bag-outline',
  refund: 'return-up-back',
  withdrawal: 'withdraw',
  payout: 'cash-outline',
};

const CATEGORY_DIRECTIONS: Record<Exclude<CommerceLedgerCategory, 'other'>, CommerceLedgerDirection> = {
  sale: 'in',
  purchase: 'out',
  refund: 'in',
  withdrawal: 'out',
  payout: 'out',
};

/**
 * The row's kind meta in the reader's language. A category this build knows
 * reads its catalogue label; a line type none of the five claims is
 * humanized from the raw value (the same fail-closed fallback
 * `humanizeLedgerKind` gives unknown wallet kinds) with the family's
 * neutral fallback glyph — the row stays truthful, never dropped.
 */
export function getCommerceLedgerKindMeta(type: string, lineType: string): CommerceLedgerKindMeta {
  const category = resolveCommerceLedgerCategory(type, lineType);
  if (category === 'other') {
    return {
      category,
      label: humanizeLedgerKind(lineType || type),
      icon: 'ellipse-outline',
      direction: 'in',
    };
  }
  return {
    category,
    label: namespaceT('commerce')(CATEGORY_LABEL_KEYS[category]),
    icon: CATEGORY_ICONS[category],
    direction: CATEGORY_DIRECTIONS[category],
  };
}