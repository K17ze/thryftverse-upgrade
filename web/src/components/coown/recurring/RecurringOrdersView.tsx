'use client';

/**
 * /co-own/recurring — scheduled buys (recurring orders). Port of the
 * mobile CoOwnRecurringScreen onto the department grammar: editorial
 * header + CoOwnNav, searchable market-picker composer, flat hairline
 * schedule ledger with two-tap cancel.
 *
 * Live-only account feature: fixture mode renders the honest notice
 * (there is no fixture ledger to show), guests hit the sign-in wall.
 * Orders and mutations go through React Query so the list always
 * reflects server truth after a write.
 */

import { useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CoOwnNav } from '@/components/coown/CoOwnNav';
import { EmptyState } from '@/components/ui/EmptyState';
import { Notice } from '@/components/ui/Notice';
import { Skeleton } from '@/components/ui/Skeleton';
import { useToast } from '@/components/ui/Toast';
import { DATA_MODE } from '@/lib/api/client';
import {
  cancelCoOwnRecurringOrder,
  createCoOwnRecurringOrder,
  fetchCoOwnRecurringOrders,
  type CoOwnRecurringOrder,
} from '@/lib/api/services/coown';
import { useCoOwnAssets } from '@/lib/hooks/coown-queries';
import { useSession } from '@/lib/session/SessionProvider';
import type { CoOwnAsset } from '@/lib/contracts/coown';
import { ScheduleComposer, type ScheduleInput } from './ScheduleComposer';
import { ScheduleRow, SCHEDULE_GRID } from './ScheduleRow';

const ORDERS_KEY = ['coown', 'recurring-orders'] as const;
// Stable empty reference — `data ?? []` would mint a new array every
// render while the catalogue loads, churning the composer's effects.
const NO_ASSETS: CoOwnAsset[] = [];

