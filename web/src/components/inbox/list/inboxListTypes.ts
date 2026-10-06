export type Tab =
  | 'all'
  | 'buying'
  | 'selling'
  | 'requests'
  | 'unread'
  | 'groups'
  | 'muted'
  | 'archived';

export const TABS: Tab[] = [
  'all',
  'buying',
  'selling',
  'requests',
  'unread',
  'groups',
  'muted',
  'archived',
];

export const SECONDARY_TABS: Tab[] = ['unread', 'groups', 'muted', 'archived'];

export const SECONDARY_LABELS: Record<'unread' | 'groups' | 'muted' | 'archived', string> = {
  unread: 'Unread',
  groups: 'Groups',
  muted: 'Muted',
  archived: 'Archived',
};

/**
 * Inbox-adjacent surfaces that aren't list filters — offers live on their
 * own lifecycle surface (/offers), so the entry deep-links there rather
 * than posing as a conversation filter (Depop offers-in-inbox grammar:
 * the entry sits with the inbox's secondary affordances).
 */
export interface InboxSurfaceLink {
  key: string;
  label: string;
  href: string;
}

export const INBOX_SURFACE_LINKS: InboxSurfaceLink[] = [
  { key: 'offers', label: 'Offers', href: '/offers' },
];

export function isTab(value: string | null): value is Tab {
  return !!value && (TABS as string[]).includes(value);
}
