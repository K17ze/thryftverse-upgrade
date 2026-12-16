/**
 * The auto-feedback horizon disclosure — the pre-warning a buyer who defers
 * the review is owed before the platform records positive feedback for the
 * seller (backend lib/autoFeedback.ts: 14 days of buyer silence records an
 * auto-positive review attributed to the buyer).
 *
 * The contract under test:
 *
 *  1. The horizon is the ORDER READ's stated value (`autoFeedbackAt`,
 *     projected by the backend from the sweep's own rule). The client never
 *     computes one from `deliveredAt` — the window lives in backend policy
 *     (config.autoFeedbackWindowDays), and a client-side guess is a
 *     fabricated trust signal (§37.5 fail-closed).
 *  2. `resolveAutoFeedbackNoticeMs` gates the rendering and fails closed: no
 *     order, no stated horizon, an unparseable one, a review row that already
 *     exists (buyer-authored or platform-generated — a recorded horizon is
 *     spent), or a horizon no longer ahead — each renders nothing.
 *  3. The copy exists in the catalogue with its date slot, and the slot fills
 *     at runtime rather than shipping raw braces.
 *  4. The surfaces wire the projection through: the order detail screen
 *     resolves the notice through the shared resolver (suppressing on the
 *     review row), and the prompt sheet renders only what it is given.
 */

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';

import { resolveAutoFeedbackNoticeMs } from '../utils/orderDetailLogic';
import { namespaceT, setI18nLocale } from '../i18n/i18n';
import { englishCopy } from './helpers/englishCopy';
import type { CommerceOrder } from '../services/commerceApi';

const here = path.dirname(fileURLToPath(import.meta.url));
const readSource = (...rel: string[]) =>
  readFileSync(path.join(here, '..', ...rel), 'utf8');

const NOW_MS = Date.UTC(2026, 11, 16, 12, 0, 0);

function orderStub(overrides: Partial<CommerceOrder> = {}): CommerceOrder {
  return {
    id: 'ord_1',
    status: 'delivered',
    createdAt: '2026-12-01T10:00:00Z',
    updatedAt: '2026-12-10T10:00:00Z',
    ...overrides,
  } as CommerceOrder;
}

// ── The resolver's gates ─────────────────────────────────────────────────────

describe('resolveAutoFeedbackNoticeMs fails closed', () => {
  it('a stated horizon that is still ahead is disclosed', () => {
    const horizon = new Date(NOW_MS + 5 * 24 * 60 * 60 * 1000).toISOString();
    expect(resolveAutoFeedbackNoticeMs(orderStub({ autoFeedbackAt: horizon }), false, NOW_MS))
      .toBe(new Date(horizon).getTime());
  });

  it('a review row already exists — the horizon is spent, whatever it says', () => {
    const horizon = new Date(NOW_MS + 5 * 24 * 60 * 60 * 1000).toISOString();
    expect(resolveAutoFeedbackNoticeMs(orderStub({ autoFeedbackAt: horizon }), true, NOW_MS))
      .toBeNull();
  });

  it('no stated horizon renders nothing — the client never guesses one', () => {
    // deliveredAt is present (the order is reviewable), but the read stated no
    // horizon: an older backend, or an order the sweep's rule excludes. The
    // disclosure must not invent the date from deliveredAt + a remembered 14.
    expect(resolveAutoFeedbackNoticeMs(orderStub({ autoFeedbackAt: null }), false, NOW_MS))
      .toBeNull();
    expect(resolveAutoFeedbackNoticeMs(orderStub({ autoFeedbackAt: undefined }), false, NOW_MS))
      .toBeNull();
    expect(resolveAutoFeedbackNoticeMs(orderStub(), false, NOW_MS)).toBeNull();
  });

  it('an unparseable stated horizon renders nothing', () => {
    expect(resolveAutoFeedbackNoticeMs(
      orderStub({ autoFeedbackAt: 'not-a-date' }), false, NOW_MS,
    )).toBeNull();
    expect(resolveAutoFeedbackNoticeMs(
      orderStub({ autoFeedbackAt: '   ' }), false, NOW_MS,
    )).toBeNull();
  });

  it('a horizon no longer ahead is not a pre-warning', () => {
    // The sweep's backlog or a deferred rail: the date has passed, the review
    // row has not landed. A disclosure about a past date is noise, and the
    // review when it lands is the truth.
    const past = new Date(NOW_MS - 60 * 60 * 1000).toISOString();
    expect(resolveAutoFeedbackNoticeMs(orderStub({ autoFeedbackAt: past }), false, NOW_MS))
      .toBeNull();
    const exact = new Date(NOW_MS).toISOString();
    expect(resolveAutoFeedbackNoticeMs(orderStub({ autoFeedbackAt: exact }), false, NOW_MS))
      .toBeNull();
  });

  it('no order renders nothing', () => {
    expect(resolveAutoFeedbackNoticeMs(null, false, NOW_MS)).toBeNull();
    expect(resolveAutoFeedbackNoticeMs(undefined, false, NOW_MS)).toBeNull();
  });
});

