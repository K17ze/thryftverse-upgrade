'use client';

/**
 * ProfileHero — shared identity block for own and public profiles.
 * Flat canvas, cover with legibility scrims, 96px seam avatar (mobile's
 * 96–128pt contract), name + verified + trust badges, linkified bio with
 * see-more truncation, website + context meta, flat-typography stats strip,
 * and the action row per variant.
 */

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import type { Listing, User } from '@/lib/contracts/domain';
import type { SellerTrustSummary } from '@/lib/api/services/sellers';
import { useToast } from '@/components/ui/Toast';
import { useSignupWall } from '@/components/auth/SignupWall';
import { useCreateConversation } from '@/lib/hooks/queries';
import { closetMosaicCells, CLOSET_MOSAIC_MIN } from '@/components/closet/ClosetMediaMosaic';
import { ViewportSticky } from '@/components/layout/ViewportSticky';
import { SharePassportSheet } from './SharePassportSheet';
import { ProfileCoverBand } from './hero/ProfileCoverBand';
import { ProfileHeroIdentity } from './hero/ProfileHeroIdentity';
import { ProfileStatsStrip, type ProfileStatKey } from './hero/ProfileStatsStrip';
import { ProfileHeroActions, type ProfileViewerState } from './hero/ProfileHeroActions';

export type { ProfileStatKey } from './hero/ProfileStatsStrip';
export type { ProfileViewerState } from './hero/ProfileHeroActions';
export { BioText, bioSegments } from './hero/BioText';
export { Stat, StatPress } from './hero/ProfileStatsStrip';
export { websiteHref } from './hero/ProfileHeroIdentity';

interface ProfileHeroProps {
  user: User;
  /** Live listing count wins over the fixture's cached listingCount. */
  listingCount?: number;
  /** Active (for-sale) count — when provided the lead stat reads "for sale"
   *  instead of the generic "items". */
  forSaleCount?: number;
  /** Sold count — rendered as its own stat when provided (0 included). */
  soldCount?: number;
  variant: 'self' | 'public';
  /** Stat seams that land on profile content (mobile FRESH-06): items/sold
   *  select the shop segment, reviews selects the reviews tab. Absent =
   *  plain text. */
  onStatPress?: (stat: ProfileStatKey) => void;
  /** The member's listings — when no authored cover photo exists and the
   *  closet carries enough usable stills, the cover band composes a media
   *  mosaic of real listing covers instead of staying empty. */
  closetMedia?: Listing[];
  /** Viewer relationship state — public variant only; lands on the
   *  options menu when provided. */
  viewer?: ProfileViewerState;
  /** Live seller-trust summary (GET /sellers/:id) — authoritative tier,
   *  response/dispatch labels, evidence badges. Public variant only. */
  sellerTrust?: SellerTrustSummary | null;
  /** Right-pane content — banners, featured strip, tab rail and panels.
   *  At lg the hero recomposes into the desktop two-pane grammar
   *  (sticky identity rail beside the content column); below lg the
   *  same nodes stack in the original single-column order. */
  children?: React.ReactNode;
  /** Extra content pinned under the identity rail (the owner's
   *  marketplace rail-nav). Renders inside the rail, so callers gate
   *  it per breakpoint — the owner keeps its in-flow tile row below
   *  lg and shows the nav list only where the rail exists. */
  railNav?: React.ReactNode;
  shopNavigation?: React.ReactNode;
  /** Scroll-out measure for the condensed tab identity — applied to the
   *  identity block, whose bottom edge is the same scroll point the
   *  whole hero used to mark (cover + identity are contiguous). At lg
   *  the rail is sticky, so the signal naturally stays quiet. */
  identityRef?: (node: HTMLDivElement | null) => void;
}

export function ProfileHero({
  user,
  listingCount,
  forSaleCount,
  soldCount,
  variant,
  onStatPress,
  closetMedia,
  viewer,
  sellerTrust,
  children,
  railNav,
  shopNavigation,
  identityRef,
}: ProfileHeroProps) {
  const router = useRouter();
  const { show } = useToast();
  const { requireAuth, wall } = useSignupWall();
  const createConversation = useCreateConversation();
  // Share opens the passport sheet (mobile SharePassportModal parity) —
  // the card preview carries the identity, the sheet carries the actions.
  const [shareOpen, setShareOpen] = useState(false);

  const hasCoverMedia = Boolean(user.coverPhoto || user.coverVideo);
  const showMosaic = !hasCoverMedia && closetMosaicCells(closetMedia ?? []).length >= CLOSET_MOSAIC_MIN;
  const hasCoverBand = hasCoverMedia || showMosaic;

  // Privacy gate — a private profile withholds its social counts from
  // non-followers (the aggregate zeroes them and flags canViewSocialContent
  // false). A withheld count is unknown, not zero: the stats strip renders
  // the muted dash (the native ProfileHero's grammar) and never a factual
  // "0 followers".
  const socialCountsWithheld = viewer?.canViewSocialContent === false;

  /** Instagram parity — Message creates the DM when none exists and
   *  deep-links straight into the thread, never just the inbox list. */
  const messageUser = async () => {
    if (!requireAuth('message_seller')) return;
    try {
      const conversation = await createConversation.mutateAsync({
        memberIds: [user.id],
      });
      router.push(`/inbox/${conversation.id}`);
    } catch {
      show('Could not open the conversation', 'error');
    }
  };

  const shareProfile = () => setShareOpen(true);

  return (
    <section aria-label={`@${user.username} profile`}>
      <ProfileCoverBand
        user={user}
        closetMedia={closetMedia}
        listingCount={listingCount}
        editable={variant === 'self'}
      />

      {/* Two-pane recompose at lg (Vinted/Grailed profile grammar): the
          identity stack becomes a sticky 280px rail and the caller's
          content — banners, featured strip, tab rail, panels — fills
          the content column. Below lg the grid collapses and the same
          nodes stack in the original mobile order. */}
      <div className="lg:grid lg:grid-cols-[280px_minmax(0,1fr)] lg:gap-x-10 lg:px-6">
        {/* Identity rail — sticky at lg. The cover overlap (-mt-18.75)
            lives on the rail, not the avatar, so the rail's own box top
            is what pins at top-26: once stuck, the avatar still clears
            the 72px site header instead of sliding under it. */}
        <ViewportSticky
          top={104}
          elementRef={identityRef}
          className={`px-4 sm:px-6 lg:self-start lg:px-0 ${
            hasCoverBand ? 'lg:-mt-18.75' : ''
          }`}
        >
          <ProfileHeroIdentity
            user={user}
            hasCoverBand={hasCoverBand}
            editable={variant === 'self'}
            sellerTrust={variant === 'public' ? sellerTrust : undefined}
          >
            <ProfileStatsStrip
              user={user}
              listingCount={listingCount}
              forSaleCount={forSaleCount}
              soldCount={soldCount}
              onStatPress={onStatPress}
              socialCountsWithheld={socialCountsWithheld}
            />

            <ProfileHeroActions
              user={user}
              variant={variant}
              viewer={viewer}
              isMessagingPending={createConversation.isPending}
              onMessageUser={() => void messageUser()}
              onShareProfile={shareProfile}
            />
          </ProfileHeroIdentity>
          {shopNavigation ? <div className="hidden lg:block">{shopNavigation}</div> : null}
          {railNav}
        </ViewportSticky>

        {children ? <div className="min-w-0">{children}</div> : null}
      </div>

      {wall}

      <SharePassportSheet
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        user={user}
        soldCount={soldCount}
      />
    </section>
  );
}
