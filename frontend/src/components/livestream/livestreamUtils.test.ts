/**
 * livestreamUtils contract tests.
 *
 * These cover the rules the live viewer depends on and the boundary that
 * matters for localisation: what a helper returns is a catalogue key, never an
 * English sentence written into the source. The last assertion reads the
 * catalogue the app itself loads, so a deleted string fails here rather than
 * appearing on a device as a raw key.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';

import {
  canReportChatMessage,
  isHeldChatRowForViewer,
  resolveStageCaption,
  describeExtensionBudget,
  formatExtensionBudget,
  isWinningViewer,
  LIVE_LOT_MAX_EXTENSIONS,
} from './livestreamUtils';
import type { LiveLot, LiveStreamChatMessage } from '../../services/liveShoppingApi';

const chat = (overrides: Partial<LiveStreamChatMessage> = {}): LiveStreamChatMessage => ({
  id: 'msg-1',
  streamId: 's1',
  userId: 'viewer-9',
  userName: 'sophie_k',
  message: 'All lots ship today',
  timestamp: '2026-10-10T10:01:00.000Z',
  type: 'message',
  isSeller: false,
  ...overrides,
});

describe('the live chat report rule (canReportChatMessage)', () => {
  it('another person’s chat message is reportable to a signed-in viewer', () => {
    expect(canReportChatMessage('viewer-1', chat())).toBe(true);
  });

  it('your own message is not a report you can file', () => {
    expect(canReportChatMessage('viewer-1', chat({ userId: 'viewer-1' }))).toBe(false);
  });

  it('a signed-out viewer is offered nothing to report', () => {
    expect(canReportChatMessage(null, chat())).toBe(false);
    expect(canReportChatMessage(undefined, chat())).toBe(false);
    expect(canReportChatMessage('', chat())).toBe(false);
  });

  it('system, bid and purchase rows carry no author to report', () => {
    for (const type of ['system', 'bid', 'purchase'] as const) {
      expect(canReportChatMessage('viewer-1', chat({ type }))).toBe(false);
    }
  });

  it('a host speaking as a seller is still reportable', () => {
    // Reporting is about the message, not the sender's role in the auction.
    expect(canReportChatMessage('viewer-1', chat({ isSeller: true }))).toBe(true);
  });
});

describe('the held-message rule (isHeldChatRowForViewer)', () => {
  it("the author's own held row is shown to them, and named as held", () => {
    expect(isHeldChatRowForViewer('viewer-1', chat({ userId: 'viewer-1', moderationState: 'quarantined' }))).toBe(true);
  });

  it('someone else’s held row is not this viewer’s to show', () => {
    expect(isHeldChatRowForViewer('viewer-1', chat({ moderationState: 'quarantined' }))).toBe(false);
  });

  it('a row with no server verdict renders the ordinary way', () => {
    expect(isHeldChatRowForViewer('viewer-1', chat({ userId: 'viewer-1' }))).toBe(false);
  });

  it('a signed-out viewer is shown nobody’s held row', () => {
    expect(isHeldChatRowForViewer(null, chat({ userId: 'viewer-1', moderationState: 'quarantined' }))).toBe(false);
    expect(isHeldChatRowForViewer(undefined, chat({ userId: 'viewer-1', moderationState: 'quarantined' }))).toBe(false);
  });

  it('a host is held to the same rule as a viewer', () => {
    expect(isHeldChatRowForViewer('host-1', chat({ userId: 'host-1', isSeller: true, moderationState: 'quarantined' }))).toBe(true);
    expect(isHeldChatRowForViewer('host-1', chat({ userId: 'viewer-9', moderationState: 'quarantined' }))).toBe(false);
  });
});

const t = (key: string) => key;

describe('the stage caption resolves through the catalogue (resolveStageCaption)', () => {
  it('a resnapshotting session wins over every video state', () => {
    expect(resolveStageCaption({
      hasVideoCredentials: true,
      roomState: 'connected',
      hasRemoteVideo: true,
      sessionReconnecting: true,
      t,
    })).toBe('session.reconnecting');
  });

  it('a session with no video credentials says nothing', () => {
    expect(resolveStageCaption({
      hasVideoCredentials: false,
      roomState: 'connected',
      hasRemoteVideo: false,
      t,
    })).toBeNull();
  });

  it('connecting, failed and host-less states each name a key', () => {
    const base = { hasVideoCredentials: true, hasRemoteVideo: false, t };
    expect(resolveStageCaption({ ...base, roomState: 'connecting' })).toBe('video.connecting');
    expect(resolveStageCaption({ ...base, roomState: 'error' })).toBe('video.unavailable');
    expect(resolveStageCaption({ ...base, roomState: 'connected' })).toBe('video.waitingForHost');
  });

  it('playing video produces no caption at all', () => {
    expect(resolveStageCaption({
      hasVideoCredentials: true,
      roomState: 'connected',
      hasRemoteVideo: true,
      t,
    })).toBeNull();
  });

  it('every caption the helper can name exists in the live viewer catalogue', () => {
    const cataloguePath = fileURLToPath(new URL('../../i18n/locales/en.json', import.meta.url));
    const en = JSON.parse(readFileSync(cataloguePath, 'utf8').replace(/^﻿/, ''));
    const namespace = en.liveStreamViewer;
    for (const key of ['session.reconnecting', 'video.connecting', 'video.unavailable', 'video.waitingForHost']) {
      const [group, name] = key.split('.');
      const value = namespace?.[group]?.[name];
      expect(typeof value, key + ' must be catalogued copy').toBe('string');
      expect((value as string).trim().length, key + ' must not be empty').toBeGreaterThan(2);
    }
  });
});

describe('the anti-snipe budget wording (extension count)', () => {
  // Stub translator that resolves keys the way the real catalogue does —
  // helpers must name a key + interpolate, never write English inline.
  const catalogueT = (key: string, options?: Record<string, unknown>) => {
    switch (key) {
      case 'extension.remaining':
        return `ext ${options?.count}/${options?.max}`;
      case 'extension.final':
        return 'final';
      case 'extension.a11yRemaining':
        return `extended ${options?.count} of ${options?.max} times`;
      case 'extension.a11yFinal':
        return 'extension budget exhausted';
      default:
        return key;
    }
  };

  it('an un-extended lot says nothing', () => {
    expect(formatExtensionBudget(null, catalogueT)).toBeNull();
    expect(formatExtensionBudget(undefined, catalogueT)).toBeNull();
    expect(formatExtensionBudget(0, catalogueT)).toBeNull();
    expect(describeExtensionBudget(0, catalogueT)).toBeNull();
  });

  it('the compressed suffix and the spoken grammar agree on the budget', () => {
    expect(formatExtensionBudget(1, catalogueT)).toBe(`ext 1/${LIVE_LOT_MAX_EXTENSIONS}`);
    expect(describeExtensionBudget(1, catalogueT)).toBe(`extended 1 of ${LIVE_LOT_MAX_EXTENSIONS} times`);
  });

  it('the last extension is named as final, not as one more of many', () => {
    expect(formatExtensionBudget(LIVE_LOT_MAX_EXTENSIONS, catalogueT)).toBe('final');
    expect(formatExtensionBudget(LIVE_LOT_MAX_EXTENSIONS + 2, catalogueT)).toBe('final');
    expect(describeExtensionBudget(LIVE_LOT_MAX_EXTENSIONS, catalogueT)).toBe('extension budget exhausted');
  });

  it('every extension key the helpers can name exists in the live viewer catalogue', () => {
    const cataloguePath = fileURLToPath(new URL('../../i18n/locales/en.json', import.meta.url));
    const en = JSON.parse(readFileSync(cataloguePath, 'utf8').replace(/^﻿/, ''));
    const namespace = en.liveStreamViewer?.extension;
    for (const key of ['remaining', 'final', 'a11yRemaining', 'a11yFinal']) {
      const value = namespace?.[key];
      expect(typeof value, `extension.${key} must be catalogued copy`).toBe('string');
      expect((value as string).trim().length, `extension.${key} must not be empty`).toBeGreaterThan(2);
    }
  });
});

const soldLot = (overrides: Partial<LiveLot> = {}): LiveLot => ({
  id: 'lot-1',
  listingId: 'listing-1',
  title: 'Vintage chore jacket',
  imageUri: '',
  startingPrice: 40,
  currentPrice: 55,
  bidCount: 3,
  status: 'sold',
  ...overrides,
});

describe('the winner rule only crowns the real winner (isWinningViewer)', () => {
  it('the sold lot crowns the viewer whose id the engine recorded', () => {
    // winnerId is the entitlement-projected field — the per-user read states
    // it to the winner themself; the shared lot frames carry no identity.
    expect(isWinningViewer(soldLot({ winnerId: 'viewer-1' }), 'viewer-1')).toBe(true);
    expect(isWinningViewer(soldLot({ winnerId: 'viewer-1' }), 'viewer-9')).toBe(false);
  });

  it('a sold lot never crowns a signed-out viewer', () => {
    expect(isWinningViewer(soldLot({ winnerId: 'viewer-1' }), null)).toBe(false);
    expect(isWinningViewer(soldLot({ winnerId: 'viewer-1' }), undefined)).toBe(false);
  });

  it('the demo "me" marker still resolves, and the demo "You" fallback holds', () => {
    expect(isWinningViewer(soldLot({ winnerId: 'me' }), 'viewer-1')).toBe(true);
    expect(isWinningViewer(soldLot({ currentHighBidder: 'You' }), 'viewer-1')).toBe(true);
  });

  it('a lot that is not sold crowns nobody — a matching winnerId is ignored', () => {
    for (const status of ['upcoming', 'active', 'passed'] as const) {
      expect(isWinningViewer(soldLot({ status, winnerId: 'viewer-1' }), 'viewer-1')).toBe(false);
    }
    expect(isWinningViewer(null, 'viewer-1')).toBe(false);
  });
});
