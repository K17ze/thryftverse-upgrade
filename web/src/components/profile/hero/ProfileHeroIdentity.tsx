'use client';

import Link from 'next/link';
import type { User } from '@/lib/contracts/domain';
import { Avatar } from '@/components/ui/Avatar';
import { Icon, type AppIconName } from '@/components/ui/Icon';
import { BioText } from './BioText';
import {
  formatMemberSince,
  memberSinceFor,
  verificationTierFor,
  VERIFICATION_BADGE,
} from '../profileViewModel';

/** Normalize a stored website into a safe external href. */
export function websiteHref(website: string): string {
  const trimmed = website.trim();
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

interface ProfileHeroIdentityProps {
  user: User;
  hasCoverBand: boolean;
  /** Owner only — the EditProfilePreview camera badge deep-linking to
   *  /profile/edit?focus=avatar. */
  editable?: boolean;
  children?: React.ReactNode;
}

export function ProfileHeroIdentity({
  user,
  hasCoverBand,
  editable = false,
  children,
}: ProfileHeroIdentityProps) {
  const memberSince = formatMemberSince(user.createdAt) ?? memberSinceFor(user.id);
  const verificationTier = verificationTierFor(user);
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
                <Icon name="location" size={13} />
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
      className={`flex items-start gap-4 sm:gap-6 lg:gap-10 ${
        hasCoverBand ? '-mt-12 lg:mt-0' : 'pt-6 lg:pt-8'
      }`}
    >
      {/* Avatar pair + edit badge share one wrapper — the badge positions
          off whichever size is visible (the hidden sibling carries no
          layout). */}
      <div className={`relative shrink-0 ${hasCoverBand ? 'lg:-mt-[75px]' : ''}`}>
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

      <div className={`min-w-0 flex-1 ${hasCoverBand ? 'lg:pt-5' : ''}`}>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
          <h1 className="text-item-title font-bold text-text-primary sm:text-screen-title lg:text-hero">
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
