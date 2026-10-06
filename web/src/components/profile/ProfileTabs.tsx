'use client';

/**
 * ProfileTabs — sticky underline tab rail (Items | Sold | Reviews | …).
 * Thin wrapper over the shared ui/Tabs primitive: the strip sticks under
 * the header on an opaque canvas + hairline, tabs toggle local state (buttons, no
 * history/hash pollution) or navigate (href → route links) — one grammar
 * for both.
 *
 * Condensed identity (mobile's collapsed profile header): when the hero
 * scrolls out, the rail re-surfaces avatar + name + the profile's
 * primary action inline with the tabs — one sticky band, so the rail
 * height and every dependent sticky offset stay unchanged. Hidden by
 * default; callers drive `identityVisible` off useHeroScrolledOut.
 */

import type { User } from '@/lib/contracts/domain';
import { CollapsibleChrome } from '@/components/layout/CollapsibleChrome';
import { Avatar } from '@/components/ui/Avatar';
import { Icon } from '@/components/ui/Icon';
import { Tabs, type TabItem } from '@/components/ui/Tabs';

export interface ProfileRailIdentity {
  user: User;
  /** The profile's primary action — Follow on public profiles, Edit on
   *  the owner's. Kept to one control: the rail's job is section
   *  navigation, identity is context. */
  action?: React.ReactNode;
}

interface ProfileTabsProps<T extends string> {
  tabs: TabItem<T>[];
  active: T;
  onChange?: (tab: T) => void;
  /** Accessible label for the tablist/nav landmark. */
  ariaLabel?: string;
  /** Tab↔tabpanel pairing base — the caller's useId() when it renders a
   *  role="tabpanel" region (see ui/Tabs). */
  idBase?: string;
  /** Compact identity the rail re-surfaces once the hero has scrolled
   *  out — pair with useHeroScrolledOut so it never duplicates the hero
   *  while it's still on screen. */
  identity?: ProfileRailIdentity;
  identityVisible?: boolean;
}

export function ProfileTabs<T extends string>({
  tabs,
  active,
  onChange,
  ariaLabel = 'Sections',
  idBase,
  identity,
  identityVisible = false,
}: ProfileTabsProps<T>) {
  // max-w + visibility collapse keeps the identity mounted but removes it
  // from layout, the a11y tree and the tab order while the hero is up —
  // visibility transitions discretely with the width/opacity fade.
  // lg:hidden: at desktop the sticky identity rail already carries the
  // member persistently — a condensed strip would duplicate it.
  const hiddenCls = 'invisible max-w-0 pl-0 opacity-0 sm:pl-0';
  const shownCls = 'visible max-w-55 pl-4 opacity-100 sm:pl-6';

  return (
    // Pinned under the masthead; retreats on committed scroll-down and
    // returns on scroll-up (shared chrome grammar — CollapsibleChrome).
    <CollapsibleChrome className="sticky top-14 z-elevated border-b border-border-subtle bg-background md:top-18">
      <div className="flex items-center">
        {identity ? (
          <div
            aria-hidden={!identityVisible}
            className={`flex shrink-0 items-center gap-2 overflow-hidden transition-[max-width,opacity,visibility] duration-200 lg:hidden ${
              identityVisible ? shownCls : hiddenCls
            }`}
          >
            <Avatar
              src={identity.user.avatar}
              name={identity.user.displayName ?? identity.user.username}
              size={24}
            />
            <span className="clamp-1 whitespace-nowrap text-body-emphasis text-text-primary">
              {identity.user.displayName?.trim() || `@${identity.user.username}`}
            </span>
            {identity.user.isVerified ? (
              <Icon
                name="verified"
                size={14}
                className="shrink-0 text-commerce-trust"
              />
            ) : null}
          </div>
        ) : null}

        <div className="min-w-0 flex-1">
          <Tabs
            tabs={tabs}
            active={active}
            onChange={onChange}
            ariaLabel={ariaLabel}
            idBase={idBase}
            hairline={false}
            railClassName="px-1 sm:px-3"
          />
        </div>

        {identity?.action ? (
          <div
            aria-hidden={!identityVisible}
            className={`flex shrink-0 items-center overflow-hidden transition-[max-width,opacity,visibility] duration-200 lg:hidden ${
              identityVisible
                ? 'visible max-w-50 pr-4 opacity-100 sm:pr-6'
                : 'invisible max-w-0 pr-0 opacity-0 sm:pr-0'
            }`}
          >
            {identity.action}
          </div>
        ) : null}
      </div>
    </CollapsibleChrome>
  );
}
