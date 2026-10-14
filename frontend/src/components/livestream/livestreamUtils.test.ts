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
  resolveStageCaption,
  describeExtensionBudget,
  formatExtensionBudget,
  LIVE_LOT_MAX_EXTENSIONS,
} from './livestreamUtils';
import type { LiveStreamChatMessage } from '../../services/liveShoppingApi';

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
  it('an un-extended lot says nothing', () => {
    expect(formatExtensionBudget(null)).toBeNull();
    expect(formatExtensionBudget(undefined)).toBeNull();
    expect(formatExtensionBudget(0)).toBeNull();
    expect(describeExtensionBudget(0)).toBeNull();
  });

  it('the compressed suffix and the spoken grammar agree on the budget', () => {
    expect(formatExtensionBudget(1)).toBe(`ext 1/${LIVE_LOT_MAX_EXTENSIONS}`);
    expect(describeExtensionBudget(1)).toBe(`extended 1 of ${LIVE_LOT_MAX_EXTENSIONS} times`);
  });

  it('the last extension is named as final, not as one more of many', () => {
    expect(formatExtensionBudget(LIVE_LOT_MAX_EXTENSIONS)).toBe('final');
    expect(formatExtensionBudget(LIVE_LOT_MAX_EXTENSIONS + 2)).toBe('final');
    expect(describeExtensionBudget(LIVE_LOT_MAX_EXTENSIONS)).toBe('extension budget exhausted');
  });
});
