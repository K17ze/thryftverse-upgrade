'use client';

import { useState } from 'react';
import { useToast } from '@/components/ui/Toast';
import { parseApiError } from '@/lib/api/http';
import { DATA_MODE } from '@/lib/api/client';
import {
  useCreatePromotion,
  useFulfilmentCounts,
  usePromotionAction,
  useSellerPromotions,
  useShopBoost,
  useShopBoostMutation,
} from '@/lib/hooks/seller-queries';
import { useMyListings } from '@/lib/hooks/queries';

export function useSellerPromotionsWorkflow() {
  const counts = useFulfilmentCounts();
  const { show } = useToast();
  const promotions = useSellerPromotions();
  const action = usePromotionAction();
  const create = useCreatePromotion();
  const myListings = useMyListings();
  const [confirmEnd, setConfirmEnd] = useState<string | null>(null);
  const [composerOpen, setComposerOpen] = useState(false);

  const runAction = (promotionId: string, verb: 'pause' | 'resume' | 'end') => {
    action.mutate(
      { promotionId, action: verb },
      {
        onSuccess: () =>
          show(
            verb === 'pause'
              ? 'Promotion paused'
              : verb === 'resume'
                ? 'Promotion running again'
                : 'Promotion ended',
            'success',
          ),
        onError: () => show('Could not update the promotion — try again', 'error'),
      },
    );
  };

  const handleCreate = (input: { listingId: string; dailyBudgetGbp: number; durationDays: 7 | 14 | 30 }) => {
    create.mutate(input, {
      onSuccess: () => {
        show(
          DATA_MODE === 'live'
            ? 'Promotion running — your listing enters Sponsored placements'
            : 'Demo promotion added — session-local, no spend',
          'success',
        );
        setComposerOpen(false);
      },
      onError: (e) =>
        show(
          e instanceof Error ? e.message : 'Could not create the promotion — try again',
          'error',
        ),
    });
  };

  const rows = promotions.data ?? [];

  // Boost shop — the whole-shop toggle. Live errors carry the backend's
  // own copy (402 balance / 409 already-on surface verbatim).
  const shopBoost = useShopBoost();
  const shopBoostMutation = useShopBoostMutation();
  const liveListingsCount = (myListings.data ?? []).filter(
    (l) => !l.isSold && (l.status === 'active' || l.status == null),
  ).length;

  const handleShopBoostEnable = (perListingDailyBudgetGbp: number) => {
    shopBoostMutation.mutate(
      { action: 'enable', perListingDailyBudgetGbp },
      {
        onSuccess: () =>
          show(
            DATA_MODE === 'live'
              ? 'Boost shop on — every live listing is sponsored'
              : 'Demo boost on — session-local, no spend',
            'success',
          ),
        onError: (e) =>
          // parseApiError surfaces the backend's own copy — a 402 reads
          // the balance message, not a bare status code.
          show(
            parseApiError(e, 'Could not turn on Boost shop — try again').message,
            'error',
          ),
      },
    );
  };

  const handleShopBoostEnd = () => {
    shopBoostMutation.mutate(
      { action: 'end' },
      {
        onSuccess: () => show('Boost shop off — boosted listings left Sponsored placements', 'success'),
        onError: () => show('Could not turn off Boost shop — try again', 'error'),
      },
    );
  };

  return {
    counts,
    promotions,
    action,
    create,
    myListings,
    confirmEnd,
    setConfirmEnd,
    composerOpen,
    setComposerOpen,
    runAction,
    handleCreate,
    rows,
    liveMode: DATA_MODE === 'live',
    shopBoost: shopBoost.data,
    shopBoostPending: shopBoostMutation.isPending,
    liveListingsCount,
    handleShopBoostEnable,
    handleShopBoostEnd,
  };
}
