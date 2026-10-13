'use client';

/**
 * /seller-hub/storefront — the seller's shop-front editor orchestrator.
 *
 * Orchestrated with domain components (<400 LOC standard):
 *  - StorefrontStatusBanner
 *  - StorefrontBoardSection
 *  - StorefrontFeaturedRail
 *  - StorefrontRollbackSheet
 *  - SellerSectionNav
 *  - useStorefrontWorkflow
 */

import { useMemo } from 'react';
import { SellerSectionNav } from '@/components/seller/SellerSectionNav';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { StateGate } from '@/components/flagship/StateGate';
import { Icon } from '@/components/ui/Icon';
import { DATA_MODE } from '@/lib/api/client';
import type { Listing } from '@/lib/contracts/domain';
import { StorefrontSkeleton } from '@/components/seller/storefront/StorefrontPrimitives';
import { StorefrontStatusBanner } from '@/components/seller/storefront/StorefrontStatusBanner';
import { StorefrontBoardSection } from '@/components/seller/storefront/StorefrontBoardSection';
import { StorefrontFeaturedRail } from '@/components/seller/storefront/StorefrontFeaturedRail';
import { StorefrontPreviewAside } from '@/components/seller/storefront/StorefrontPreviewAside';
import { StorefrontRollbackSheet } from '@/components/seller/storefront/StorefrontRollbackSheet';
import { useStorefrontWorkflow } from '@/components/seller/storefront/useStorefrontWorkflow';
import { StorefrontSaveError } from '@/lib/hooks/seller-queries';
import { parseApiError } from '@/lib/api/http';

export default function StorefrontEditorPage() {
  const workflow = useStorefrontWorkflow();

  const {
    router,
    user,
    isGuest,
    sessionLoading,
    counts,
    storefront,
    listings,
    featured,
    save,
    statusAction,
    sf,
    announcement,
    setAnnouncement,
    shipping,
    setShipping,
    returnsPolicy,
    setReturnsPolicy,
    additional,
    setAdditional,
    picked,
    featureable,
    dirty,
    busy,
    canPublish,
    canSave,
    pinsKnown,
    outcomeUnknown,
    checkingResult,
    checkResult,
    togglePick,
    onSave,
    runStatus,
    status,
    statusCopy,
    confirmRollback,
    setConfirmRollback,
  } = workflow;

  // The preview rail resolves picked ids against the full inventory — a
  // pinned item stays previewable even once it stops being featureable.
  const previewFeatured = useMemo(
    () =>
      picked
        .map((id) => (listings.data ?? []).find((l) => l.id === id))
        .filter((l): l is Listing => Boolean(l)),
    [picked, listings.data],
  );

  return (
    <div className="mx-auto w-full max-w-page px-4 pb-16 pt-8 sm:px-6 md:pt-12 lg:max-w-shell">
      <h1 className="text-screen-title text-text-primary">Storefront</h1>
      <SellerSectionNav toPost={counts.toPost} posted={counts.posted} />

      <StateGate
        domain="sellerHub"
        isLoading={sessionLoading || storefront.isLoading}
        isError={!isGuest && (storefront.isError || !sf)}
        skeleton={<StorefrontSkeleton />}
        onRetry={() => void storefront.refetch()}
        copy={{
          error: "Couldn't load your storefront",
          errorRecovery: "We couldn't reach your shop details. Try again in a moment.",
        }}
      >
        {isGuest ? (
        <div className="mt-8">
          <EmptyState
            icon="bag"
            title="Sign in to edit your storefront"
            subtitle="Your announcement, policies and pinned items live on your seller account."
            actionLabel="Sign in"
            onAction={() => router.push('/auth')}
          />
        </div>
        ) : sf ? (
        <>
        {/* Editor + live preview — at lg the form column stays fluid and
            the preview pins to a 360px sticky aside (the sell flow's
            feed-preview grammar). */}
        <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start lg:gap-12 xl:gap-16">
        <div>
          <StorefrontStatusBanner
            sf={sf}
            status={status}
            statusCopy={statusCopy}
            busy={busy || outcomeUnknown}
            canPublish={canPublish}
            isPublishing={statusAction.isPending}
            dirty={dirty}
            pinsKnown={pinsKnown}
            onStatusAction={runStatus}
            onRequestRollback={() => setConfirmRollback(true)}
          />

          <StorefrontBoardSection
            announcement={announcement}
            onAnnouncementChange={setAnnouncement}
            shipping={shipping}
            onShippingChange={setShipping}
            returnsPolicy={returnsPolicy}
            onReturnsPolicyChange={setReturnsPolicy}
            additional={additional}
            onAdditionalChange={setAdditional}
            busy={busy}
          />

          <StorefrontFeaturedRail
            picked={picked}
            featureable={featureable}
            isLoadingListings={listings.isLoading || featured.isLoading}
            isError={listings.isError || featured.isError}
            pinsKnown={pinsKnown}
            onRetry={() => { void listings.refetch(); void featured.refetch(); }}
            busy={busy || outcomeUnknown}
            onTogglePick={togglePick}
          />

          <div className="mt-10 flex flex-wrap items-center justify-between gap-3 border-t border-border-subtle pt-5">
            <p className="flex items-start gap-1.5 text-meta text-text-muted">
              <Icon name="info" size={14} className="mt-px shrink-0" />
              {DATA_MODE === 'live'
                ? status === 'published' ? 'Saving updates your published announcement, policies and featured items.' : 'Save your changes to your account, then publish when ready.'
                : 'Demo mode — saved on this device; nothing is published to a live shop.'}
            </p>
            <div className="flex items-center gap-2">
              {user?.username ? (
                <Button
                  variant="quiet"
                  size="sm"
                  icon="forward"
                  onClick={() => router.push(`/u/${user.username}`)}
                >
                  View shop
                </Button>
              ) : null}
              <Button
                variant="primary"
                size="sm"
                disabled={!canSave || busy}
                onClick={onSave}
              >
                {save.isPending ? 'Saving…' : 'Save changes'}
              </Button>
            </div>
          </div>
          {save.isError ? (
            <p role="alert" className={`mt-2 text-caption ${outcomeUnknown ? 'text-warning-text' : 'text-danger-text'}`}>
              {save.error instanceof StorefrontSaveError ? save.error.message : parseApiError(save.error, 'Could not save your storefront').message}
            </p>
          ) : null}
          {statusAction.isError ? <p role="alert" className={`mt-2 text-caption ${outcomeUnknown ? 'text-warning-text' : 'text-danger-text'}`}>
            {outcomeUnknown ? 'Publication result is unconfirmed. Check the saved result before trying again.' : parseApiError(statusAction.error, 'Could not update publication').message}
          </p> : null}
          {outcomeUnknown ? <Button variant="outline" size="sm" className="mt-3" disabled={busy} onClick={() => void checkResult()}>
            {checkingResult ? 'Checking…' : 'Check saved result'}
          </Button> : null}
        </div>
        <StorefrontPreviewAside
          username={user?.username ?? null}
          avatar={user?.avatar ?? null}
          status={status}
          announcement={announcement}
          shipping={shipping}
          returnsPolicy={returnsPolicy}
          additional={additional}
          featured={previewFeatured}
          missingFeaturedCount={picked.length - previewFeatured.length}
          pinsKnown={pinsKnown}
        />
        </div>
        </>
        ) : null}
      </StateGate>

      <StorefrontRollbackSheet
        open={confirmRollback}
        busy={busy}
        onClose={() => setConfirmRollback(false)}
        onConfirm={() => runStatus('rollback')}
      />
    </div>
  );
}
