'use client';

/**
 * /pulse — vertical short-form commerce feed. Full-bleed media cards in
 * a snap-scroll column: live auctions, fresh drops and price drops —
 * composed from GET /auctions + GET /listings in live mode, from the
 * bundled dataset (plus authored creator posts) in fixture mode.
 * Media is images — honest modes only, no fabricated video chrome.
 */

import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { DATA_MODE } from '@/lib/api/client';
import { buildPulseFeed, buildPulseFeedLive } from '@/components/pulse/pulseModel';
import { PulseFeed } from '@/components/pulse/PulseFeed';
import { PulseFeedSkeleton } from '@/components/pulse/PulseFeedSkeleton';
import { StateGate } from '@/components/flagship/StateGate';

const tick = (ms = 320) => new Promise((r) => setTimeout(r, ms));

function usePulseFeed() {
  return useQuery({
    queryKey: ['pulse-feed', DATA_MODE],
    queryFn: async ({ signal }) => {
      if (DATA_MODE === 'live') return buildPulseFeedLive(Date.now(), signal);
      await tick();
      return buildPulseFeed();
    },
    staleTime: 60_000,
  });
}

export default function PulsePage() {
  const router = useRouter();
  const { data: cards, isLoading, isError, isFetching, refetch } = usePulseFeed();
  const feed = cards ?? [];

  // Last-good wins over the error panel: a failed refetch keeps the
  // populated feed on screen (FRESH-02) — the gate's error state is only
  // entered on a no-content failure.
  return (
    <>
    <h1 className="sr-only">Pulse</h1>
    <StateGate
      domain="listings"
      isLoading={isLoading}
      isError={isError && feed.length === 0}
      isEmpty={feed.length === 0}
      stale={isError && feed.length > 0}
      skeleton={<PulseFeedSkeleton />}
      onRetry={() => void refetch()}
      retryPending={isFetching}
      copy={{
        error: "Couldn't load Pulse",
        errorRecovery: 'Check your connection and try again.',
        empty: 'Live auctions and new listings appear here.',
        stale: "Couldn't refresh Pulse. Showing the last loaded feed.",
        offline: 'Reconnect to load the latest posts.',
      }}
      emptyAction={{ label: 'Browse all', onClick: () => router.push('/explore') }}
    >
      <PulseFeed cards={feed} />
    </StateGate>
    </>
  );
}
