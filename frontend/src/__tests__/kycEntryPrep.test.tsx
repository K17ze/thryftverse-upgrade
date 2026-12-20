/**
 * kycEntryPrep.test.tsx
 *
 * The KYC entry surface's quiet primer (Coinbase document-capture Prep
 * grammar). The contract under test:
 *
 *  1. The entry form states what the provider contract actually requires —
 *     a photo ID and a live face scan — mirroring the case row this screen
 *     creates: required_checks ['document', 'liveness'] (kycSession.ts) with
 *     require_matching_selfie (kycProvider.ts).
 *  2. Nothing is invented: no document types are enumerated (the provider
 *     config does not enumerate them), no proof-of-address or residence
 *     requirements appear. The negative lock is the fail-closed evidence —
 *     a requirement the config does not state must render nowhere.
 *  3. The primer belongs to the entry surface only: a verified user never
 *     sees it.
 *
 * Harness: the screen's status boundary is mocked (fetchKycStatus), the
 * store and connectivity are mocked, real i18n resolves the copy.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { Pressable } from 'react-native';
import { describe, expect, it, vi, beforeEach } from 'vitest';
// Side-effect import: initializes i18next with the real catalogues.
import '../i18n/i18n';

const compliance = vi.hoisted(() => ({
  fetchKycStatus: vi.fn(),
  createKycSession: vi.fn(),
}));

vi.mock('../services/complianceApi', () => ({
  fetchKycStatus: compliance.fetchKycStatus,
  createKycSession: compliance.createKycSession,
}));

vi.mock('../store/useStore', () => ({
  useStore: (selector: (state: Record<string, unknown>) => unknown) =>
    selector({
      currentUser: { id: 'usr_1', username: 'member_1' },
      updateCoOwnCompliance: vi.fn(),
    }),
}));

vi.mock('../hooks/useConnectivity', () => ({
  useConnectivity: () => ({ isOffline: false }),
}));

vi.mock('../hooks/useHaptic', () => ({
  useHaptic: () => ({ light: vi.fn(), medium: vi.fn(), heavy: vi.fn(), selection: vi.fn(), error: vi.fn() }),
}));

vi.mock('../context/ToastContext', () => ({
  useToast: () => ({ show: vi.fn() }),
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
      dangerSubtle: '#fdecec',
      successText: '#008855',
      successSubtle: '#e8f5e9',
      warningText: '#996600',
      warningSubtle: '#fff8e1',
      input: '#f5f5f5',
    },
    isDark: false,
  }),
}));

vi.mock('../components/common/AppIcon', () => ({ AppIcon: () => null }));
vi.mock('expo-linear-gradient', () => ({ LinearGradient: () => null }));
vi.mock('../components/AnimatedPressable', () => ({
  AnimatedPressable: (props: Record<string, unknown>) =>
    React.createElement(Pressable, props, props.children as React.ReactNode),
}));
vi.mock('../components/flagship', () => ({
  FlagshipScreen: ({ children }: { children?: React.ReactNode }) =>
    React.createElement(React.Fragment, null, children),
  FlagshipHeader: () => null,
  FlagshipState: () => null,
}));

import KYCVerificationScreen from '../screens/KYCVerificationScreen';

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

async function renderScreen(status: string): Promise<TestRenderer.ReactTestRenderer> {
  compliance.fetchKycStatus.mockResolvedValue({
    ok: true,
    kycStatus: {
      status,
      level: 'none',
      vendor: null,
      documentStatus: 'unsubmitted',
      livenessStatus: 'unsubmitted',
      tradingEnabled: false,
    },
  });

  let tree: TestRenderer.ReactTestRenderer | null = null;
  await act(async () => {
    tree = TestRenderer.create(
      React.createElement(KYCVerificationScreen, { navigation: navigation as never, route: { params: {} } } as never)
    );
  });
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
  return tree!;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('KYC entry primer — what the provider contract actually requires', () => {
  it('states the two required checks: a photo ID and a live face scan', async () => {
    const tree = await renderScreen('not_started');
    const text = textOf(tree);

    expect(text).toContain("What you'll need");
    expect(text).toContain('A photo ID');
    expect(text).toContain('A live face scan');

    // The primer is a real block on the entry surface.
    const block = tree.root.findAll(
      (node) => typeof node.type === 'string' && node.props.testID === 'kyc-prep-block'
    )[0];
    expect(block, 'prep block is missing from the entry form').toBeTruthy();
    act(() => { tree.unmount(); });
  });

  it('invents no requirement the provider config does not state', async () => {
    const tree = await renderScreen('not_started');
    const joined = textOf(tree).join(' ').toLowerCase();

    // The provider config (kycProvider.ts / kycSession.ts) states required
    // checks ['document', 'liveness'] and nothing else — no document types,
    // no address or residence proof. Those strings must render nowhere on
    // the entry surface. ('document'/'selfie' legitimately appear in the
    // Stripe privacy note, so they are not on this list.)
    for (const forbidden of [
      'passport',
      'driving licence',
      'driving license',
      'proof of address',
      'utility bill',
      'bank statement',
      'payslip',
      'residence permit',
    ]) {
      expect(joined, `invented requirement leaked: ${forbidden}`).not.toContain(forbidden);
    }
    act(() => { tree.unmount(); });
  });

  it('belongs to the entry surface only — a verified user never sees it', async () => {
    const tree = await renderScreen('verified');
    expect(
      tree.root.findAll(
        (node) => typeof node.type === 'string' && node.props.testID === 'kyc-prep-block'
      ).length
    ).toBe(0);
    const text = textOf(tree);
    expect(text).not.toContain('A photo ID');
    expect(text).not.toContain('A live face scan');
    act(() => { tree.unmount(); });
  });
});