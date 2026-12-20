/**
 * buyerProtectionBenefitComposition.test.tsx
 *
 * The protection surface is composed benefit-first (Coinbase Account
 * Protection grammar) and fail-closed (charter §37.5). The contract under
 * test:
 *
 *  1. The dominant object is the coverage state — status, coverage figure,
 *     claim window and fee — rendered from the order's real protection
 *     facts (GET /orders/:id/protection), not from settings rows.
 *  2. 'not_covered' degrades honestly: no coverage figure, no window, no
 *     policy block, no claim action — the surface never asserts a benefit
 *     the order's fee does not evidence.
 *  3. The policy statement is server-stated: the published buyer_protection
 *     policy row (GET /policies/buyer_protection) renders its summary; a
 *     missing row (404) or a failed fetch hides the block — the screen never
 *     substitutes a hardcoded benefit claim. This is the client seam of the
 *     server-stated disclosure channel (wave 93, item 3).
 *  4. The unevidenced marketing rows (the old hardcoded "What's covered"
 *     checklist — counterfeit / damaged scenarios the published policy does
 *     not state) are gone. Their catalogue keys — and the other re-authored
 *     leftovers (coverageUpTo, coverageDetails, coverageAmount,
 *     eligibleUntil, pending) — are retired from en.json (wave 94); the
 *     assertions below name the copy itself, not the retired keys.
 *
 * Harness: the supportTrustContract pattern — theme, i18n (real English
 * strings from en.json), commerce API and the support-evidence boundary are
 * mocked; the screen's composition is real.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { Pressable } from 'react-native';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const api = vi.hoisted(() => ({
  fetchBuyerProtection: vi.fn(),
  createBuyerProtectionClaim: vi.fn(),
  fetchPolicyDocument: vi.fn(),
}));

vi.mock('../services/commerceApi', () => ({
  fetchBuyerProtection: api.fetchBuyerProtection,
  createBuyerProtectionClaim: api.createBuyerProtectionClaim,
  fetchPolicyDocument: api.fetchPolicyDocument,
}));

vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({
    colors: {
      background: '#ffffff',
      surface: '#ffffff',
      surfaceAlt: '#f0f0f0',
      surfaceElevated: '#ffffff',
      textPrimary: '#111111',
      textSecondary: '#555555',
      textMuted: '#767676',
      textInverse: '#ffffff',
      border: '#e0e0e0',
      borderSubtle: '#eeeeee',
      brand: '#0066cc',
      dangerText: '#b3261e',
      successText: '#008855',
      warningText: '#996600',
      successSubtle: '#e8f5e9',
      warningSubtle: '#fff8e1',
      dangerSubtle: '#fdecec',
    },
    isDark: false,
  }),
}));

// Real English strings from en.json (support namespace) so the assertions
// check rendered copy, not key pass-through.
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

vi.mock('../hooks/useFormattedPrice', () => ({
  useFormattedPrice: () => ({
    currencyCode: 'GBP',
    formatFromFiat: (value: number) => `£${Number(value).toFixed(2)}`,
  }),
}));

vi.mock('../utils/haptics', () => ({
  haptics: { tap: vi.fn(), success: vi.fn(), error: vi.fn() },
}));

vi.mock('../context/ToastContext', () => ({
  useToast: () => ({ show: vi.fn() }),
}));

vi.mock('../components/common/AppIcon', () => ({ AppIcon: () => null }));
vi.mock('expo-linear-gradient', () => ({ LinearGradient: () => null }));
vi.mock('../components/AnimatedPressable', () => ({
  AnimatedPressable: (props: Record<string, unknown>) =>
    React.createElement(Pressable, props, props.children as React.ReactNode),
}));
vi.mock('../components/ConfirmationSheet', () => ({ ConfirmationSheet: () => null }));
vi.mock('../components/support/SupportEvidenceFileList', () => ({ SupportEvidenceFileList: () => null }));
vi.mock('../hooks/support/useSupportEvidenceFiles', () => ({
  useSupportEvidenceFiles: () => ({
    files: [],
    isUploading: false,
    uploadedUrls: [],
    uploadedFileIds: [],
    hasFailedFiles: false,
    canAdd: true,
    remainingSlots: 3,
    pickPhotos: vi.fn(async () => {}),
    takePhoto: vi.fn(async () => {}),
    pickDocument: vi.fn(async () => {}),
    retryFile: vi.fn(),
    removeFile: vi.fn(),
  }),
}));
vi.mock('../components/AppRefreshControl', () => ({ AppRefreshControl: () => null }));
vi.mock('../platform/keyboard/KeyboardProvider', () => ({
  KeyboardAwareScrollView: ({ children }: { children?: React.ReactNode }) =>
    React.createElement(React.Fragment, null, children),
}));
vi.mock('../components/flagship', () => ({
  FlagshipScreen: ({ children }: { children?: React.ReactNode }) =>
    React.createElement(React.Fragment, null, children),
  FlagshipHeader: () => null,
}));

import BuyerProtectionScreen from '../screens/BuyerProtectionScreen';
import type { BuyerProtectionInfo, PolicyDocument } from '../services/commerceApi';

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

const PROTECTION_COVERED: BuyerProtectionInfo = {
  orderId: 'ord_1',
  feeGbpMinor: 250,
  status: 'covered',
  coverageAmountGbpMinor: 12000,
  eligibleUntil: '2027-01-14T00:00:00.000Z',
  claims: [],
};

const PROTECTION_NOT_COVERED: BuyerProtectionInfo = {
  ...PROTECTION_COVERED,
  feeGbpMinor: 0,
  status: 'not_covered',
};

const POLICY: PolicyDocument = {
  policyKey: 'buyer_protection',
  version: 1,
  title: 'Buyer Protection',
  summary:
    'Items covered by Thryftverse Buyer Protection. If your item doesn’t arrive or doesn’t match the description, you may be eligible for a refund.',
  body: 'Full policy body.',
  publishedAt: '2026-01-01T00:00:00.000Z',
};

const textOf = (tree: TestRenderer.ReactTestRenderer): string[] => {
  const out: string[] = [];
  const walk = (node: unknown): void => {
    if (typeof node === 'string') { out.push(node); return; }
    if (Array.isArray(node)) { node.forEach(walk); return; }
    if (node && typeof node === 'object') {
      const children = (node as { children?: unknown }).children;
      if (Array.isArray(children)) children.forEach(walk);
    }
  };
  walk(tree.toJSON());
  return out;
};

const navigation = { goBack: vi.fn(), navigate: vi.fn() };
const route = { params: { orderId: 'ord_1' } } as never;

async function renderScreen(
  protection: BuyerProtectionInfo,
  policyResult: PolicyDocument | null | 'reject'
): Promise<TestRenderer.ReactTestRenderer> {
  api.fetchBuyerProtection.mockResolvedValue(protection);
  if (policyResult === 'reject') {
    api.fetchPolicyDocument.mockRejectedValue(new Error('Network request failed'));
  } else {
    api.fetchPolicyDocument.mockResolvedValue(policyResult);
  }

  let tree: TestRenderer.ReactTestRenderer | null = null;
  await act(async () => {
    tree = TestRenderer.create(
      React.createElement(BuyerProtectionScreen, { navigation: navigation as never, route })
    );
  });
  // Flush the load effects (protection + policy fetches resolve).
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
  return tree!;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('coverage state — the dominant object renders from real facts', () => {
  it('covered: status, coverage figure, window and fee all render', async () => {
    const tree = await renderScreen(PROTECTION_COVERED, POLICY);
    const text = textOf(tree);

    expect(text).toContain(t('buyerProtection.protected'));
    // The coverage ceiling is the panel's dominant fact — £120.00 from the
    // order's coverageAmountGbpMinor (12000 minor).
    expect(text).toContain('£120.00');
    expect(text.join(' ')).toContain('Covered until');
    expect(text).toContain(t('buyerProtection.feePaid'));
    expect(text).toContain('£2.50');

    // The claim path is the real action on the benefit surface.
    expect(text).toContain(t('buyerProtection.fileClaim'));

    // The coverage panel is the one dominant non-media panel — the old
    // settings-row composition (coverage details section) is gone. The key
    // is retired from the catalogue (wave 94 dead-key hygiene), so the
    // assertion names the copy itself — the lock survives the key's removal.
    expect(text).not.toContain('Coverage details');
    act(() => { tree.unmount(); });
  });

  it('not_covered degrades honestly — no coverage figure, window, policy or claim action', async () => {
    const tree = await renderScreen(PROTECTION_NOT_COVERED, POLICY);
    const text = textOf(tree);

    expect(text).toContain(t('buyerProtection.notCoveredTitle'));
    expect(text).toContain(t('buyerProtection.noFeePaid'));

    // Fail-closed: no fee, no coverage claim — the surface states the
    // negative and offers no benefit it cannot evidence.
    expect(text).not.toContain('£120.00');
    expect(text.join(' ')).not.toContain('Covered until');
    expect(text).not.toContain(t('buyerProtection.protected'));
    expect(text).not.toContain(t('buyerProtection.fileClaim'));
    // The policy block describes coverage terms — it does not render on an
    // order that has no coverage.
    expect(text).not.toContain(POLICY.summary);
    act(() => { tree.unmount(); });
  });

  it('the unevidenced marketing checklist is gone', async () => {
    const tree = await renderScreen(PROTECTION_COVERED, POLICY);
    const text = textOf(tree);
    // The published policy states "doesn't arrive or doesn't match the
    // description" — the old hardcoded rows asserted counterfeit and damaged
    // coverage the policy does not state. They render nowhere. Their
    // catalogue keys are retired (wave 94 dead-key hygiene), so the
    // assertions name the copy itself — the lock survives the keys' removal.
    expect(text).not.toContain("What's covered");
    expect(text).not.toContain('Counterfeit or fake items');
    expect(text).not.toContain('Damaged in transit');
    act(() => { tree.unmount(); });
  });
});

describe('server-stated policy — fail-closed disclosure channel', () => {
  it('renders the published policy summary when the row exists', async () => {
    const tree = await renderScreen(PROTECTION_COVERED, POLICY);
    const summary = tree.root.findAll(
      (node) => typeof node.type === 'string' && node.props.testID === 'protection-policy-summary'
    )[0];
    expect(summary, 'policy summary block is missing').toBeTruthy();
    expect(textOf(tree)).toContain(POLICY.summary);
    act(() => { tree.unmount(); });
  });

  it('no published row (404 → null) hides the block — protection facts still render', async () => {
    const tree = await renderScreen(PROTECTION_COVERED, null);
    const text = textOf(tree);
    expect(
      tree.root.findAll(
        (node) => typeof node.type === 'string' && node.props.testID === 'protection-policy-summary'
      ).length
    ).toBe(0);
    // The order's own facts are never held hostage to the policy document.
    expect(text).toContain(t('buyerProtection.protected'));
    expect(text).toContain('£120.00');
    act(() => { tree.unmount(); });
  });

  it('a failed policy fetch hides the block and never errors the screen', async () => {
    const tree = await renderScreen(PROTECTION_COVERED, 'reject');
    const text = textOf(tree);
    expect(text).toContain(t('buyerProtection.protected'));
    expect(text).toContain('£120.00');
    expect(
      tree.root.findAll(
        (node) => typeof node.type === 'string' && node.props.testID === 'protection-policy-summary'
      ).length
    ).toBe(0);
    act(() => { tree.unmount(); });
  });
});

describe('claims history — demoted below the benefit surface', () => {
  it('renders real claim rows and verbatim unknown statuses', async () => {
    const protection: BuyerProtectionInfo = {
      ...PROTECTION_COVERED,
      claims: [
        {
          ticketId: 'tkt_1',
          topicId: 'buyer_protection_claim',
          topicLabel: 'Item not as described',
          status: 'open',
          createdAt: '2026-12-01T00:00:00.000Z',
        },
        {
          ticketId: 'tkt_2',
          topicId: 'buyer_protection',
          topicLabel: 'Protection request',
          status: 'weird_new_status',
          createdAt: '2026-11-01T00:00:00.000Z',
        },
      ],
    };
    const tree = await renderScreen(protection, POLICY);
    const text = textOf(tree);
    expect(text).toContain('Item not as described');
    expect(text).toContain(t('state.open'));
    // Unknown statuses render verbatim, never a wrong label (the
    // supportTrustContract guard, held at the rendered level).
    expect(text).toContain('weird new status');
    act(() => { tree.unmount(); });
  });
});