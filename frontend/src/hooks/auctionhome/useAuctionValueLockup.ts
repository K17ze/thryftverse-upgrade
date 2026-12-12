import { useCallback } from 'react';
import { useFormattedPrice } from '../useFormattedPrice';
import { toIze, formatIzeAmount, formatFiatAmount } from '../../utils/currency';

export interface AuctionValueLockup {
  primaryText: string;
  equivalentText: string | null;
}

export type FormatValueLockup = (amountGbp: number) => AuctionValueLockup;

/**
 * Value lockup for auction surfaces. The currency the bidder operates in leads:
 * fiat headlines in 'fiat' and dual ('both') modes, with the 1ZE investment-unit
 * conversion as a labelled subordinate line. Only the explicit 'ize' mode —
 * a deliberate user preference — headlines the investment unit, because an
 * unlabeled unit must never headline a bid amount (eBay/StockX convention).
 */
export function useAuctionValueLockup(): {
  formatValueLockup: FormatValueLockup;
  currencySymbol: string;
} {
  const { currencyCode, currencySymbol, displayMode, fxRates } = useFormattedPrice();

  const formatValueLockup = useCallback((amountGbp: number): AuctionValueLockup => {
    const izeAmount = toIze(amountGbp, 'GBP', fxRates);
    const izePart = formatIzeAmount(izeAmount, 2);
    const fiatValue = izeAmount * (fxRates?.[currencyCode] ?? 1);
    const fiatPart = formatFiatAmount(fiatValue, currencyCode, 2);
    if (displayMode === 'ize') return { primaryText: izePart, equivalentText: null };
    if (displayMode === 'fiat') return { primaryText: fiatPart, equivalentText: null };
    return { primaryText: fiatPart, equivalentText: `≈ ${izePart}` };
  }, [fxRates, currencyCode, displayMode]);

  return { formatValueLockup, currencySymbol };
}
