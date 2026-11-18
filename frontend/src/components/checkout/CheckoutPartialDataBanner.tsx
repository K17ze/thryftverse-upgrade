/**
 * CheckoutPartialDataBanner — partial-data inline prompt (§14). Quiet,
 * friendly — the checkout is still usable. Distinct from full error states.
 *
 * GAP-CMP-04: thin consumer of the shared AppInlineBanner ('inset', warning,
 * tabular figures for the money-adjacent copy, 'button' action). The compact
 * outlined action box — the checkout's own grammar — was transcribed into the
 * primitive unchanged; two container micro-normalizations (vertical padding,
 * hairline expression) are recorded in the primitive header. The glyph stays
 * supplied by CheckoutScreen through this component's public props, exactly as
 * before. React.memo is kept: this banner sits above a live checkout.
 */
import React from 'react';
import { Ionicons } from '@expo/vector-icons';
import { AppInlineBanner } from '../ui/AppInlineBanner';
import { useAppTranslation } from '../../i18n/useAppTranslation';

type IoniconName = React.ComponentProps<typeof Ionicons>['name'];

interface Props {
  icon: IoniconName;
  message: string;
  actionLabel: string;
  onAction: () => void;
}

function CheckoutPartialDataBannerBase({ icon, message, actionLabel, onAction }: Props) {
  const { t } = useAppTranslation('commerce');

  return (
    <AppInlineBanner
      placement="inset"
      severity="warning"
      icon={icon}
      iconSize="sm"
      message={message}
      numeric
      action={{
        label: actionLabel,
        onPress: onAction,
        kind: 'button',
        accessibilityHint: t('checkout.a11y.partialDataRetry'),
      }}
    />
  );
}

const CheckoutPartialDataBanner = React.memo(CheckoutPartialDataBannerBase);
CheckoutPartialDataBanner.displayName = 'CheckoutPartialDataBanner';
export { CheckoutPartialDataBanner };
