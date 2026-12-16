import React from 'react';
import { useToast } from '../context/ToastContext';
import { useStore } from '../store/useStore';
import { useAppTranslation } from '../i18n/useAppTranslation';

/**
 * The resolved outcome of a bid whose session died mid-action, presented
 * once over the authenticated shell.
 *
 * The store's login action resolves the unresolved intent through the
 * lookup-by-key idempotency path (services/bidIntentStore) and raises the
 * proven outcome here; this consumer turns it into one quiet toast and
 * clears the flag. S1 delivery — the outcome is information, not a
 * celebration; an unprovable lookup never raises a notice (the record
 * retires on its TTL and the auction's own bid state is the truth).
 *
 * Mounted app-level (next to BrowserPreviewNotice) so it survives the
 * navigator remount a fresh sign-in causes — the notice must outlive the
 * transition that produced it.
 */
export function BidIntentOutcomeNotice() {
  const notice = useStore((s) => s.bidIntentOutcomeNotice);
  const clear = useStore((s) => s.clearBidIntentOutcomeNotice);
  const { show } = useToast();
  const { t } = useAppTranslation('auth');

  React.useEffect(() => {
    if (!notice) return;
    show(
      notice.outcome === 'placed'
        ? t('signIn.bidIntentPlaced', { title: notice.auctionTitle })
        : t('signIn.bidIntentNotPlaced', { title: notice.auctionTitle }),
      'info'
    );
    clear();
  }, [notice, show, clear, t]);

  return null;
}