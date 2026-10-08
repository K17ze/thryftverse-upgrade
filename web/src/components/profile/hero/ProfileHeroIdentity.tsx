'use client';

import Link from 'next/link';
import type { User } from '@/lib/contracts/domain';
import type { SellerTrustSummary } from '@/lib/api/services/sellers';
import { Avatar } from '@/components/ui/Avatar';
import { Icon, type AppIconName } from '@/components/ui/Icon';
import { BioText } from './BioText';
import {
  formatMemberSince,
  memberSinceFor,
  verificationTierFor,
  VERIFICATION_BADGE,
  type ProfileVerificationTier,
} from '../profileViewModel';

/** Normalize a stored website into a safe external href. */
export function websiteHref(website: string): string {
  const trimmed = website.trim();
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

/** Evidence-backed standards badges (GET /sellers/:id `badges`) — slug →
 *  the same display grammar the fixture `user.badges` labels already use. */
const TRUST_BADGE: Record<string, { label: string; icon: AppIconName }> = {
  topSeller: { label: 'Top Seller', icon: 'shieldCheck' },
  fastShipper: { label: 'Fast Shipper', icon: 'zap' },
  responsive: { label: 'Responsive', icon: 'chat' },
};

/** Seller-trust tier vocabulary is the same scale (email → id → seller),
 *  resolved server-side from active evidence rows. */
const TRUST_TIER: Record<string, ProfileVerificationTier> = {
  email: 'email',
  id: 'id',
  seller: 'seller',
};

interface ProfileHeroIdentityProps {
  user: User;
  hasCoverBand: boolean;
  /** Owner only — the EditProfilePreview camera badge deep-linking to
   *  /profile/edit?focus=avatar. */
  editable?: boolean;
  /** Live seller-trust summary — the authoritative tier + response/dispatch
   *  evidence (native UserProfileScreen trust line). Null/absent in fixture
   *  mode, where user.badges stays the seeded truth. */
  sellerTrust?: SellerTrustSummary | null;
  children?: React.ReactNode;
}

export function ProfileHeroIdentity({
  user,
  hasCoverBand,
  editable = false,
  sellerTrust,
  children,
}: ProfileHeroIdentityProps) {
  const memberSince =
    formatMemberSince(user.createdAt) ??
    formatMemberSince(sellerTrust?.memberSince) ??
    memberSinceFor(user.id);
  // The trust summary's tier is evidence-derived server-side (fail-closed);
  // the user-contract flags are the fallback when the read hasn't landed.
  const verificationTier =
    (sellerTrust?.verificationTier ? TRUST_TIER[sellerTrust.verificationTier] : undefined) ??
    verificationTierFor(user);
  const displayName = user.displayName?.trim() || null;

  // Trust signals — the verification tier + seller badges read as one
  // inline meta line (Depop grammar) instead of pill chrome next to the
  // name. Icons keep the tone their badge variant carried.
  const trustSignals: { key: string; icon?: AppIconName; iconClass?: string; label: string }[] = [
    ...(verificationTier
      ? [
          {
            key: 'tier',
            icon: VERIFICATION_BADGE[verificationTier].icon,
            iconClass:
              VERIFICATION_BADGE[verificationTier].variant === 'success'
                ? 'text-success-text'
                : 'text-text-primary',
            label: VERIFICATION_BADGE[verificationTier].label,
          },
        ]
      : []),
    ...user.badges.map((b) => ({
      key: `badge-${b}`,
      icon: b === 'Top Seller' ? ('shieldCheck' as AppIconName) : undefined,
      iconClass: 'text-commerce-trust',
      label: b,
    })),
    // Evidence slugs the profile aggregate doesn't project — dedupe on the
    // rendered label so 'Top Seller' never double-badges a seller already
    // carrying it from the user row.
    ...(sellerTrust?.badges ?? [])
      .map((slug) => TRUST_BADGE[slug])
      .filter(
        (b): b is { label: string; icon: AppIconName } =>
          b != null && !user.badges.includes(b.label),
      )
      .map((b) => ({
        key: `trust-badge-${b.label}`,
        icon: b.icon,
        iconClass: 'text-commerce-trust',
        label: b.label,
      })),
  ];

  // Response/dispatch evidence — the native trust row ("Replies in 1h ·
  // Dispatches same day"). Each label is null until real evidence exists,
  // so a segment that never lands never leaves a stray "·".
  const trustMetaSegments: { key: string; label: string }[] = [
    ...(sellerTrust?.responseTimeLabel
      ? [{ key: 'replies', label: `Replies ${sellerTrust.responseTimeLabel}` }]
      : []),
    ...(sellerTrust?.dispatchTimeLabel
      ? [{ key: 'dispatch', label: sellerTrust.dispatchTimeLabel }]
      : []),
  ];

  // Meta line — dot-separated segments; a segment that never lands never
  // leaves a stray "·" leading the line.
  const location = user.location?.trim();
  const metaSegments: { key: string; node: React.ReactNode }[] = [
    ...(location
      ? [
          {
            key: 'loc',
            node: (
              <>
                <Icon name="location" size={14} />
                {location}
              </>
            ),
          },
        ]
      : []),
    ...(user.lastSeen
      ? [{ key: 'seen', node: <>Active {user.lastSeen}</> }]
      : []),
    ...(memberSince
      ? [{ key: 'joined', node: <>Joined {memberSince}</> }]
      : []),
  ];

  return (
    <div
      className={`flex items-start gap-4 sm:gap-6 lg:flex-col lg:gap-5 ${
        hasCoverBand ? '-mt-12 lg:mt-0' : 'pt-6 lg:pt-8'
      }`}
    >
      {/* Avatar pair + edit badge share one wrapper — the badge positions
          off whichever size is visible (the hidden sibling carries no
          layout). The lg cover overlap lives on the rail element in
          ProfileHero, so the sticky box top is what pins. */}
      <div className="relative shrink-0">
        <Avatar
          src={user.avatar}
          name={user.username}
          size={96}
          className={`lg:hidden ${hasCoverBand ? 'ring-4 ring-background' : 'ring-1 ring-border'}`}
        />
        {/* Desktop avatar — IG's ~150px identity anchor. Duplicated (not
            CSS-scaled) so the image srcset resolves at the real size. */}
        <span className="hidden lg:block" aria-hidden="true">
          <Avatar
            src={user.avatar}
            name={user.username}
            size={150}
            className={hasCoverBand ? 'ring-4 ring-background' : 'ring-1 ring-border'}
          />
        </span>
        {editable ? (
          <Link
            href="/profile/edit?focus=avatar"
            aria-label="Edit profile photo"
            className="pressable absolute -bottom-1 -right-1 flex h-11 w-11 items-center justify-center rounded-full"
          >
            {/* Contained chip — the badge sits on the media seam, so the
                outline reads against both the avatar and the canvas. */}
            <span className="flex h-7 w-7 items-center justify-center rounded-full border border-border bg-surface text-text-primary">
              <Icon name="camera" size={14} />
            </span>
          </Link>
        ) : null}
      </div>

      {/* lg: the rail is a vertical stack — the text column fills the
          280px rail width; spacing comes from the column gap, not the
          old row alignment padding. */}
      <div className="min-w-0 flex-1 lg:w-full">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
          <h1 className="text-item-title font-bold text-text-primary sm:text-screen-title lg:text-screen-title">
            {displayName ?? user.username}
          </h1>
          {user.isVerified ? (
            <Icon
              name="verified"
              filled
              size={18}
              className="text-commerce-trust"
              aria-label="Verified member"
            />
          ) : null}
        </div>

        {/* Secondary handle — only when a display name owns the
            headline (native ProfileHero grammar). */}
        {displayName ? (
          <p className="mt-0.5 text-body text-text-secondary">@{user.username}</p>
        ) : null}

        {trustSignals.length > 0 ? (
          <p className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-meta text-text-secondary">
            {trustSignals.map((s, i) => (
              <span key={s.key} className="flex items-center gap-1">
                {i > 0 ? <span aria-hidden>·</span> : null}
                {s.icon ? <Icon name={s.icon} size={14} className={s.iconClass} /> : null}
                {s.label}
              </span>
            ))}
          </p>
        ) : null}

        {user.bio ? <BioText bio={user.bio} /> : null}

        {trustMetaSegments.length > 0 ? (
          <p className="mt-1.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-meta text-text-secondary">
            {trustMetaSegments.map((s, i) => (
              <span key={s.key} className="flex items-center gap-1.5">
                {i > 0 ? <span aria-hidden>·</span> : null}
                {s.label}
              </span>
            ))}
          </p>
        ) : null}

        {metaSegments.length > 0 ? (
          <p className="mt-1.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-meta text-text-muted">
            {metaSegments.map((s, i) => (
              <span key={s.key} className="flex items-center gap-1.5">
                {i > 0 ? <span aria-hidden>·</span> : null}
                {s.node}
              </span>
            ))}
          </p>
        ) : null}

        {user.website ? (
          <p className="mt-1 flex items-center gap-1.5 text-meta">
            <Icon name="link" size={12} className="text-text-muted" />
            <a
              href={websiteHref(user.website)}
              target="_blank"
              rel="noopener noreferrer"
              className="clamp-1 font-medium text-text-secondary hover:text-text-primary hover:underline"
            >
              {user.website.replace(/^https?:\/\//i, '')}
            </a>
          </p>
        ) : null}

        {children}
      </div>
    </div>
  );
}
