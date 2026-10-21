import React from 'react';
import { createCoOwnPriceAlert } from '../services/marketApi';
import { haptics } from '../utils/haptics';
import { useToast } from '../context/ToastContext';
import { currencyWriteConvention, formatFiatAmount } from '../utils/currency';
import { readerLocale } from '../utils/readerLocale';
import {
  alertDirectionPhrase,
  alertTargetErrorCopy,
  parseAlertTargetPrice,
  PRICE_ALERT_DENOMINATION,
  type PriceAlertCondition,
} from '../components/coown/priceAlertAuthoring';

export interface UsePriceAlertFormResult {
  priceAlertVisible: boolean;
  alertTargetPrice: string;
  alertCondition: PriceAlertCondition;
  alertSubmitting: boolean;
  setAlertTargetPrice: React.Dispatch<React.SetStateAction<string>>;
  setAlertCondition: React.Dispatch<React.SetStateAction<PriceAlertCondition>>;
  openPriceAlert: () => void;
  closePriceAlert: () => void;
  /** Submit handler — validates input, creates the alert, and closes on success. */
  handleSubmit: () => Promise<void>;
}

/**
 * Owns the price-alert creation form state for the Co-Own asset detail
 * surface. Encapsulates visibility, target price, condition, submitting
 * flag, and the submit handler that calls the market API.
 *
 * What counts as a valid target lives in priceAlertAuthoring.ts, shared with the form, so the
 * live feedback under the field and this submit handler cannot drift into two different rules.
 */
export function usePriceAlertForm(assetId: string | undefined): UsePriceAlertFormResult {
  const { show } = useToast();
  const [priceAlertVisible, setPriceAlertVisible] = React.useState(false);
  const [alertTargetPrice, setAlertTargetPrice] = React.useState('');
  const [alertCondition, setAlertCondition] = React.useState<PriceAlertCondition>('above');
  const [alertSubmitting, setAlertSubmitting] = React.useState(false);

  const handleSubmit = React.useCallback(async () => {
    if (!assetId) return;
    // The same rule the field is applying live, with the same reader's conventions: what the sheet
    // accepted while typing has to be accepted on submit, or the form contradicts itself.
    const parsed = parseAlertTargetPrice(alertTargetPrice, { readerLocale: readerLocale() });
    if (!parsed.ok) {
      show(alertTargetErrorCopy(parsed.reason), 'error');
      return;
    }
    // The amount the reader wrote, in the minor units of the currency the alert is measured in. The
    // scale is that currency's, not a divisor typed here: the contract column is pence and the
    // evaluator compares a GBP mark, and both of those follow from the currency the authoring module
    // names as the denomination. Only the copy shown to the person needs major units.
    const targetScale = 10 ** currencyWriteConvention(PRICE_ALERT_DENOMINATION).fractionDigits;
    const targetMajor = parsed.minorUnits / targetScale;
    setAlertSubmitting(true);
    try {
      await createCoOwnPriceAlert(assetId, alertCondition, parsed.minorUnits);
      haptics.success();
      // The confirmation states the same number, in the same currency, the alert is stored and
      // evaluated in - grouped by the money module rather than a symbol pasted onto two decimals.
      show(
        `Price alert set: the price ${alertDirectionPhrase(alertCondition)} ${formatFiatAmount(targetMajor, PRICE_ALERT_DENOMINATION)}`,
        'success',
      );
      setPriceAlertVisible(false);
      setAlertTargetPrice('');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to create alert';
      show(message, 'error');
    } finally {
      setAlertSubmitting(false);
    }
  }, [assetId, alertTargetPrice, alertCondition, show]);

  const openPriceAlert = React.useCallback(() => setPriceAlertVisible(true), []);
  const closePriceAlert = React.useCallback(() => setPriceAlertVisible(false), []);

  return {
    priceAlertVisible,
    alertTargetPrice,
    alertCondition,
    alertSubmitting,
    setAlertTargetPrice,
    setAlertCondition,
    openPriceAlert,
    closePriceAlert,
    handleSubmit,
  };
}
