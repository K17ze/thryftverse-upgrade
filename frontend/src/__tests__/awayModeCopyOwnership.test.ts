/**
 * Away-mode copy ownership.
 *
 * What this guards, in the order the failure actually happened:
 *
 * 1. Every away-mode key any file in the app asks for must exist in a catalogue the call site can reach.
 *    Six tests were already failing and the usage gate listed 26 unresolvable calls before this was fixed; a
 *    seller opening the away-mode sheet was shown strings such as "holiday.sheet.title".
 * 2. The buyer-facing notice is rendered by four surfaces — the public seller profile, the item-detail purchase
 *    dock, the trust dossier beside it, and the seller's own preview of what buyers see. Each used to carry
 *    its own hand-typed English sentence. Now they read one group, so a preview cannot promise something the
 *    buyer never sees, and none of the four can show English in a locale that has translations. This file
 *    asserts the three committed surfaces. The fourth — components/myprofile/AwayModeSheet.tsx — is wired the
 *    same way in the working product but is not committed yet, so nothing here depends on it.
 * 3. The wording a buyer sees did not change. Those sentences are pinned here deliberately: rewording a
 *    buyer-facing away notice is a product decision, not a side effect of a copy refactor.
 *
 * The behaviour itself (a hard pause, a return date that expires at read time, already-sold orders still due)
 * is owned by backend/api/src/lib/sellerAway.ts and tested in the backend suite; this file is about who says
 * what, and whether the app can actually look it up.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');

const en = JSON.parse(read('../i18n/locales/en.json'));

// The surfaces a buyer actually reads, and the one hook that composes a buyer-facing notice
// for a surface (the make-offer composer states the counterparty's pause beside their name).
// These are the files this change moved onto the shared group, so the assertions below hold
// from the commit that made them.
const BUYER_SURFACES = [
  { file: '../components/userprofile/UserProfileHeader.tsx', label: 'the public seller profile banner' },
  { file: '../components/commerce/detail/CommerceActionDock.tsx', label: 'the item-detail purchase dock' },
  { file: '../components/commerce/detail/CommerceTrustDossier.tsx', label: 'the trust dossier row' },
  { file: '../hooks/offers/useMakeOfferSubmission.ts', label: 'the make-offer composer' },
];

const SURFACES = BUYER_SURFACES;

// Files that ask for owner-side away copy. They are not required to read the shared buyer group — a seller's
// own controls speak to the seller — but every key they ask for must exist.
const OWNER_CALLERS = [
  { file: '../components/myprofile/AwayModeBanner.tsx', label: 'the away banner on the owner profile' },
  { file: '../screens/MyProfileScreen.tsx', label: 'the owner profile screen' },
  { file: '../screens/PrivacySettingsScreen.tsx', label: 'the privacy settings screen' },
];

/** Comment text describes code; it is not copy a person reads. */
const withoutComments = (source: string) =>
  source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

/** Flattened leaf keys of one namespace, the way the app resolves them. */
const leaves = (node: unknown, prefix = ''): string[] =>
  Object.entries((node ?? {}) as Record<string, unknown>).flatMap(([key, value]) => {
    const full = prefix ? `${prefix}.${key}` : key;
    if (typeof value === 'string') return [full];
    if (value && typeof value === 'object') return leaves(value, full);
    return [];
  });

const commonKeys = new Set(leaves(en.common));
const myProfileKeys = new Set(leaves(en.myProfile));

const resolves = (key: string) => {
  if (key.startsWith('common:')) return commonKeys.has(key.slice('common:'.length));
  if (key.includes(':')) return false;
  return myProfileKeys.has(key);
};

