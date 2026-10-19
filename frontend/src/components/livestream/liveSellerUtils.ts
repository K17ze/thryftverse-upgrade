/**
 * liveSellerUtils — pure display helpers for the seller broadcast surface.
 * These are the seller-side mappings (light theme palette, plain labels);
 * the viewer-side equivalents live in livestreamUtils.ts with different
 * signatures and scrim colours — intentionally not shared.
 *
 * Labels resolve through the liveSeller translation catalogue — helpers
 * take the scoped `t` so no English is written into the source.
 */

import type { ThemeColors } from '../../theme/ThemeContext';
import type { LotStatus, LotSettlementStatus } from '../../services/liveShoppingApi';

export type SellerTranslate = (key: string, options?: Record<string, unknown>) => string;

export function lotStatusLabel(status: LotStatus, t: SellerTranslate): string {
  switch (status) {
    case 'scheduled': return t('lot.statusScheduled');
    case 'open': return t('lot.statusOpen');
    case 'closing': return t('lot.statusClosing');
    case 'sold': return t('lot.statusSold');
    case 'passed': return t('lot.statusPassed');
    case 'cancelled': return t('lot.statusCancelled');
  }
}

export function lotStatusColor(status: LotStatus, colors: ThemeColors): string {
  switch (status) {
    case 'open':
    case 'sold':
      return colors.successText;
    case 'closing':
      return colors.warningText;
    case 'scheduled':
      return colors.textSecondary;
    default:
      return colors.textMuted;
  }
}

export function settlementLabel(status: LotSettlementStatus | null, t: SellerTranslate): string | null {
  switch (status) {
    case 'settling': return t('lot.settleSettling');
    case 'order_created': return t('lot.settleOrderCreated');
    case 'payment_reserved': return t('lot.settlePaymentReserved');
    case 'payment_failed': return t('lot.settlePaymentFailed');
    case 'completed': return t('lot.settleCompleted');
    default: return null;
  }
}

export function formatClock(totalSeconds: number): string {
  const m = Math.floor(totalSeconds / 60);
  const s = totalSeconds % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}
