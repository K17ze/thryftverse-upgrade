'use client';

/**
 * Checkout state surfaces — the loading skeleton matching the two-column
 * layout, and the post-payment success screen (check, copyable order id,
 * two exits).
 */

import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { Skeleton } from '@/components/ui/Skeleton';
import { useToast } from '@/components/ui/Toast';
import { AnimatedCheck } from '@/components/ui/AnimatedCheck';
import { EmptyState } from '@/components/ui/EmptyState';
import { DISPATCH_SLA_DAYS } from '@/lib/commerce/dispatch';

export function CheckoutSkeleton() {
  return (
    <div role="status" className="mx-auto max-w-board px-4 py-8 sm:px-6" aria-busy aria-label="Loading checkout">
      <Skeleton className="h-8 w-36" />
      <div className="mt-6 grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="flex flex-col gap-8">
          {Array.from({ length: 2 }).map((_, s) => (
            <div key={s}>
              <Skeleton className="h-5 w-40" />
              <div className="mt-3 flex flex-col gap-3">
                {Array.from({ length: 2 }).map((_, i) => (
                  <div key={i} className="flex items-center gap-3">
                    <Skeleton className="h-5 w-5 rounded-full" />
                    <Skeleton className="h-10 w-10 rounded-md" />
                    <Skeleton className="h-4 flex-1" />
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
        {/* Order summary — seller parcels + flat fee ledger, as rendered */}
        <div>
          <Skeleton className="h-5 w-32" />
          <div className="mt-3 border-b border-border-subtle pb-4">
            <Skeleton className="h-3.5 w-40" />
            <div className="mt-2.5 flex flex-col gap-3">
              {Array.from({ length: 2 }).map((_, i) => (
                <div key={i} className="flex items-center gap-3">
                  <Skeleton className="h-15 w-12 rounded-md" />
                  <div className="flex-1">
                    <Skeleton className="h-4 w-3/4" />
                    <Skeleton className="mt-1.5 h-3 w-1/2" />
                  </div>
                  <Skeleton className="h-4 w-12" />
                </div>
              ))}
              <div className="flex justify-between">
                <Skeleton className="h-3 w-28" />
                <Skeleton className="h-3 w-10" />
              </div>
            </div>
          </div>
          <div className="mt-4 flex flex-col gap-2.5">
            {Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="flex justify-between">
                <Skeleton className="h-4 w-24" />
                <Skeleton className="h-4 w-14" />
              </div>
            ))}
            <div className="mt-1 flex justify-between border-t border-border-subtle pt-3">
              <Skeleton className="h-5 w-16" />
              <Skeleton className="h-6 w-20" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function CheckoutSuccess({ orderId }: { orderId: string }) {
  const router = useRouter();
  const { show } = useToast();

  const copyOrderId = async () => {
    try {
      await navigator.clipboard.writeText(orderId);
      show('Order number copied', 'success');
    } catch {
      show(orderId, 'info');
    }
  };

  return (
    <div className="mx-auto flex max-w-dialog flex-col items-center px-6 py-24 text-center" role="status">
      <AnimatedCheck size={64} className="rounded-full bg-success-subtle text-success-text" />
      <h1 className="mt-5 text-screen-title text-text-primary">Order placed</h1>
      <p className="mt-2 text-body text-text-secondary">
        Your payment was successful. The seller has been asked to dispatch within{' '}
        {DISPATCH_SLA_DAYS} days.
      </p>
      <button
        type="button"
        onClick={copyOrderId}
        aria-label={`Copy order number ${orderId}`}
        className="pressable mt-3 flex items-center gap-1.5 rounded-sm text-caption text-text-muted hover:text-text-secondary"
      >
        Order <span className="tnum font-semibold text-text-secondary">{orderId}</span>
        <Icon name="document" size={14} />
      </button>

      {/* What happens next — the mobile receipt's three-step promise:
          the live step leads, pending steps stay muted. */}
      <ol className="mt-8 flex w-full flex-col gap-3 border-t border-border-subtle pt-6 text-left">
        {[
          'The seller prepares and dispatches your item',
          'The carrier delivers to your address',
          'You confirm receipt and can leave a review',
        ].map((step, i) => (
          <li key={step} className="flex items-center gap-3">
            <span
              aria-hidden
              className={`h-2 w-2 shrink-0 rounded-full ${i === 0 ? 'bg-brand' : 'bg-border'}`}
            />
            <span
              className={`text-body ${i === 0 ? 'text-text-primary' : 'text-text-muted'}`}
            >
              {step}
            </span>
          </li>
        ))}
      </ol>

      <div className="mt-7 flex w-full flex-col gap-2">
        <Button variant="primary" size="lg" fullWidth onClick={() => router.push(`/orders/${orderId}`)}>
          View order
        </Button>
        <Button variant="outline" size="md" fullWidth onClick={() => router.push('/explore')}>
          Continue shopping
        </Button>
      </div>
    </div>
  );
}

export function CheckoutEmptyGate({
  resumeOrderId,
  itemId,
  orderLoadFailed,
  boundOrder,
  itemsLength,
  onRetryOrder,
  onViewOrder,
  onBrowseItems,
}: {
  resumeOrderId: string | null;
  itemId: string | null;
  orderLoadFailed: boolean;
  boundOrder?: { status: string } | null;
  itemsLength: number;
  onRetryOrder: () => void;
  onViewOrder: () => void;
  onBrowseItems: () => void;
}) {
  if (resumeOrderId && orderLoadFailed) {
    return (
      // Every gate state is the whole page — the title is the h1.
      <EmptyState
        icon="alert"
        titleAs="h1"
        title="Couldn't load this order"
        subtitle="Check your connection and try again — the order is safe."
        actionLabel="Try again"
        actionVariant="primary"
        onAction={onRetryOrder}
      />
    );
  }
  if (resumeOrderId && (!boundOrder || boundOrder.status !== 'created')) {
    return (
      <EmptyState
        icon="receipt"
        titleAs="h1"
        title="This order is no longer awaiting payment"
        subtitle="It may already be paid, cancelled, or have a payment in progress."
        actionLabel="View order"
        actionVariant="primary"
        onAction={onViewOrder}
      />
    );
  }
  if (itemsLength === 0) {
    return (
      <EmptyState
        icon="bag"
        titleAs="h1"
        title={
          resumeOrderId
            ? "This order's item is no longer listed"
            : itemId
              ? 'This item is no longer available'
              : 'Nothing to check out'
        }
        subtitle={
          resumeOrderId
            ? 'The order itself still exists — its page has the support path if you need it.'
            : itemId
              ? 'It may have sold while you were browsing.'
              : 'Add items to your bag first.'
        }
        actionLabel={resumeOrderId ? 'Back to order' : 'Browse items'}
        actionVariant="primary"
        onAction={resumeOrderId ? onViewOrder : onBrowseItems}
      />
    );
  }
  return null;
}

