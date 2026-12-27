/**
 * conversationToggleToastParity.test.ts — the web conversation toggles
 * (mute/archive/pin) announce success only once the write resolved.
 *
 * Round 66 fixed the same defect on the relationship lists (the success
 * toast fired synchronously with the click, before the API had
 * confirmed — a failed toggle showed "Conversation muted" and then its
 * own error). The conversation info panel's mute/archive handlers carried
 * the identical shape; the prefs layer now resolves the outcome and the
 * handlers gate their success line on it. Pinned here:
 *   1. the prefs write resolves true/false — failure rolls back, toasts
 *      its own error, and resolves false (never rejects: floating callers
 *      like the row menu can never hit an unhandled rejection);
 *   2. the info-panel handlers fire the success line only on `ok`;
 *   3. the old synchronous announcement is gone.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const read = (rel: string) =>
  readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf-8');

describe('the prefs layer resolves the outcome instead of throwing it', () => {
  const prefs = read('../components/inbox/useConversationPrefs.ts');

  it('writePref resolves true on success and false after the failure toast', () => {
    expect(prefs).toContain('): Promise<boolean> => {');
    expect(prefs).toContain('.then(() => true)');
    // The failure path rolls back, toasts, and resolves false — the
    // caller learns the outcome without a rejection to handle.
    expect(prefs).toContain('return false;');
    expect(prefs).toContain("toast.show(`Couldn't ${label} this conversation — try again`, 'error');");
  });

  it('setPinned carries the same outcome contract', () => {
    expect(prefs).toContain('(c: Conversation, pinned: boolean): Promise<boolean> => {');
  });
});

describe('the info panel gates its success line on the write', () => {
  const workflow = read('../components/inbox/info/useConversationInfoWorkflow.ts');

  it('mute and archive toast only when the write resolved', () => {
    expect(workflow).toContain('void setMuted(conversation, next).then((ok) => {');
    expect(workflow).toContain('void setArchived(conversation, next).then((ok) => {');
    expect(workflow).toContain('if (ok) toast.show(');
  });

  it('the synchronous pre-write announcement is gone', () => {
    // The old shape: toast.show(muted ? 'Conversation unmuted' : ...)
    // fired beside the write, before its outcome existed.
    expect(workflow).not.toContain("toast.show(muted ? 'Conversation unmuted'");
    expect(workflow).not.toContain("toast.show(archived ? 'Conversation unarchived'");
  });
});

describe('the floating callers stay safe', () => {
  const menu = read('../components/inbox/ConversationRowMenu.tsx');

  it('the row menu floats the writes — and resolution, not rejection, keeps it safe', () => {
    expect(menu).toContain('setPinned(conversation, !pinned)');
    expect(menu).toContain('setMuted(conversation, !muted)');
    expect(menu).toContain('setArchived(conversation, !archived)');
    // The contract that protects these floats is pinned above: failure
    // resolves false, so a floating caller can never produce an
    // unhandled rejection.
  });
});