// ── The copy family ──────────────────────────────────────────────────────────

describe('the disclosure copy', () => {
  beforeAll(async () => {
    await setI18nLocale('en');
  });

  it('the sentence exists and names what silence records', () => {
    const copy = englishCopy('orders', 'reviewPrompt.autoFeedbackNotice', { date: '30 Dec' });
    expect(copy).toContain('30 Dec');
    expect(copy.toLowerCase()).toContain('positive feedback');
    expect(copy.toLowerCase()).toContain('recorded automatically');
    // The reader is told the consequence BEFORE deferring, not after the row
    // lands: the date is the deadline, not a post-hoc label.
    expect(copy.toLowerCase()).toContain('no review by');
  });

  it('the date slot fills at runtime — no raw braces reach the reader', () => {
    const filled = namespaceT('orders')('reviewPrompt.autoFeedbackNotice', { date: '30 Dec' });
    expect(filled).toContain('30 Dec');
    expect(filled).not.toContain('{{');
    expect(filled).not.toContain('}}');
    expect(filled).not.toContain('autoFeedbackNotice');
  });
});

// ── The surfaces wire the projection through ────────────────────────────────

describe('the disclosure surfaces', () => {
  it('the order detail resolves the notice through the shared resolver, suppressing on the review row', () => {
    const screen = readSource('screens', 'OrderDetailScreen.tsx');
    expect(screen).toContain('resolveAutoFeedbackNoticeMs');
    expect(screen).toContain('orderReview !== null');
    expect(screen).toContain('autoFeedbackNoticeMs={autoFeedbackNoticeMs}');
  });

  it('the prompt sheet renders only the horizon it is given — it computes none', () => {
    const sheet = readSource('components', 'orders', 'ReviewPromptSheet.tsx');
    expect(sheet).toContain('autoFeedbackNoticeMs');
    expect(sheet).toContain("reviewPrompt.autoFeedbackNotice");
    // The horizon is the read's value; the sheet formats it and nothing more.
    // No deliveredAt arithmetic, no remembered window, no Date-derived guess.
    expect(sheet).not.toContain('deliveredAt');
    expect(sheet).not.toMatch(/windowDays/);
  });

  it('the sheets layer passes the notice through untouched', () => {
    const sheets = readSource('components', 'orders', 'OrderDetailSheets.tsx');
    expect(sheets).toContain('autoFeedbackNoticeMs');
  });

  it('the resolver lives with the order logic, beside review eligibility', () => {
    const logic = readSource('utils', 'orderDetailLogic.ts');
    expect(logic).toContain('export function resolveAutoFeedbackNoticeMs');
    // The window is not restated in the app: the resolver reads the stated
    // value and gates it, it does not re-derive one.
    expect(logic).not.toMatch(/autoFeedbackAt[\s\S]{0,200}14/);
  });
});