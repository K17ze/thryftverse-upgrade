/**
 * memberManagerConfirmParity.test.ts — the web relationship ladder owes
 * the same confirmation grammar the mobile ladder has carried since
 * round 63 (block/restrict confirm with the consequence stated; mute
 * commits straight as silent + reversible), and the same honest success
 * discipline: the success line fires only once the write resolved.
 *
 * Before this round the web MemberManager fired all three rungs directly
 * AND toasted success synchronously with the click — before the API had
 * confirmed — the pre-write success the block audit (round 65) and the
 * §37.7 unknown-outcome rule both forbid. Pinned here:
 *   1. block/restrict carry a confirmation whose copy states only the
 *      server-verified impact (rounds 65/66 enforcement audits);
 *   2. mute carries none — the ladder's reversible-rung rule;
 *   3. the success toast is gated on the write's promise resolving;
 *   4. the failure toast fires from the owner of the API semantics and
 *      the rejection propagates so the success line stays suppressed.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { confirmFor } from '@/components/settings/privacy/MemberManager';

const read = (rel: string) =>
  readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf-8');

describe('the ladder rule: block/restrict confirm, mute commits straight', () => {
  it('block carries the verified impact set', () => {
    const confirm = confirmFor('block');
    expect(confirm).not.toBeNull();
    // The round-65 audit's claims, each traced to a route: messaging
    // (DM_BLOCKED + BLOCKED_BY_RECIPIENT), follow (BLOCKED_BY_TARGET),
    // profile visibility (the 404), discovery removal (bidirectional
    // feed/search exclusions), and the reversibility.
    expect(confirm!.body).toContain('follow');
    expect(confirm!.body).toContain('message');
    expect(confirm!.body).toContain('view your profile');
    expect(confirm!.body).toContain('feed and search');
    expect(confirm!.body).toContain('unblock anytime');
  });

  it('restrict carries its verified claims — including the profile staying visible', () => {
    const confirm = confirmFor('restrict');
    expect(confirm).not.toBeNull();
    expect(confirm!.body).toContain('requests');
    expect(confirm!.body).toContain('read receipts');
    expect(confirm!.body).toContain('typing');
    // The rung is not a softer block — the copy says so.
    expect(confirm!.body).toContain('still see your profile');
  });

  it('mute owes no confirmation — silent and reversible', () => {
    expect(confirmFor('mute')).toBeNull();
  });
});

describe('the manager gates its success line on the write', () => {
  const manager = read('../components/settings/privacy/MemberManager.tsx');

  it('the success toast lives inside the awaited commit, not beside the click', () => {
    // The old shape toasted synchronously with the click — pre-write
    // success. The commit awaits the write; the toast fires only on
    // resolution, and a rejection stays silent (the owner toasted).
    expect(manager).toContain('await onAdd(u.id)');
    expect(manager).toContain('await onRemove(u.id)');
    expect(manager).not.toContain('onAdd(u.id);\n                  setQuery');
  });

  it('block/restrict open the confirmation sheet; mute commits straight', () => {
    expect(manager).toContain('if (copy.confirm) {');
    expect(manager).toContain('setPendingConfirm({ id: u.id, username: u.username });');
    // The sheet locks while the write is in flight (the busy pattern the
    // offer confirmation sheet established).
    expect(manager).toContain('onClose={committing ? () => {} : () => setPendingConfirm(null)}');
    expect(manager).toContain('maxWidth={400}');
  });
});

describe('the owner of the API semantics toasts failure and propagates the rejection', () => {
  const view = read('../components/settings/PrivacyView.tsx');

  it('every relationship handler returns its outcome and rethrows after toasting', () => {
    expect(view).toContain("const addBlocked = (id: string): Promise<void> => {");
    expect(view).toContain("const removeBlocked = (id: string): Promise<void> => {");
    expect(view).toContain("const addRestricted = (id: string): Promise<void> => {");
    expect(view).toContain("const removeRestricted = (id: string): Promise<void> => {");
    expect(view).toContain("const addMuted = (id: string): Promise<void> => {");
    expect(view).toContain("const removeMuted = (id: string): Promise<void> => {");
    // Six handlers, six rethrows — a rejection the caller can suppress on.
    const rethrows = view.match(/throw error;/g) ?? [];
    expect(rethrows.length).toBeGreaterThanOrEqual(6);
  });
});
