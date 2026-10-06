'use client';

/**
 * /seller-hub/settings — shop controls the seller actually owns.
 *
 * Holiday mode follows the mobile PrivacySettings grammar: a labelled
 * switch, an optional return date (future-dated), an optional away
 * message, and the honest "what buyers see" line. Live mode reads/writes
 * the real /users/me/preferences contract; fixture mode persists the same
 * state on this device and projects it onto the fixture closet so demo
 * buy buttons genuinely pause — the flag is never a dead toggle.
 *
 * Seller standards render the real program metrics in live mode; demo
 * mode shows only what the fixture queue can truthfully compute
 * (ship time, shipped count) and marks the rest as not measured.
 */

import { SellerSectionNav } from '@/components/seller/SellerSectionNav';
import { StateGate } from '@/components/flagship/StateGate';
import {
  useFulfilmentCounts,
  useSellerProgramme,
  useSellerStandards,
  useShopAway,
} from '@/lib/hooks/seller-queries';
import { SellerSettingsSkeleton } from '@/components/seller/settings/SellerSettingsSkeleton';
import { HolidayModeSection } from '@/components/seller/settings/HolidayModeSection';
import { LiveStandardsSection } from '@/components/seller/settings/LiveStandardsSection';
import { DemoStandardsSection } from '@/components/seller/settings/DemoStandardsSection';

export default function SellerSettingsPage() {
  const counts = useFulfilmentCounts();
  const away = useShopAway();
  const standards = useSellerStandards();
  // The programme evaluation (tier, per-criterion progress, next-tier gaps).
  // Live-only — fixture mode can't evaluate it, so the standards metric
  // list stays the fallback until the wire lands.
  const programme = useSellerProgramme();

  return (
    <div className="mx-auto w-full max-w-page px-4 pb-16 pt-8 sm:px-6 md:pt-12 lg:max-w-shell">
      <h1 className="text-screen-title text-text-primary">Shop settings</h1>
      <SellerSectionNav toPost={counts.toPost} posted={counts.posted} />

      <StateGate
        domain="sellerHub"
        isLoading={away.isLoading}
        isError={away.isError}
        skeleton={<SellerSettingsSkeleton />}
        onRetry={() => void away.refetch()}
        copy={{
          error: "Couldn't load shop settings",
          errorRecovery: "We couldn't reach your preferences. Try again in a moment.",
        }}
      >
        <div className="lg:grid lg:grid-cols-2 lg:items-start lg:gap-16">
          {/* Holiday mode */}
          <HolidayModeSection />

          {/* Seller standards */}
          <section aria-label="Seller standards" className="mt-10 lg:mt-8">
            <h2 className="text-section-title font-semibold text-text-primary">Seller standards</h2>
            {standards.isLoading ? (
              <div role="status" className="mt-3 space-y-2" aria-busy aria-label="Loading seller standards">
                <div className="h-11 w-full animate-pulse rounded-sm bg-surface-alt" />
                <div className="h-11 w-full animate-pulse rounded-sm bg-surface-alt" />
              </div>
            ) : standards.isError ? (
              <p className="mt-3 text-body text-text-muted">
                Standards couldn&apos;t be loaded —{' '}
                <button
                  type="button"
                  onClick={() => void standards.refetch()}
                  className="pressable font-medium text-text-primary underline-offset-4 hover:underline"
                >
                  try again
                </button>
                .
              </p>
            ) : standards.data?.kind === 'live' ? (
              <LiveStandardsSection
                standards={standards.data.standards}
                programme={programme.data ?? null}
                programmeLoading={programme.isLoading}
              />
            ) : standards.data?.kind === 'demo' ? (
              <DemoStandardsSection standards={standards.data.standards} />
            ) : null}
          </section>
        </div>
      </StateGate>
    </div>
  );
}
