import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';

/**
 * conversationInfoBlockConfirm.test.ts — the block rung of the moderation
 * ladder confirms like the restrict rung (the Depop reporting_block
 * grammar: heading + impact body + Block CTA, with an honest failure
 * surface — round 63).
 *
 * Before this round the block row ran DIRECTLY: no confirmation, no
 * impact subtitle — the only danger row in the section without either,
 * while restrict and delete both confirm and restrict states its impact.
 * The confirm sheet now carries the impact copy (stating only what the
 * server enforces: the bidirectional DM cut + the discovery removal), and
 * unblock stays direct — the repo's own rule, stated on the restrict row:
 * reversible and protective actions carry no confirmation.
 */

const src = readFileSync(
  join(__dirname, '..', 'screens', 'ConversationInfoScreen.tsx'),
  'utf8',
);

describe('the block rung confirms like the restrict rung', () => {
  it('the block action opens the confirm sheet with the impact copy', () => {
    expect(src).toContain("tr('conversationInfo.blockTitle', { name: displayName })");
    expect(src).toContain("tr('conversationInfo.blockMessage')");
    expect(src).toContain("tr('conversationInfo.blockConfirm')");
    expect(src).toContain("variant: 'danger'");
  });

  it('the confirm runs the block write — the row press alone never does', () => {
    // applyBlock owns the write; the sheet's onConfirm is the caller for
    // the blocking direction.
    expect(src).toContain('void applyBlock();');
    expect(src).toContain('await blockUser(counterpartyId);');
  });

  it('unblock stays direct — reversible actions carry no confirmation', () => {
    // The repo's own rule, stated on the restrict row. The isBlocked
    // branch calls unblockUser directly and opens no sheet.
    const start = src.indexOf('if (isBlocked) {');
    expect(start).toBeGreaterThan(0);
    const end = src.indexOf('return;', start);
    expect(end).toBeGreaterThan(start);
    const unblockBranch = src.slice(start, end);
    expect(unblockBranch).toContain('await unblockUser(counterpartyId);');
    expect(unblockBranch).not.toContain('setConfirmSheet');
  });

  it('both directions keep the honest failure toast', () => {
    // A failed write toasts the failure — never a fake success (§11).
    expect(src).toContain("tr('conversationInfo.blockError')");
  });

  it('the row states the impact in both states (the restrict grammar)', () => {
    expect(src).toContain("tr('conversationInfo.blockSub')");
    expect(src).toContain("tr('conversationInfo.unblockSub')");
  });
});

describe('the impact copy states only what the server enforces', () => {
  const en = JSON.parse(
    readFileSync(join(__dirname, '..', 'i18n', 'locales', 'en.json'), 'utf8'),
  ) as { messaging: { conversationInfo: Record<string, string> } };
  const ci = en.messaging.conversationInfo;

  it('names only what the server enforces — nothing invented', () => {
    // Round 65 enforcement audit (every claim traced to a route):
    //   - they can't message you: DM start is rejected bidirectionally
    //     (chat.ts DM_BLOCKED) and their sends into existing threads hit
    //     BLOCKED_BY_RECIPIENT (the send path re-checks per message);
    //   - they can't view your profile: the profile route 404s a viewer the
    //     target blocked — existence is not disclosed (users.ts);
    //   - they can't follow: the follow route rejects with
    //     BLOCKED_BY_TARGET (users.ts);
    //   - their listings leave feed/search: feed.ts + search.ts exclusions
    //     (and listingBumps.ts);
    //   - reversibility: the unblock route.
    // The round-63 copy said "neither of you can message the other" — the
    // send path only rejects the RECIPIENT-blocked-sender direction, so the
    // blocker CAN still reply in an existing thread. The copy now claims the
    // blocked user's cut only, which is exactly what the server does.
    expect(ci.blockSub).toContain('message you');
    expect(ci.blockSub).toContain('feed and search');
    expect(ci.blockMessage).toContain('follow');
    expect(ci.blockMessage).toContain('view your profile');
    expect(ci.blockMessage).toContain('feed and search');
    expect(ci.blockMessage).toContain('unblock anytime');
    expect(ci.unblockSub).toContain('message you again');
  });

  it('the confirm grammar matches the restrict family', () => {
    expect(ci.blockTitle).toContain('{{name}}');
    expect(ci.blockConfirm).toBe('Block');
    // The restrict family this mirrors must stay intact.
    expect(ci.restrictTitle).toContain('{{name}}');
    expect(ci.restrictConfirm).toBe('Restrict');
  });
});
