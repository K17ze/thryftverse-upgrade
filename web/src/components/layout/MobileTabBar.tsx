'use client';

/**
 * Mobile tab bar — 1:1 port of TabNavigator: 5 slots, center Create
 * action button, labels visible, opaque canvas + top hairline, badges.
 * Rendered below md; content scrolls behind it.
 */

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useTransitionLink, useTransitionRouter } from '@/lib/transitions';
import { Icon } from '@/components/ui/Icon';
import { Avatar } from '@/components/ui/Avatar';
import { useSessionIdentity } from '@/lib/session/SessionProvider';
import { useSignupWall, type SignupAction } from '@/components/auth/SignupWall';
import { useUnreadConversationCount } from '@/lib/hooks/queries';
import { useLocale } from '@/lib/i18n';
import type { AppIconName } from '@/components/ui/Icon';

/** chrome.tabs.* keys — resolved via useLocale().t at render. */
type TabKey = 'home' | 'explore' | 'inbox' | 'profile' | 'signIn';

const TABS: { href: string; labelKey: TabKey; icon: AppIconName }[] = [
  { href: '/', labelKey: 'home', icon: 'home' },
  { href: '/explore', labelKey: 'explore', icon: 'explore' },
];

export function MobileTabBar() {
  const pathname = usePathname();
  const router = useTransitionRouter();
  const transitionLink = useTransitionLink();
  const { t } = useLocale();
  const { user, isGuest } = useSessionIdentity();
  const { requireAuth, wall } = useSignupWall();
  // The badge is a `select` on the shared conversations query — same key
  // the header pill and inbox rows observe, so this subscription costs
  // no extra fetch/poll and re-renders only when the count moves.
  const { data: unreadCount } = useUnreadConversationCount();
  const unread = unreadCount ?? 0;
  // Message requests aren't message unread — pending requests count
  // separately; the mute + request-resolution + hydration accounting all
  // lives inside the count hook so the badge agrees with the inbox rows.

  const item = (
    href: string,
    label: string,
    content: React.ReactNode,
    active: boolean,
    /** Account-bound destinations pass their wall action — a guest tap
     *  raises the signup wall instead of navigating. */
    gate?: SignupAction,
  ) => (
    <Link
      key={href}
      href={href}
      aria-current={active ? 'page' : undefined}
      // The visible label IS the name (WCAG 2.4.4). The unread count used to
      // be folded into a composed aria-label while its badge was
      // aria-hidden — visible chrome the accessible name contradicted, which
      // axe reports as label-content-name-mismatch. The badge carries its own
      // label now, exactly like the unread markers in an inbox row.
      onClick={(e) => {
        if (gate && !requireAuth(gate)) {
          e.preventDefault();
          return;
        }
        transitionLink(e, href);
      }}
      className={`pressable flex min-h-11 flex-1 flex-col items-center justify-center gap-1 ${
        active ? 'text-text-primary' : 'text-text-muted'
      }`}
    >
      {content}
      <span className="text-meta leading-none">{label}</span>
    </Link>
  );

  const isActive = (href: string) => (href === '/' ? pathname === '/' : pathname.startsWith(href));

  return (
    <>
    <nav
      className="fixed inset-x-0 bottom-0 z-sticky border-t border-border-subtle bg-header md:hidden"
      aria-label={t('chrome.aria.primaryNav')}
      style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
    >
      <div className="flex h-17 items-stretch">
        {TABS.map((tab) =>
          item(
            tab.href,
            t(`chrome.tabs.${tab.labelKey}`),
            <Icon name={tab.icon} filled={isActive(tab.href)} size={24} />,
            isActive(tab.href),
          ),
        )}

        {/* Create — center action, not a destination. Mirrors the native
            + tab opening CreatorStudio: web lands on the /create picker
            (look | poster | sell an item). */}
        <div className="flex flex-1 items-center justify-center">
          <button
            type="button"
            aria-label={t('chrome.tabs.createAria')}
            onClick={() => {
              if (requireAuth('create_content')) router.push('/create');
            }}
            className="pressable flex h-13 w-13 items-center justify-center"
          >
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-brand text-text-inverse">
              <Icon name="plus" size={24} />
            </span>
          </button>
        </div>

        {item(
          '/inbox',
          t('chrome.tabs.inbox'),
          <span className="relative">
            <Icon name="inbox" filled={isActive('/inbox')} size={24} />
            {/* Unread badge (charter §35.6): a single unread thread is a
                bare dot — no numeral chrome; multiple unread is the
                18px full-radius count pill capped at "99+". The marker is
                labelled the same way an inbox row labels its unread marker,
                so the count reaches assistive tech as part of the tab's own
                name instead of a label written over the visible text. */}
            {unread === 1 ? (
              <span
                className="absolute -right-1 -top-0.5 h-2 w-2 rounded-full border border-surface bg-danger"
                role="img"
                aria-label="Unread"
              />
            ) : unread > 1 ? (
              <span
                className="absolute -right-2 -top-1.5 flex h-4.5 min-w-4.5 items-center justify-center rounded-full border border-surface bg-danger px-1 text-micro font-bold text-scrim-text-primary"
                role="img"
                aria-label={`${unread > 99 ? '99+' : unread} unread`}
              >
                {unread > 99 ? '99+' : unread}
              </span>
            ) : null}
          </span>,
          isActive('/inbox'),
          'message_seller',
        )}

        {item(
          isGuest ? '/auth' : '/profile',
          isGuest ? t('chrome.tabs.signIn') : t('chrome.tabs.profile'),
          isGuest ? (
            <Icon name="profile" filled={isActive('/auth')} size={24} />
          ) : (
            <span className={`rounded-full ${isActive('/profile') ? 'ring-2 ring-text-primary' : ''}`}>
              <Avatar src={user?.avatar} name={user?.username} size={27} />
            </span>
          ),
          isGuest ? isActive('/auth') : isActive('/profile'),
        )}
      </div>
    </nav>
    {wall}
    </>
  );
}
