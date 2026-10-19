/**
 * supportTrustContract.test.tsx
 *
 * Trust audit for the support/report/appeal/buyer-protection lane. Two parts:
 *
 * 1. Rendered state-banner contract — every ConversationOwnershipState must
 *    render a distinct, truthful surface, and the resolved confirmation
 *    prompt must not loop after the customer has answered it this session
 *    (the backend keeps 'resolved' even on a 'no' answer, so without the
 *    resolutionAnswered flag the banner re-asked forever).
 *
 * 2. Source-level honesty guards — the dead `case_${ticketId}` projection
 *    that always 404'd must stay deleted, the appeal retry must actually
 *    re-fetch, the composer retry must dedupe before re-sending, and the
 *    ticket list must never mislabel an unknown backend status.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { Pressable } from 'react-native';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({
    colors: {
      textPrimary: '#111', textSecondary: '#222', textMuted: '#333',
      textInverse: '#fff', border: '#444', brand: '#00f', dangerText: '#f00',
      successText: '#0a0', surface: '#eee', background: '#fff' },
  }),
}));

vi.mock('../hooks/useHaptic', () => ({
  useHaptic: () => ({ light: vi.fn(), medium: vi.fn(), heavy: vi.fn(), selection: vi.fn() }),
}));

// Collapse AnimatedPressable/AppIcon to plain hosts — this test asserts
// rendered copy and branching, not motion or glyph chrome.
vi.mock('../components/AnimatedPressable', () => ({
  AnimatedPressable: (props: Record<string, unknown>) =>
    React.createElement(Pressable, props, props.children as React.ReactNode),
}));
vi.mock('../components/common/AppIcon', () => ({
  AppIcon: () => null,
}));

// Resolve the real English strings from en.json so the rendered copy — not
// a key pass-through — is what assertions check. (Same flattening pattern
// as messageBubbleA11y.test.tsx.)
vi.mock('../i18n/useAppTranslation', () => {
  const enJson = JSON.parse(
    readFileSync(fileURLToPath(new URL('../i18n/locales/en.json', import.meta.url)), 'utf8')
  ) as Record<string, unknown>;
  const flatten = (obj: Record<string, unknown>, prefix = ''): Record<string, string> => {
    const out: Record<string, string> = {};
    for (const [key, value] of Object.entries(obj)) {
      const fullKey = prefix ? `${prefix}.${key}` : key;
      if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
        Object.assign(out, flatten(value as Record<string, unknown>, fullKey));
      } else if (typeof value === 'string') {
        out[fullKey] = value;
      }
    }
    return out;
  };
  const supportStrings = flatten(enJson.support as Record<string, unknown>);
  return {
    useAppTranslation: () => ({
      t: (key: string, opts?: Record<string, unknown>) => {
        let s = supportStrings[key] ?? key;
        if (opts) {
          for (const [k, v] of Object.entries(opts)) {
            s = s.replace(new RegExp(`\\{\\{\\s*${k}\\s*\\}\\}`, 'g'), String(v));
          }
        }
        return s;
      },
    }),
  };
});

import { SupportStateBanner } from '../components/supportconversation/SupportStateBanner';
import {
  authorLabel,
  buildListData,
  headerSubtitleFor,
  isPending,
  stateBannerTextFor,
} from '../components/supportconversation/supportConversationViewModels';
import type { ConversationOwnershipState } from '../contracts/support';

const en = JSON.parse(
  readFileSync(fileURLToPath(new URL('../i18n/locales/en.json', import.meta.url)), 'utf8')
) as Record<string, unknown>;

const t = (key: string): string => {
  const parts = key.split('.');
  let cur: unknown = (en as Record<string, unknown>)['support'];
  for (const p of parts) {
    if (cur && typeof cur === 'object') cur = (cur as Record<string, unknown>)[p];
    else return key;
  }
  return typeof cur === 'string' ? cur : key;
};

const texts = (node: unknown): string[] => {
  const out: string[] = [];
  const walk = (n: unknown) => {
    if (typeof n === 'string') { out.push(n); return; }
    if (Array.isArray(n)) { n.forEach(walk); return; }
    if (n && typeof n === 'object') {
      const jn = n as { children?: unknown };
      if (Array.isArray(jn.children)) jn.children.forEach(walk);
    }
  };
  walk(node);
  return out;
};

function renderBanner(props: {
  ownershipState: ConversationOwnershipState;
  showFeedback?: boolean;
  resolutionAnswered?: boolean;
}): string[] {
  let tree: TestRenderer.ReactTestRenderer | null = null;
  act(() => {
    tree = TestRenderer.create(
      React.createElement(SupportStateBanner, {
        ownershipState: props.ownershipState,
        showFeedback: props.showFeedback ?? false,
        resolutionAnswered: props.resolutionAnswered ?? false,
        isConfirming: false,
        onFeedback: () => {},
        onConfirmResolution: () => {},
      })
    );
  });
  return texts(tree!.toJSON());
}

const ALL_OWNERSHIP: ConversationOwnershipState[] = [
  'ai_active', 'human_queued', 'human_active', 'awaiting_customer', 'resolved', 'closed'];

describe('SupportStateBanner — ownership truthfulness', () => {
  it('renders nothing while ai_active or human_active', () => {
    expect(renderBanner({ ownershipState: 'ai_active' })).toEqual([]);
    expect(renderBanner({ ownershipState: 'human_active' })).toEqual([]);
  });

  it('shows the resolved question only until the customer answers', () => {
    const question = t('conversation.resolvedQuestion');
    const withQuestion = renderBanner({ ownershipState: 'resolved', resolutionAnswered: false });
    expect(withQuestion.join(' ')).toContain(question);
    expect(withQuestion.join(' ')).toContain(t('conversation.resolvedYes'));

    const answered = renderBanner({ ownershipState: 'resolved', resolutionAnswered: true });
    const answeredText = answered.join(' ');
    // After answering, the banner is the static resolved notice — the
    // question and its Yes/No actions must not reappear.
    expect(answeredText).toContain(t('conversation.bannerResolved'));
    expect(answeredText).not.toContain(question);
    expect(answeredText).not.toContain(t('conversation.resolvedYes'));
  });

  it('renders distinct copy for queued, awaiting_customer and closed', () => {
    expect(renderBanner({ ownershipState: 'human_queued' }).join(' '))
      .toContain(t('conversation.bannerQueued'));
    expect(renderBanner({ ownershipState: 'awaiting_customer' }).join(' '))
      .toContain(t('conversation.bannerAwaiting'));
    expect(renderBanner({ ownershipState: 'closed' }).join(' '))
      .toContain(t('conversation.bannerClosed'));
  });

  it('renders the feedback prompt when armed', () => {
    const out = renderBanner({ ownershipState: 'resolved', resolutionAnswered: true, showFeedback: true });
    expect(out.join(' ')).toContain(t('conversation.feedbackQuestion'));
  });
});

describe('supportConversationViewModels — derived-state contract', () => {
  it('stateBannerTextFor covers every ownership state without collapsing', () => {
    const values = ALL_OWNERSHIP.map((s) => stateBannerTextFor(s, t));
    // Active states carry no banner copy; the four rest are distinct strings.
    expect(values[0]).toBeNull();
    expect(values[2]).toBeNull();
    const nonNull = values.filter(Boolean) as string[];
    expect(new Set(nonNull).size).toBe(nonNull.length);
    expect(nonNull.length).toBe(4);
  });

  it('headerSubtitleFor never claims AI ownership after handoff or close', () => {
    expect(headerSubtitleFor('ai_active', t)).toBe(t('conversation.subtitleAi'));
    for (const s of ['human_queued', 'human_active', 'awaiting_customer'] as const) {
      expect(headerSubtitleFor(s, t)).not.toBe(t('conversation.subtitleAi'));
    }
    for (const s of ['resolved', 'closed'] as const) {
      expect(headerSubtitleFor(s, t)).toBe(t('conversation.subtitleResolved'));
    }
  });

  it('buildListData appends the forward-pagination row at the end', () => {
    const msgs = [{ id: 'm1', authorRole: 'customer' }] as never[];
    const items = buildListData(msgs, true);
    expect(items[items.length - 1]).toEqual({ kind: 'loadMore' });
    expect(buildListData(msgs, false).some((i) => i.kind === 'loadMore')).toBe(false);
  });

  it('isPending narrows optimistic rows and authorLabel hides system', () => {
    expect(isPending({ id: 'p', status: 'sending' } as never)).toBe(true);
    expect(isPending({ id: 's' } as never)).toBe(false);
    expect(authorLabel('system', t)).toBe('');
    expect(authorLabel('agent_human', t)).toBe(t('actor.agentHuman'));
  });
});

const readSrc = (rel: string) =>
  readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');

describe('source-level honesty guards', () => {
  it('SupportTicketDetailScreen no longer probes the dead case_${ticketId} projection', () => {
    const src = readSrc('../screens/SupportTicketDetailScreen.tsx');
    // case ids are server-generated `case_${uuid}` — `case_${ticketId}` always 404'd.
    expect(src).not.toContain('getSupportCase');
    expect(src).not.toContain('case_${ticketId}');
  });

  it('AppealScreen error retry actually re-fetches (reloadKey)', () => {
    const src = readSrc('../screens/AppealScreen.tsx');
    expect(src).toContain('setReloadKey');
    expect(src).toMatch(/decisionId,\s*reloadKey/);
  });

  it('composer retry dedupes before re-sending a possibly-landed message', () => {
    const src = readSrc('../hooks/supportconversation/useSupportComposer.ts');
    const retryIdx = src.indexOf('handleRetry');
    const listIdx = src.indexOf('listSupportMessages', retryIdx);
    const sendIdx = src.indexOf('sendSupportMessage', retryIdx);
    expect(listIdx).toBeGreaterThan(-1);
    expect(listIdx).toBeLessThan(sendIdx);
  });

  it('ResolutionCentreScreen renders unknown statuses verbatim, not as "open"', () => {
    const src = readSrc('../screens/ResolutionCentreScreen.tsx');
    expect(src).not.toContain('?? statusConfig.open');
    expect(src).toContain("item.status.replace(/_/g, ' ')");
  });

  it('BuyerProtectionScreen renders unknown claim statuses verbatim', () => {
    const src = readSrc('../screens/BuyerProtectionScreen.tsx');
    expect(src).toContain('CLAIM_STATE_KEYS');
    expect(src).toContain("claim.status.replace(/_/g, ' ')");
  });

  it('ReportScreen reuses one stable idempotency key per session', () => {
    const src = readSrc('../screens/ReportScreen.tsx');
    expect(src).toContain('useRef(');
    expect(src).toContain('idempotencyKey');
    // The key is created once via useRef, not per submit call.
    expect(src).toMatch(/const idempotencyKey = useRef\(/);
  });
});

describe('support i18n coverage', () => {
  it('every key referenced by the state maps exists in en.json support', () => {
    const keys = [
      'conversation.bannerQueued', 'conversation.bannerAwaiting',
      'conversation.bannerResolved', 'conversation.bannerClosed',
      'conversation.resolvedQuestion', 'conversation.resolvedYes', 'conversation.resolvedNo',
      'conversation.subtitleAi', 'conversation.subtitleHumanQueued',
      'conversation.subtitleHuman', 'conversation.subtitleResolved',
      'conversation.feedbackQuestion', 'conversation.feedbackYes', 'conversation.feedbackNo',
      'actor.customer', 'actor.agentAi', 'actor.agentHuman', 'actor.system',
      'help.retry',
    ];
    for (const key of keys) {
      expect(t(key), `missing support.${key}`).not.toBe(key);
    }
  });
});
