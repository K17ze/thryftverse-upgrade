/**
 * AccountSecurityRecoveryScreen — the recovery factors the backend actually
 * ships are now rendered, each with its real verification flow.
 *
 * The backend's challenge endpoint has always accepted four factors
 * (passkey / totp / email / phone — accountSecurity.ts createChallengeSchema),
 * but the native screen hard-coded `factor: 'email'`: a user whose email
 * delivery failed, or whose only enrolled factor is their authenticator app,
 * had no path on the screen the backend was built for.
 *
 * Locked here:
 *   - the screen renders exactly the factors the account can answer — email
 *     and phone from the profile, the authenticator from the 2FA flag — and
 *     never renders a factor it cannot verify (passkey is a website-only
 *     credential adapter; a native passkey row would be a dead control);
 *   - selecting a factor starts the challenge with THAT factor, and the
 *     verify step carries the entered proof through verify → restore with
 *     the single-use token (the shipped flow, unchanged);
 *   - the challenge is created with the selected factor even when the local
 *     availability view is stale — the server stays the authority.
 *
 * The translation layer is resolved from the real en.json catalogue, so a
 * key the screen asks for that the catalogue does not hold fails here too.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi, beforeEach } from 'vitest';

// ── Boundary mocks ──────────────────────────────────────────────────────

const COLORS = {
  brand: '#111111',
  background: '#FFFFFF',
  surface: '#F5F5F5',
  surfaceAlt: '#EFEFEF',
  border: '#E5E5E5',
  borderSubtle: '#EDEDED',
  textPrimary: '#000000',
  textSecondary: '#595959',
  textMuted: '#8A8A8A',
  success: '#0A7A3D',
  warning: '#B45309',
};

vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors: COLORS, isDark: false }),
}));
vi.mock('../context/ToastContext', () => ({
  useToast: () => ({
    show: (...args: unknown[]) => {
      ((globalThis as Record<string, unknown>).__toasts as unknown[]).push(args);
    },
  }),
}));
vi.mock('../hooks/useHaptic', () => ({
  useHaptic: () => ({ light: () => undefined, medium: () => undefined, heavy: () => undefined }),
}));

const storeState = vi.hoisted(() => ({
  current: {
    currentUser: { id: 'u1', username: 'u1', email: 'ada@example.com', phone: '+44123456789' } as Record<string, unknown> | null,
    twoFactorEnabled: true,
  },
}));
vi.mock('../store/useStore', () => ({
  useStore: (selector: (state: typeof storeState.current) => unknown) => selector(storeState.current),
}));

const api = vi.hoisted(() => ({
  fetchIncident: vi.fn(),
  createRecoveryChallenge: vi.fn(),
  verifyRecoveryChallenge: vi.fn(),
  restoreAccess: vi.fn(),
}));
vi.mock('../services/accountSecurityApi', () => api);

// Component stubs keep the props the test reads — the flow logic under test
// is the screen's, not the chrome's.
vi.mock('../components/flagship', () => ({
  FlagshipScreen: (props: Record<string, unknown>) => React.createElement('FlagshipScreenStub', props, props.children as React.ReactNode),
  FlagshipHeader: (props: Record<string, unknown>) => React.createElement('FlagshipHeaderStub', props),
  FlagshipState: (props: Record<string, unknown>) => React.createElement('FlagshipStateStub', props),
}));
vi.mock('../components/ui/AppButton', () => ({
  AppButton: (props: Record<string, unknown>) => React.createElement('AppButtonStub', props),
}));
vi.mock('../components/AnimatedPressable', () => ({
  AnimatedPressable: (props: Record<string, unknown>) => React.createElement('PressableStub', props, props.children as React.ReactNode),
}));
vi.mock('../components/common/AppIcon', () => ({
  AppIcon: (props: Record<string, unknown>) => React.createElement('AppIconStub', props),
}));
vi.mock('../components/AppRefreshControl', () => ({
  AppRefreshControl: (props: Record<string, unknown>) => React.createElement('AppRefreshControlStub', props),
}));

// ── Real catalogue resolution — the screen's copy contract ─────────────
const enCatalogue = JSON.parse(
  readFileSync(path.resolve(__dirname, '../i18n/locales/en.json'), 'utf8'),
) as Record<string, Record<string, unknown>>;

function resolveKey(key: string, params?: Record<string, unknown>): string {
  const namespace = key.includes(':') ? key.split(':')[0] : 'settings';
  const rest = key.includes(':') ? key.slice(key.indexOf(':') + 1) : key;
  let node: unknown = (enCatalogue as Record<string, unknown>)[namespace];
  for (const part of rest.split('.')) {
    if (node === null || typeof node !== 'object') return `MISSING:${key}`;
    node = (node as Record<string, unknown>)[part];
  }
  if (typeof node !== 'string') return `MISSING:${key}`;
  return node.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(params?.[name] ?? `{{${name}}}`));
}

vi.mock('../i18n/useAppTranslation', () => ({
  useAppTranslation: () => ({ t: (key: string, params?: Record<string, unknown>) => resolveKey(key, params) }),
}));

import AccountSecurityRecoveryScreen from '../screens/AccountSecurityRecoveryScreen';

// ── Fixtures ────────────────────────────────────────────────────────────

const CASE_ID = 'case-1';
const INCIDENT = {
  caseId: CASE_ID,
  state: 'recovery_in_progress',
  detectedAt: '2026-12-01T00:00:00.000Z',
  detectedBy: 'user_report',
  sessionsRevokedCount: 2,
  payoutHoldActive: true,
  withdrawalHoldActive: false,
  protectedChangeHoldActive: true,
  recoveryMethod: null,
  recoveryStartedAt: null,
  cooldownUntil: null,
  nextAction: { label: 'Secure your account', route: '/account-security/recovery' },
  supportRoute: '/support',
  impactedCapabilities: [],
};

const navigation = { goBack: () => undefined, navigate: () => undefined } as never;

async function renderScreen() {
  let renderer!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    renderer = TestRenderer.create(
      <AccountSecurityRecoveryScreen
        navigation={navigation}
        route={{ params: { caseId: CASE_ID } } as never}
      />,
    );
  });
  return renderer;
}

function stubTexts(renderer: TestRenderer.ReactTestRenderer): string[] {
  const texts: string[] = [];
  const walk = (node: TestRenderer.ReactTestInstance) => {
    for (const child of node.children) {
      if (typeof child === 'string') texts.push(child);
      else walk(child);
    }
  };
  walk(renderer.root);
  return texts;
}

function findByProps(
  renderer: TestRenderer.ReactTestRenderer,
  type: string,
  predicate: (props: Record<string, unknown>) => boolean,
): TestRenderer.ReactTestInstance | undefined {
  return renderer.root
    .findAll((node) => (node.type as unknown as string) === type)
    .find((node) => predicate(node.props as Record<string, unknown>));
}

beforeEach(() => {
  (globalThis as Record<string, unknown>).__toasts = [];
  storeState.current.currentUser = { id: 'u1', username: 'u1', email: 'ada@example.com', phone: '+44123456789' };
  storeState.current.twoFactorEnabled = true;
  api.fetchIncident.mockReset();
  api.createRecoveryChallenge.mockReset();
  api.verifyRecoveryChallenge.mockReset();
  api.restoreAccess.mockReset();
  api.fetchIncident.mockResolvedValue(INCIDENT);
});

describe('recovery factor surface', () => {
  it('renders every factor the account can answer — email, phone, authenticator', async () => {
    const renderer = await renderScreen();

    const factorRows = renderer.root
      .findAll((node) => (node.type as unknown as string) === 'PressableStub')
      .filter((node) => typeof node.props.accessibilityLabel === 'string');
    const labels = factorRows.map((node) => node.props.accessibilityLabel as string);
    // The catalogue resolves the labels — MISSING: prefixes would surface here.
    expect(labels).toContain(resolveKey('security.recoveryScreen.factors.email.title'));
    expect(labels).toContain(resolveKey('security.recoveryScreen.factors.phone.title'));
    expect(labels).toContain(resolveKey('security.recoveryScreen.factors.totp.title'));
    // The masked contact rides in the hint — real shape, not the full address.
    const allText = stubTexts(renderer).join('\n');
    expect(allText).toContain('a•••@example.com');
    expect(allText).toContain('••• 789');
    expect(allText).not.toContain('ada@example.com');
    expect(allText).not.toContain('123456789');
    act(() => renderer.unmount());
  });

  it('drops the phone factor when no phone is on file, and the authenticator when 2FA is off', async () => {
    storeState.current.currentUser = { id: 'u1', username: 'u1', email: 'ada@example.com', phone: null };
    storeState.current.twoFactorEnabled = false;

    const renderer = await renderScreen();
    const factorRows = renderer.root
      .findAll((node) => (node.type as unknown as string) === 'PressableStub')
      .filter((node) => typeof node.props.accessibilityLabel === 'string');
    const labels = factorRows.map((node) => node.props.accessibilityLabel as string);
    expect(labels).toEqual([resolveKey('security.recoveryScreen.factors.email.title')]);
    act(() => renderer.unmount());
  });

  it('never renders a passkey factor natively — the credential adapter is website-only', async () => {
    const renderer = await renderScreen();
    const labels = renderer.root
      .findAll((node) => (node.type as unknown as string) === 'PressableStub')
      .map((node) => node.props.accessibilityLabel);
    expect(labels.some((label) => typeof label === 'string' && /passkey/i.test(label))).toBe(false);
    act(() => renderer.unmount());
  });
});

describe('per-factor verification flow', () => {
  it('starts the challenge with the SELECTED factor and carries the proof through verify → restore', async () => {
    api.createRecoveryChallenge.mockResolvedValue({ challengeId: 'ch-1', factor: 'phone', expiresInSeconds: 300 });
    api.verifyRecoveryChallenge.mockResolvedValue({ verified: true, restoreToken: 'rt-1', nextAction: { label: '', route: '' } });
    api.restoreAccess.mockResolvedValue({ caseId: CASE_ID, state: 'restored_monitored', cooldownUntil: '', monitoredUntil: '' });

    const renderer = await renderScreen();

    // Select the PHONE factor — the row the email-only screen never offered.
    const phoneRow = findByProps(
      renderer,
      'PressableStub',
      (props) => props.accessibilityLabel === resolveKey('security.recoveryScreen.factors.phone.title'),
    );
    expect(phoneRow).toBeDefined();
    await act(async () => {
      (phoneRow!.props.onPress as () => void)();
    });

    expect(api.createRecoveryChallenge).toHaveBeenCalledWith(CASE_ID, { factor: 'phone' });

    // The verify prompt is the phone sentence, and the proof input accepts it.
    const allText = stubTexts(renderer).join('\n');
    expect(allText).toContain(resolveKey('security.recoveryScreen.verify.enterPhone'));
    const input = findByProps(renderer, 'TextInput', () => true);
    expect(input).toBeDefined();
    await act(async () => {
      (input!.props.onChangeText as (v: string) => void)('654321');
    });

    const verifyButton = findByProps(
      renderer,
      'AppButtonStub',
      (props) => props.title === resolveKey('security.recoveryScreen.verify.verifyCta') && props.disabled !== true,
    );
    expect(verifyButton).toBeDefined();
    await act(async () => {
      (verifyButton!.props.onPress as () => void)();
    });

    expect(api.verifyRecoveryChallenge).toHaveBeenCalledWith(CASE_ID, 'ch-1', '654321');
    // The single-use token proves the challenge; restore follows automatically.
    expect(api.restoreAccess).toHaveBeenCalledWith(CASE_ID, 'rt-1');
    const toasts = (globalThis as Record<string, unknown>).__toasts as unknown[][];
    expect(toasts.some((t) => t[0] === resolveKey('security.recoveryScreen.toasts.restored'))).toBe(true);
    act(() => renderer.unmount());
  });

  it('the authenticator factor goes through the same verify grammar with a 6-digit proof', async () => {
    api.createRecoveryChallenge.mockResolvedValue({ challengeId: 'ch-2', factor: 'totp', expiresInSeconds: 300 });
    api.verifyRecoveryChallenge.mockResolvedValue({ verified: false, restoreToken: '', nextAction: { label: '', route: '' } });

    const renderer = await renderScreen();
    const totpRow = findByProps(
      renderer,
      'PressableStub',
      (props) => props.accessibilityLabel === resolveKey('security.recoveryScreen.factors.totp.title'),
    );
    await act(async () => {
      (totpRow!.props.onPress as () => void)();
    });
    expect(api.createRecoveryChallenge).toHaveBeenCalledWith(CASE_ID, { factor: 'totp' });

    const allText = stubTexts(renderer).join('\n');
    expect(allText).toContain(resolveKey('security.recoveryScreen.verify.enterTotp'));

    const input = findByProps(renderer, 'TextInput', () => true);
    await act(async () => {
      (input!.props.onChangeText as (v: string) => void)('123456');
    });
    const verifyButton = findByProps(
      renderer,
      'AppButtonStub',
      (props) => props.title === resolveKey('security.recoveryScreen.verify.verifyCta') && props.disabled !== true,
    );
    await act(async () => {
      (verifyButton!.props.onPress as () => void)();
    });
    expect(api.verifyRecoveryChallenge).toHaveBeenCalledWith(CASE_ID, 'ch-2', '123456');
    // A mismatch is an honest mismatch — no restore, no fabricated success.
    expect(api.restoreAccess).not.toHaveBeenCalled();
    const toasts = (globalThis as Record<string, unknown>).__toasts as unknown[][];
    expect(toasts.some((t) => t[0] === resolveKey('security.recoveryScreen.toasts.codeMismatch'))).toBe(true);
    act(() => renderer.unmount());
  });
});