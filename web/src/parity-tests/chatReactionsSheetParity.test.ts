/**
 * chatReactionsSheetParity.test.ts — Item C: the who-reacted sheet (native
 * commit 776c819c). Before this wave the web chat had reaction chips with
 * counts but no way to see WHO reacted — the group-thread half of the
 * reaction grammar was missing entirely.
 *
 * Pinned here — the native's rules, rule for rule:
 *   1. GROUP threads only — in a 1:1 the reactor is always the
 *      counterparty, so the names sheet would be ceremony; the trigger is
 *      gated on the thread kind at the row/host level.
 *   2. The trigger is the chips' long-press (web: contextmenu — right-
 *      click desktop, touch long-press mobile) mirrored as a reachable
 *      named action (web: the actions-menu item); the press itself stays
 *      the reaction toggle.
 *   3. Names resolve from the conversation's OWN record (participant
 *      profiles) — never a fetch, so there is no loading state to invent.
 *   4. An unnameable reactor gets the family's honest identity word and
 *      is still enumerated — the count is the reactor set's length, so
 *      the sheet never claims more people than it names.
 *   5. No user ids anywhere in the sheet's output.
 *   6. The wire carries userIds end-to-end: the mapper keeps them, and
 *      the realtime handler treats userIds as the source of truth (the
 *      native's stale-userIds fix — a who-view built on a derived count
 *      would name the wrong people).
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import {
  reactorRosterFor,
  reactorRowAriaLabel,
} from '@/components/inbox/bubble/reactionRoster';

const read = (rel: string) =>
  readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf-8');

const NATIVE_SHEET = read('../../../frontend/src/components/chat/MessageReactionsSheet.tsx');
const NATIVE_ITEM = read('../../../frontend/src/components/chat/ChatMessageItem.tsx');
const NATIVE_BUBBLE = read('../../../frontend/src/components/chat/MessageBubble.tsx');
// The native's userIds source-of-truth fix lives in the client's realtime
// message merge (commit 776c819c: the handler bumped count/reactedByMe but
// left userIds stale on add-to-existing and remove).
const NATIVE_REALTIME = read('../../../frontend/src/hooks/chat/useConversationMessages.ts');
const WEB_ROSTER = read('../components/inbox/bubble/reactionRoster.ts');
const WEB_SHEET = read('../components/inbox/MessageReactionsSheet.tsx');
const WEB_CHIPS = read('../components/inbox/bubble/MessageReactionChips.tsx');
const WEB_STREAM = read('../components/inbox/panel/StreamRow.tsx');
const WEB_PANEL = read('../components/inbox/ChatPanel.tsx');
const WEB_MENU = read('../components/inbox/bubble/MessageActionsMenu.tsx');
const WEB_WRAPPER = read('../components/inbox/panel/ChatActionMenuWrapper.tsx');
const WEB_MAPPER = read('../lib/api/mappers.ts');
const WEB_REALTIME = read('../lib/hooks/chat-realtime.ts');

const profiles = [
  { id: 'u1', username: 'marie', displayName: 'Marie' },
  { id: 'u2', username: 'jon' },
  { id: 'u3', username: '', displayName: '' },
];

describe('the roster is honest about who it can name', () => {
  it('the viewer is "You", named reactors carry the record name', () => {
    const rows = reactorRosterFor(
      [{ emoji: '❤️', userIds: ['u1', 'me', 'u2'], count: 3 }],
      { viewerId: 'me', profiles },
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]!.names).toEqual(['Marie', 'You', 'jon']);
    expect(rows[0]!.count).toBe(3);
  });

  it('a username-only reactor falls back to the username, then the identity word', () => {
    const rows = reactorRosterFor(
      [{ emoji: '🔥', userIds: ['u2', 'u3', 'stranger'], count: 3 }],
      { viewerId: 'me', profiles },
    );
    // u2 has no displayName — the username; u3's name fields are empty —
    // the honest identity word; 'stranger' is not in the record at all.
    expect(rows[0]!.names).toEqual(['jon', 'Member', 'Member']);
  });

  it('the count is the enumerated set — it never claims more people than are named', () => {
    // A payload whose wire count disagrees with the reactor set: the
    // sheet states the names it actually has.
    const rows = reactorRosterFor(
      [{ emoji: '👍', userIds: ['u1'], count: 9 }],
      { viewerId: 'me', profiles },
    );
    expect(rows[0]!.count).toBe(1);
    expect(rows[0]!.names).toHaveLength(1);
    // An empty reactor set enumerates nobody and claims nobody.
    const empty = reactorRosterFor([{ emoji: '👍', userIds: [], count: 4 }], {
      viewerId: 'me',
      profiles,
    });
    expect(empty[0]!.count).toBe(0);
    expect(empty[0]!.names).toEqual([]);
  });

  it('no user ids appear anywhere in the output', () => {
    const rows = reactorRosterFor(
      [{ emoji: '❤️', userIds: ['u1', 'u2', 'u3', 'me'], count: 4 }],
      { viewerId: 'me', profiles },
    );
    const rendered = JSON.stringify(rows);
    for (const id of ['u1', 'u2', 'u3', 'me']) {
      expect(rendered).not.toContain(`"${id}"`);
    }
    expect(rows[0]!.names).toEqual(['Marie', 'jon', 'Member', 'You']);
  });

  it('no reactions means no rows; the a11y label is the native sentence', () => {
    expect(reactorRosterFor([], { viewerId: 'me', profiles })).toEqual([]);
    expect(reactorRosterFor(null, { viewerId: 'me', profiles })).toEqual([]);
    expect(
      reactorRowAriaLabel({ emoji: '❤️', count: 2, names: ['Marie', 'You'] }),
    ).toBe('Marie, You reacted with ❤️');
  });

  it('the roster module is pure — no fetch, no loading state to invent', () => {
    // The native's contract: names come from the conversation's own
    // record, never a fetch. The web module imports only types — no
    // network call, no query hook, nothing to load.
    expect(WEB_ROSTER).not.toMatch(/fetchJson|useQuery|useEffect|import \w+ from/);
  });
});

describe('group-only trigger — the native gating, ported', () => {
  it('the native gates the sheet on isGroup at the item level', () => {
    expect(NATIVE_ITEM).toMatch(/isGroup && onReactionDetails/);
    // The chip long-press + the named a11y action mirror.
    expect(NATIVE_BUBBLE).toMatch(/onLongPress=\{onReactionDetails\}/);
    expect(NATIVE_BUBBLE).toMatch(/name: 'showReactors'/);
  });

  it('the web row gates the handler on isGroup — 1:1 threads never offer it', () => {
    expect(WEB_STREAM).toMatch(/isGroup \? onReactionDetails : undefined/);
    // The panel host gates the same way.
    expect(WEB_PANEL).toMatch(/workflow\.isGroup \? openReactionDetails : undefined/);
  });

  it('the chips carry the long-press (contextmenu) — press stays the toggle', () => {
    expect(WEB_CHIPS).toMatch(/onContextMenu=/);
    expect(WEB_CHIPS).toMatch(/e\.stopPropagation\(\)/);
    // The click handler is untouched — the press remains the toggle.
    expect(WEB_CHIPS).toMatch(/onClick=\{\(\) => onToggleReaction\(m, r\.emoji\)\}/);
  });

  it('the a11y mirror is the actions-menu item, wired only with reactions', () => {
    expect(WEB_MENU).toMatch(/See who reacted/);
    expect(WEB_WRAPPER).toMatch(/onReactionDetails/);
    expect(WEB_WRAPPER).toMatch(/menuMessage\.reactions\?\.length \?\? 0\) > 0/);
  });

  it('the sheet resolves the live message — a deleted one closes it', () => {
    // The native's pattern: store the id, resolve from the live list.
    expect(NATIVE_SHEET).toMatch(/reactionsSheetMessage|visible=/);
    expect(WEB_PANEL).toMatch(/workflow\.messages\.find\(\(m\) => m\.id === reactionsMessageId\)/);
    expect(WEB_PANEL).toMatch(/open=\{Boolean\(reactionsSheetMessage\?\.reactions\?\.length\)\}/);
  });
});

describe('the wire carries userIds end-to-end', () => {
  it('the web mapper keeps userIds and derives the count from the set', () => {
    expect(WEB_MAPPER).toMatch(/userIds: r\.userIds/);
    expect(WEB_MAPPER).toMatch(/count: r\.userIds\.length/);
  });

  it('the realtime handler treats userIds as the source of truth', () => {
    // The native's fix: add-to-existing and remove maintain the set; a
    // derived count alone would name the wrong people.
    expect(WEB_REALTIME).toMatch(/userIds/);
    expect(WEB_REALTIME).toMatch(/userIds\.add\(userId\)/);
    expect(WEB_REALTIME).toMatch(/userIds\.delete\(userId\)/);
    expect(NATIVE_REALTIME).toMatch(/userIds` is the source of truth/);
    expect(NATIVE_REALTIME).toMatch(/count: userIds\.length/);
  });

  it('the sheet renders names from the conversation record it is given', () => {
    expect(WEB_SHEET).toMatch(/conversation\.participantProfiles/);
    expect(WEB_SHEET).toMatch(/reactorRosterFor\(reactions/);
    expect(WEB_SHEET).toMatch(/reactorRowAriaLabel/);
    // No fabricated reactors: the host opens the sheet only while the
    // resolved message carries reactions — an empty sheet never renders.
    expect(WEB_SHEET).not.toMatch(/No reactions/);
  });
});