'use client';

import { useTransitionRouter } from '@/lib/transitions';
import { Button } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { AccountMenu } from '../AccountMenu';
import { CountBadge } from './CountBadge';
import { useLocale } from '@/lib/i18n';
import type { SignupAction } from '@/components/auth/SignupWall';

interface HeaderUtilitiesProps {
  unreadNotifs: number;
  unreadChats: number;
  bagTotal: number;
  hydrated: boolean;
  isGuest: boolean;
  requireAuth: (reason: SignupAction) => boolean;
  hasMobileNavigation: boolean;
}

export function HeaderUtilities({
  unreadNotifs,
  unreadChats,
  bagTotal,
  hydrated,
  isGuest,
  requireAuth,
  hasMobileNavigation,
}: HeaderUtilitiesProps) {
  const router = useTransitionRouter();
  const { t } = useLocale();

  return (
    <div className="ml-auto flex shrink-0 items-center gap-0.5 md:ml-0">
      <IconButton
        name="search"
        aria-label={t('chrome.header.searchPlaceholder')}
        onClick={() => router.push('/search')}
        className="md:hidden"
      />
      <span className="relative inline-flex">
        <IconButton
          name="notifications"
          aria-label={`${t('chrome.header.notifications')}${
            unreadNotifs ? `, ${unreadNotifs} new` : ''
          }`}
          onClick={() => router.push('/notifications')}
        />
        {hydrated ? <CountBadge count={unreadNotifs} /> : null}
      </span>
      <span className="relative hidden md:inline-flex">
        <IconButton
          name="inbox"
          aria-label={`${t('chrome.header.inbox')}${
            unreadChats ? `, ${unreadChats} unread` : ''
          }`}
          onClick={() => {
            if (requireAuth('message_seller')) router.push('/inbox');
          }}
        />
        {hydrated ? <CountBadge count={unreadChats} /> : null}
      </span>
      <span className="relative inline-flex">
        <IconButton
          name="cart"
          aria-label={`${t('chrome.header.bag')}${
            bagTotal ? `, ${bagTotal} items` : ''
          }`}
          onClick={() => router.push('/bag')}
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
        icon="plus"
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
            <IconButton
              name="profile"
              aria-label={t('chrome.tabs.signIn')}
              onClick={() => router.push('/auth')}
            />
          </span>
          <div className="ml-2 hidden md:block">
            <Button
              variant="secondary"
              size="md"
              onClick={() => router.push('/auth')}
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