export function RecurringOrdersView() {
  const router = useRouter();
  const { show } = useToast();
  const { isGuest, sessionLoading } = useSession();
  const queryClient = useQueryClient();
  const live = DATA_MODE === 'live';

  const assetsQ = useCoOwnAssets();
  const ordersQ = useQuery({
    queryKey: ORDERS_KEY,
    queryFn: ({ signal }) => fetchCoOwnRecurringOrders(signal),
    enabled: live && !sessionLoading && !isGuest,
  });

  const createMutation = useMutation({
    mutationFn: (input: ScheduleInput) => createCoOwnRecurringOrder(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ORDERS_KEY });
      show('Recurring order scheduled', 'success');
    },
    onError: (cause) =>
      show(cause instanceof Error ? cause.message : 'Could not schedule order', 'error'),
  });

  const cancelMutation = useMutation({
    mutationFn: (id: string) => cancelCoOwnRecurringOrder(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ORDERS_KEY });
      show('Schedule cancelled', 'success');
    },
    onError: (cause) =>
      show(cause instanceof Error ? cause.message : 'Could not cancel schedule', 'error'),
  });

  const assetById = useMemo(
    () => new Map((assetsQ.data ?? []).map((a) => [a.id, a])),
    [assetsQ.data],
  );

  // Active schedules soonest-first; cancelled history trails, newest first.
  const orders = useMemo(() => {
    const list = [...(ordersQ.data ?? [])];
    return list.sort((a, b) => {
      if (a.active !== b.active) return a.active ? -1 : 1;
      return a.active
        ? a.nextExecutionAt.localeCompare(b.nextExecutionAt)
        : b.createdAt.localeCompare(a.createdAt);
    });
  }, [ordersQ.data]);

  // ── Gates ──

  if (!live) {
    return (
      <div className="mx-auto w-full max-w-page px-4 py-8 sm:px-6">
        <EmptyState
          icon="repeat"
          title="Recurring orders need the live backend"
          subtitle="Scheduled buys are real standing orders against the market — they're enabled in live data mode, not in this fixture build."
          actionLabel="Back to Co-Own"
          onAction={() => router.push('/co-own')}
        />
      </div>
    );
  }

  // Guests hit the wall as soon as the session resolves — the asset
  // catalogue and order ledger are member reads, no reason to wait on
  // them for a sign-in prompt.
  const bootLoading =
    sessionLoading || (!isGuest && (assetsQ.isPending || ordersQ.isPending));

  if (bootLoading) {
    return (
      <div className="mx-auto w-full max-w-board px-4 pb-20 pt-8 sm:px-6 md:pt-10 lg:max-w-shell">
        <Skeleton className="h-9 w-64" />
        <Skeleton className="mt-3 h-4 w-80 max-w-full" />
        <div className="mt-10 space-y-4" aria-hidden="true">
          <Skeleton className="h-11 w-full" />
          <div className="grid gap-4 sm:grid-cols-2">
            <Skeleton className="h-11" />
            <Skeleton className="h-11" />
          </div>
          <Skeleton className="h-11 w-56" />
          <Skeleton className="h-11 w-36" />
        </div>
        <div className="mt-12 space-y-1.5" aria-hidden="true">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-14" />
          ))}
        </div>
      </div>
    );
  }

  if (isGuest) {
    return (
      <div className="mx-auto w-full max-w-board px-4 pb-20 pt-8 sm:px-6 md:pt-10 lg:max-w-shell">
        <EmptyState
          icon="repeat"
          title="Sign in to manage schedules"
          subtitle="Recurring orders are tied to your Co-Own account and balance."
          actionLabel="Sign in"
          onAction={() => router.push('/auth')}
        />
      </div>
    );
  }

  if (ordersQ.isError && !ordersQ.data) {
    return (
      <div className="mx-auto w-full max-w-page px-4 py-8 sm:px-6">
        <EmptyState
          icon="repeat"
          title="Schedules unavailable"
          subtitle="We couldn't load your recurring orders. Check your connection and try again."
          actionLabel="Retry"
          onAction={() => {
            void ordersQ.refetch();
            void assetsQ.refetch();
          }}
        />
      </div>
    );
  }

  // ── Content ──

  return (
    <div className="mx-auto w-full max-w-board px-4 pb-20 pt-8 sm:px-6 md:pt-10 lg:max-w-shell">
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div>
          <h1 className="text-editorial-display text-text-primary">Recurring orders</h1>
          <p className="mt-2 text-meta text-text-secondary">
            Scheduled buys across your Co-Own markets
          </p>
        </div>
        <CoOwnNav />
      </header>

      {ordersQ.isError ? (
        <Notice
          tone="warning"
          icon="alert"
          className="mt-6"
          action={
            <button
              type="button"
              onClick={() => void ordersQ.refetch()}
              className="pressable text-body font-semibold text-text-primary underline-offset-4 hover:underline"
            >
              Retry
            </button>
          }
        >
          Couldn’t refresh your schedules — showing the last loaded list.
        </Notice>
      ) : null}

      <ScheduleComposer
        assets={assetsQ.data ?? NO_ASSETS}
        assetsLoading={assetsQ.isPending}
        busy={createMutation.isPending}
        onSubmit={async (input) => {
          try {
            await createMutation.mutateAsync(input);
          } catch {
            // onError already toasted — the form stays put for a retry.
          }
        }}
      />

      <section className="mt-12" aria-labelledby="schedules-heading">
        <div className="flex items-baseline justify-between gap-4">
          <h2
            id="schedules-heading"
            className="text-section-title font-semibold text-text-primary"
          >
            Your schedules
          </h2>
          {orders.length > 0 ? (
            <p className="text-meta text-text-muted tnum">
              {orders.length} {orders.length === 1 ? 'schedule' : 'schedules'}
            </p>
          ) : null}
        </div>

        {orders.length === 0 ? (
          <div className="mt-4 border-t border-border-subtle">
            <EmptyState
              compact
              icon="repeat"
              title="No schedules yet"
              subtitle="Schedule a recurring buy above — each run executes at its next date when the market and your balance allow."
            />
          </div>
        ) : (
          <>
            <div
              aria-hidden="true"
              className={`mt-4 hidden gap-4 border-b border-border-subtle px-1 pb-2 text-label tracking-label text-text-muted md:grid ${SCHEDULE_GRID}`}
            >
              <span>Market</span>
              <span>Next run</span>
              <span>Runs</span>
              <span className="text-right">Status</span>
            </div>
            <ul className="divide-y divide-border-subtle md:border-b md:border-border-subtle">
              {orders.map((order: CoOwnRecurringOrder) => (
                <ScheduleRow
                  key={order.id}
                  order={order}
                  asset={assetById.get(order.assetId)}
                  cancelling={
                    cancelMutation.isPending && cancelMutation.variables === order.id
                  }
                  onCancel={async (id) => {
                    try {
                      await cancelMutation.mutateAsync(id);
                    } catch {
                      // onError already toasted.
                    }
                  }}
                />
              ))}
            </ul>
          </>
        )}
      </section>
    </div>
  );
}
