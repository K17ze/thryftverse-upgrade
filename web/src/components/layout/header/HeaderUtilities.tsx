'use client';

import { usePathname } from 'next/navigation';
import { useTransitionLink, useTransitionRouter } from '@/lib/transitions';
import { Button } from '@/components/ui/Button';
import { IconButton, type IconButtonProps } from '@/components/ui/IconButton';
import { AccountMenu } from '../AccountMenu';
import { CountBadge } from './CountBadge';
import { useLocale } from '@/lib/i18n';
import type { SignupAction } from '@/components/auth/SignupWall';

/** What this component hands IconButton for a navigating target. */
type NavigateProps = Pick<IconButtonProps, 'href' | 'onClick' | 'aria-current'>;

interface HeaderUtilitiesProps {
  unreadNotifs: number;
  unreadChats: number;
  bagTotal: number;
  hydrated: boolean;
  isGuest: boolean;
  requireAuth: (reason: SignupAction) => boolean;
  hasMobileNavigation: boolean;
}

/**
 * Header utilities — the four persistent account targets.
 *
 * These are destinations, not in-page actions, so they render as links on the
 * identical IconButton chrome (IconButton `href` is that contract). A button
 * that navigates costs a user four real things: no prefetch, so the next
 * navigation pays the full route cost; no middle-click or "open in new tab";
 * no crawler or sitemap discovery for the surface; and assistive technology is
 * told "button" where the honest name is "link". The tab bar and the
 * department rail already use link grammar — the header was the last place
 * that did not, and four departments (/bag, /notifications, /saved,
 * /moodboards) had no inbound link anywhere in the app because of it.
 *
 * The `requireAuth` gate stays exactly as it was for the gated targets: the
 * link is followed only when the gate passes, otherwise the click is prevented
 * and the signup wall answers. Modifier clicks are never intercepted, so
 * open-in-new-tab keeps working even for a gated target.
 */
export function HeaderUtilities({
  unreadNotifs,
  unreadChats,
  bagTotal,
  hydrated,
  isGuest,
  requireAuth,
  hasMobileNavigation,
}: HeaderUtilitiesProps) {
  const pathname = usePathname();
  const router = useTransitionRouter();
  const transitionLink = useTransitionLink();
  const { t } = useLocale();

  /** Link click: run the view-transition seam, and honour the auth gate. */
  const navigate = (href: string, gate?: SignupAction): NavigateProps => {
    // IconButton declares its prop surface on the button branch and casts
    // internally when `href` renders the anchor branch. The handler is
    // therefore typed for a button while the event it receives at runtime is
    // the anchor's click — the primitive's typing gap, not a runtime one.
    const onClick: IconButtonProps['onClick'] = (event) => {
      if (gate && !requireAuth(gate)) {
        event.preventDefault();
        return;
      }
      transitionLink(event as unknown as React.MouseEvent<HTMLAnchorElement>, href);
    };
    // "You are here" on a persistent nav target is the same signal the
    // department rail and tab bar give (WCAG 2.4.13 direction).
    const current = pathname === href || pathname.startsWith(`${href}/`);
    return { href, onClick, 'aria-current': current ? 'page' : undefined };
  };

  return (
    <div className="ml-auto flex shrink-0 items-center gap-0.5 md:ml-0">
      <IconButton
        name="search"
        aria-label={t('chrome.header.searchPlaceholder')}
        {...navigate('/search')}
        className="md:hidden"
      />
      <span className="relative inline-flex">
        <IconButton
          name="notifications"
          aria-label={`${t('chrome.header.notifications')}${
            unreadNotifs ? `, ${unreadNotifs} new` : ''
          }`}
          {...navigate('/notifications')}
        />
        {hydrated ? <CountBadge count={unreadNotifs} /> : null}
      </span>
      <span className="relative hidden md:inline-flex">
        <IconButton
          name="inbox"
          aria-label={`${t('chrome.header.inbox')}${
            unreadChats ? `, ${unreadChats} unread` : ''
          }`}
          {...navigate('/inbox', 'message_seller')}
        />
        {hydrated ? <CountBadge count={unreadChats} /> : null}
      </span>
      <span className="relative inline-flex">
        <IconButton
          name="cart"
          aria-label={`${t('chrome.header.bag')}${
            bagTotal ? `, ${bagTotal} items` : ''
          }`}
          {...navigate('/bag')}
        />
        {hydrated ? <CountBadge count={bagTotal} tone="neutral" /> : null}
      </span>

      {/* Create and account entry live on the mobile tab bar; the header
          keeps search + alerts + bag below md on ordinary routes (eBay
          top-nav grammar — three targets max). Immersive routes without
          the tab bar keep the account/sign-in target too — four. */}
      <Button
        variant="primary"
        size="sm"
        /* The most repeated action in the product creates a listing, and the
         * house draws that noun. A plus is what every app puts on every button;
         * this one knows what it makes. Same noun as the account menu's "List an
         * item" and the palette's "Sell now", so the action has one face. */
        icon="inventory"
        className="ml-2 max-md:hidden"
        onClick={() => {
          if (requireAuth('create_listing')) router.push('/sell');
        }}
      >
        {t('chrome.header.sellNow')}
      </Button>

      {isGuest ? (
        <>
          <span className={hasMobileNavigation ? 'hidden' : 'md:hidden'}>
            <IconButton name="profile" aria-label={t('chrome.tabs.signIn')} {...navigate('/auth')} />
          </span>
          <div className="ml-2 hidden md:block">
            <Button
              variant="outline"
              size="md"
              onClick={() => {
                router.push('/auth');
              }}
            >
              {t('chrome.tabs.signIn')}
            </Button>
          </div>
        </>
      ) : (
        <div className={hasMobileNavigation ? 'hidden md:block' : ''}>
          <AccountMenu />
        </div>
      )}
    </div>
  );
}
