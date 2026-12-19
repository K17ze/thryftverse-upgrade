import React from 'react';
import { CoOwnPositionCard } from '../coown';
import type { CoOwnPositionVM } from '../../services/coOwnPortfolio';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { formatDelta } from '../../utils/currency';
import { formatFullCount } from '../../utils/numberFormat';
import { ageSecondsFromTimestamp, formatQuoteAge } from '../../utils/quoteAge';
import { formatPositionStatus, type FormatFromFiat } from './portfolioViewModels';

export interface PortfolioPositionRowProps {
  item: CoOwnPositionVM;
  index: number;
  formatFromFiat: FormatFromFiat;
  onPress: (position: CoOwnPositionVM) => void;
  onBuyMore: (position: CoOwnPositionVM) => void;
  onSell: (position: CoOwnPositionVM) => void;
}

/**
 * Single position row — maps a CoOwnPositionVM onto the shared
 * CoOwnPositionCard (labels, quote age, status, mark, lockup).
 */
export function PortfolioPositionRow({
  item,
  index,
  formatFromFiat,
  onPress,
  onBuyMore,
  onSell,
}: PortfolioPositionRowProps) {
  const { t } = useAppTranslation('coOwn');
  // The backend returns the quote's timestamp, not its age. The age is derived in
  // one place so a row cannot report an age in a different unit than the card
  // beside it. No timestamp → no age line.
  const quoteAgeSeconds = ageSecondsFromTimestamp(item.saleProceedsAsOf);

  return (
    <CoOwnPositionCard
      positionId={item.assetId}
      imageUri={item.imageUrl}
      title={item.title}
      unitsOwned={item.unitsOwned}
      totalUnits={item.totalUnits}
      ownershipPct={item.ownershipPct}
      // Unpriced positions render "—" (the codebase's unknown-value mark),
      // never a fabricated £0.00.
      currentValueLabel={item.currentValueGbp != null ? formatFromFiat(item.currentValueGbp, 'GBP') : '—'}
      estimatedSaleProceedsLabel={item.estimatedSaleProceedsGbp === null
        ? t('money.position.noCurrentBids')
        : formatFromFiat(item.estimatedSaleProceedsGbp, 'GBP')}
      saleDepthLabel={item.estimatedSaleProceedsGbp === null
        ? undefined
        : t('money.position.bidDepthUnits', { count: item.saleDepthUnits })}
      partialLiquidityLabel={item.estimatedSaleProceedsGbp === null
        ? undefined
        : t('money.position.partialLiquidity', {
            count: item.unitsOwned,
            sellable: formatFullCount(item.saleDepthUnits),
          })}
      saleQuoteAgeLabel={quoteAgeSeconds == null
        ? undefined
        : t('money.position.quoteAgeLabel', { age: formatQuoteAge(quoteAgeSeconds, t) })}
      avgEntryLabel={formatFromFiat(item.avgEntryPriceGbp, 'GBP')}
      // The signed P&L goes through the shared delta grammar (utils/currency):
      // sign outside the digits, true minus, zero unsigned. The hand-rolled
      // '+'/'-' ternary this replaces signed zero as a gain and used an ASCII
      // hyphen for a loss. The numeric props carry the same signs to the card's
      // delta tone — one rule, one sign, one direction (theme/statusAccents).
      unrealizedLabel={item.unrealizedPnlGbp != null
        ? formatDelta(item.unrealizedPnlGbp, (magnitude) => formatFromFiat(magnitude, 'GBP'))
        : '—'
      }
      unrealizedPnl={item.unrealizedPnlGbp}
      realizedLabel={item.realizedPnlGbp != null && item.realizedPnlGbp !== 0
        ? formatDelta(item.realizedPnlGbp, (magnitude) => formatFromFiat(magnitude, 'GBP'))
        : undefined
      }
      realizedPnl={item.realizedPnlGbp}
      status={formatPositionStatus(item)}
      sellable={item.sellableUnits > 0}
      onPress={() => onPress(item)}
      onBuyMore={() => onBuyMore(item)}
      onSell={() => onSell(item)}
      index={index}
      positionState={item.positionState}
      settlementState={item.settlementState}
      mark={item.mark}
      markValueLabel={item.markedValueGbp != null ? formatFromFiat(item.markedValueGbp, 'GBP') : '—'}
      lockupEndDate={item.lockupEndDate ?? null}
    />
  );
}