const awayCallsIn = (source: string) =>
  [...withoutComments(source).matchAll(/(?:tt|t)\('(common:awayMode\.[a-zA-Z0-9_.]+|holiday\.[a-zA-Z0-9_.]+)'/g)]
    .map((match) => match[1]);

// The sentences buyers were shown before this copy moved into the catalogue, quoted from the files that used
// to hold them. If one of these changes, it changed on purpose.
const BUYER_WORDING = {
  'common:awayMode.shopOnHoliday': 'This shop is on holiday',
  'common:awayMode.awayDefaultMessage':
    'The seller is away right now. Listings are paused and will return when they are back.',
  'common:awayMode.backOn': 'Back {{date}}',
  'common:awayMode.dockBadge': 'Seller away',
  'common:awayMode.dockPausedWithDate': 'Listings are paused — back {{date}}',
  'common:awayMode.dockPausedNoDate': 'Listings are paused until the seller returns',
  'common:awayMode.dossierPausedWithDate': 'Seller away — back {{date}}',
  'common:awayMode.dossierPausedNoDate': 'Seller away — shop paused',
} as const;

const textOf = (key: string) => {
  const [namespace, ...rest] = key.split(':');
  const path = rest.join(':').split('.');
  let node: unknown = namespace === 'common' ? en.common : en[namespace];
  for (const part of path) node = (node as Record<string, unknown> | undefined)?.[part];
  return typeof node === 'string' ? node : undefined;
};

describe('away-mode copy ownership', () => {
  it('every away-mode key asked for anywhere in the app resolves in a reachable catalogue', () => {
    const asked = new Map<string, string[]>();
    for (const { file, label } of [...SURFACES, ...OWNER_CALLERS]) {
      for (const key of awayCallsIn(read(file))) {
        asked.set(key, [...(asked.get(key) ?? []), label]);
      }
    }
    const unresolvable = [...asked.entries()]
      .filter(([key]) => !resolves(key))
      .map(([key, where]) => `${key} asked for by ${[...new Set(where)].join(', ')}`);
    expect(unresolvable).toEqual([]);
    // A guard with nothing in it is not yet a guard: these files really do ask. These are the
    // buyer surfaces' own lookups plus the make-offer composer's, which is where this change
    // put them.
    expect(asked.size).toBeGreaterThanOrEqual(8);
  });

  it.each(BUYER_SURFACES)('$label reads the buyer notice from the shared group', ({ file }) => {
    const source = read(file);
    const calls = awayCallsIn(source);
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.every((key) => key.startsWith('common:awayMode.'))).toBe(true);
  });

  it('no surface still carries its own hand-written away sentence', () => {
    const handWritten = [
      'This shop is on holiday',
      'The seller is away right now.',
      'Listings are paused and will return when they are back.',
      'Listings are paused until the seller returns',
      'Listings are paused — back ',
      'Seller away — shop paused',
      'Seller away — back ',
    ];
    const offenders: string[] = [];
    for (const { file, label } of SURFACES) {
      const readable = withoutComments(read(file));
      for (const phrase of handWritten) {
        if (readable.includes(phrase)) offenders.push(`${label} still contains "${phrase}"`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('the buyer-facing wording is the wording buyers were already shown', () => {
    const drift = Object.entries(BUYER_WORDING)
      .map(([key, expected]) => {
        const actual = textOf(key);
        return actual === expected ? null : `${key} is ${JSON.stringify(actual)} instead of ${JSON.stringify(expected)}`;
      })
      .filter((line) => line !== null);
    expect(drift).toEqual([]);
  });

  it('the owner namespace no longer keeps a second copy of the buyer notice', () => {
    const duplicated = [...myProfileKeys].filter(
      (key) => key.startsWith('holiday.sheet.buyersPaused'),
    );
    expect(duplicated).toEqual([]);
  });

  it('the owner copy states what the pause actually does, because that is what the backend enforces', () => {
    const toggle = textOf('myProfile:holiday.sheet.toggleSubtitle');
    expect(typeof toggle).toBe('string');
    // backend/api/src/lib/sellerAway.ts: new purchase intent is rejected with 409 SELLER_AWAY, and a
    // declared return date expires the pause at read time. Going away does not excuse sold orders.
    expect(toggle).toMatch(/orders/i);
    expect(toggle).toMatch(/can't place new orders or send offers/i);
    expect(toggle).toMatch(/orders already sold are still due/i);

    const ended = textOf('myProfile:holiday.sheet.statusEnded');
    // The flag can outlive the published return date; the honest reading is that the shop is open again.
    expect(ended).toMatch(/live again/i);
    expect(ended).toMatch(/buyers can purchase as usual/i);
  });
});
