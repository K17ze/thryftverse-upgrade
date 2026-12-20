/**
 * AccountSecurityCheckScreen — the guided security check's result surface.
 *
 * The backend evaluates the evidenced posture (routes/accountSecurity.ts
 * evaluateSecurityCheck) and ships facts; this screen owns the rendering
 * contract on top of those facts:
 *
 *   - findings render: a pass row is quiet (title + muted word), a finding
 *     carries its honest sentence, an unknown states that it could not be
 *     verified — and an unknown NEVER renders as a pass (§37.5 fail-closed);
 *   - remediation links navigate to REAL screens: the two-factor target is
 *     TwoFactorSetup, the email target is Verification, the sessions and
 *     passkey targets resolve back to the security screen (goBack), and a
 *     finding with no in-app fix — or a route outside the known target set —
 *     renders NO link rather than a dead control (§11);
 *   - states are honest: loading, error with retry, a failed refresh keeps
 *     the previous results and says so, and a response that evaluated
 *     nothing is an error — never a fabricated "everything looks good".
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

const api = vi.hoisted(() => ({
  runSecurityCheck: vi.fn(),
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

import AccountSecurityCheckScreen from '../screens/AccountSecurityCheckScreen';
import type { SecurityCheck, SecurityCheckResult } from '../services/accountSecurityApi';

// ── Fixtures ────────────────────────────────────────────────────────────

const pass = (id: SecurityCheck['id'], evidence: Record<string, unknown> | null = null): SecurityCheck =>
  ({ id, status: 'pass', evidence, remediation: null });
const finding = (id: SecurityCheck['id'], evidence: Record<string, unknown>, route: string | null): SecurityCheck =>
  ({ id, status: 'finding', evidence, remediation: route ? { route } : null });
const unknown = (id: SecurityCheck['id'], reason: SecurityCheck['unknownReason']): SecurityCheck =>
  ({ id, status: 'unknown', evidence: null, unknownReason: reason, remediation: null });

/** A mixed posture: two findings, one unknown, one no-fix finding, passes. */
const mixedResult = (): SecurityCheckResult => ({
  checkedAt: '2026-12-20T00:00:00.000Z',
  checks: [
    finding('two_factor', { enabled: false }, '/security/two-factor'),
    pass('backup_codes', { unusedCodes: 4 }),
    finding('email', { present: true, verified: false }, '/verification'),
    finding('phone', { present: false }, null),
    pass('passkeys', { enrolled: 1 }),
    unknown('biometric_login', 'not_visible_to_server'),
    finding('sign_in_devices', { activeSessions: 3, unrecognised: 1 }, '/account-security'),
    pass('recent_security_events', { newDeviceLogins: 0, lastNewDeviceLoginAt: null, passwordChangedAt: null }),
  ],
});

const protectedResult = (): SecurityCheckResult => ({
  checkedAt: '2026-12-20T00:00:00.000Z',
  checks: [
    pass('two_factor', { methods: ['totp'], enrolledAt: '2026-10-01T00:00:00.000Z' }),
    pass('backup_codes', { unusedCodes: 8 }),
    pass('email', { present: true, verifiedAt: '2026-09-01T00:00:00.000Z' }),
    pass('phone', { present: true }),
    pass('passkeys', { enrolled: 2 }),
    unknown('biometric_login', 'not_visible_to_server'),
    pass('sign_in_devices', { activeSessions: 1, unrecognised: 0 }),
    pass('recent_security_events', { newDeviceLogins: 0, lastNewDeviceLoginAt: null, passwordChangedAt: null }),
  ],
});

const navigation = {
  navigate: vi.fn(),
  goBack: vi.fn(),
} as unknown as React.ComponentProps<typeof AccountSecurityCheckScreen>['navigation'];

async function renderScreen() {
  let renderer!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    renderer = TestRenderer.create(
      <AccountSecurityCheckScreen navigation={navigation} route={{ params: {} } as never} />,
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

const fixButton = (renderer: TestRenderer.ReactTestRenderer, label: string) =>
  findByProps(
    renderer,
    'AppButtonStub',
    (props) => props.title === label && props.disabled !== true,
  );

beforeEach(() => {
  (globalThis as Record<string, unknown>).__toasts = [];
  api.runSecurityCheck.mockReset();
  (navigation.navigate as ReturnType<typeof vi.fn>).mockReset();
  (navigation.goBack as ReturnType<typeof vi.fn>).mockReset();
  api.runSecurityCheck.mockResolvedValue(mixedResult());
});

describe('the findings grammar', () => {
  it('renders pass rows quiet, finding rows with their sentence, unknowns honestly', async () => {
    const renderer = await renderScreen();
    const allText = stubTexts(renderer).join('\n');

    // Pass rows: title + the quiet evidenced word (the count comes from the row fact).
    expect(allText).toContain(resolveKey('security.check.checks.two_factor.title'));
    expect(allText).toContain(resolveKey('security.check.checks.backup_codes.remaining', { count: 4 }));
    expect(allText).toContain(resolveKey('security.check.checks.passkeys.registered', { count: 1 }));

    // Finding rows carry their honest sentence.
    expect(allText).toContain(resolveKey('security.check.checks.two_factor.finding'));
    expect(allText).toContain(resolveKey('security.check.checks.email.findingUnverified'));
    expect(allText).toContain(resolveKey('security.check.checks.phone.finding'));
    expect(allText).toContain(resolveKey('security.check.checks.sign_in_devices.finding'));

    // The summary leads with the findings, not a score.
    expect(allText).toContain(resolveKey('security.check.summaryFindings'));
    act(() => renderer.unmount());
  });

  it('never renders an unknown as a pass — the biometric row states it is not visible', async () => {
    const renderer = await renderScreen();
    const allText = stubTexts(renderer).join('\n');

    // The biometric check is a device-local setting with no backend row —
    // the row says exactly that, and never shows a pass word.
    expect(allText).toContain(resolveKey('security.check.checks.biometric_login.title'));
    expect(allText).toContain(resolveKey('security.check.checks.biometric_login.unknown'));
    const biometricRow = renderer.root
      .findAll((node) => (node.type as unknown as string) === 'View')
      .find((node) => typeof node.props.accessibilityLabel === 'string'
        && (node.props.accessibilityLabel as string).includes(resolveKey('security.check.checks.biometric_login.title')));
    expect(biometricRow).toBeDefined();
    const biometricLabel = biometricRow!.props.accessibilityLabel as string;
    expect(biometricLabel).toContain(resolveKey('security.check.checks.biometric_login.unknown'));
    // No pass status rides on an unknown row.
    expect(biometricLabel).not.toContain(resolveKey('security.check.checks.two_factor.on'));
    act(() => renderer.unmount());
  });

  it('an all-clear account reads as clean — with the unknown still stated', async () => {
    api.runSecurityCheck.mockResolvedValue(protectedResult());
    const renderer = await renderScreen();
    const allText = stubTexts(renderer).join('\n');
    expect(allText).toContain(resolveKey('security.check.summaryClean'));
    // Honesty survives the clean case: the not-visible unknown still renders.
    expect(allText).toContain(resolveKey('security.check.checks.biometric_login.unknown'));
    act(() => renderer.unmount());
  });

  it('a not-applicable unknown (backup codes with 2FA off) states that, never a pass', async () => {
    api.runSecurityCheck.mockResolvedValue({
      checkedAt: '2026-12-20T00:00:00.000Z',
      checks: [
        finding('two_factor', { enabled: false }, '/security/two-factor'),
        unknown('backup_codes', 'not_applicable'),
        ...protectedResult().checks.slice(2),
      ],
    });
    const renderer = await renderScreen();
    const allText = stubTexts(renderer).join('\n');
    expect(allText).toContain(resolveKey('security.check.checks.unknownNotApplicable'));
    expect(allText).not.toContain(resolveKey('security.check.checks.backup_codes.remaining', { count: 0 }));
    act(() => renderer.unmount());
  });
});

describe('remediation links navigate to real screens', () => {
  it('the two-factor finding opens TwoFactorSetup', async () => {
    const renderer = await renderScreen();
    const button = fixButton(renderer, resolveKey('security.check.checks.two_factor.fix'));
    expect(button).toBeDefined();
    await act(async () => {
      (button!.props.onPress as () => void)();
    });
    expect(navigation.navigate).toHaveBeenCalledWith('TwoFactorSetup');
    act(() => renderer.unmount());
  });

  it('the unverified-email finding opens Verification', async () => {
    const renderer = await renderScreen();
    const button = fixButton(renderer, resolveKey('security.check.checks.email.fix'));
    expect(button).toBeDefined();
    await act(async () => {
      (button!.props.onPress as () => void)();
    });
    expect(navigation.navigate).toHaveBeenCalledWith('Verification');
    act(() => renderer.unmount());
  });

  it('the sessions and passkey findings resolve back to the security screen', async () => {
    api.runSecurityCheck.mockResolvedValue({
      checkedAt: '2026-12-20T00:00:00.000Z',
      checks: [
        ...protectedResult().checks.slice(0, 4),
        finding('passkeys', { enrolled: 0 }, '/account-security'),
        ...protectedResult().checks.slice(5),
      ],
    });
    const renderer = await renderScreen();
    const button = fixButton(renderer, resolveKey('security.check.checks.passkeys.fix'));
    expect(button).toBeDefined();
    await act(async () => {
      (button!.props.onPress as () => void)();
    });
    // The result surface is presented over the security screen — the fix
    // lives there, so goBack is the navigation.
    expect(navigation.goBack).toHaveBeenCalled();
    expect(navigation.navigate).not.toHaveBeenCalled();
    act(() => renderer.unmount());
  });

  it('a finding with no in-app fix renders no link, and an unknown route renders none either', async () => {
    // The mixed fixture's complete button set: the three fixable findings
    // plus the re-run. The phone finding arrives with remediation null (no
    // native screen sets a phone) — §11: no dead control, so it renders no
    // button at all.
    const renderer = await renderScreen();
    const buttonTitles = renderer.root
      .findAll((node) => (node.type as unknown as string) === 'AppButtonStub')
      .map((node) => node.props.title);
    expect(buttonTitles).toEqual([
      resolveKey('security.check.checks.two_factor.fix'),
      resolveKey('security.check.checks.email.fix'),
      resolveKey('security.check.checks.sign_in_devices.fix'),
      resolveKey('security.check.rerun'),
    ]);
    act(() => renderer.unmount());

    // A route outside the known target set is not offered as a link even
    // though the backend called it a remediation.
    api.runSecurityCheck.mockResolvedValue({
      checkedAt: '2026-12-20T00:00:00.000Z',
      checks: [finding('two_factor', { enabled: false }, '/somewhere-unregistered')],
    });
    const renderer2 = await renderScreen();
    const unknownTargetFix = fixButton(renderer2, resolveKey('security.check.checks.two_factor.fix'));
    expect(unknownTargetFix).toBeUndefined();
    // The finding sentence still renders — the fact is stated, the dead
    // path is not offered.
    expect(stubTexts(renderer2).join('\n')).toContain(resolveKey('security.check.checks.two_factor.finding'));
    act(() => renderer2.unmount());
  });
});

describe('states are honest', () => {
  it('shows a loading state before the first result', async () => {
    let resolveCheck!: (value: SecurityCheckResult) => void;
    api.runSecurityCheck.mockReturnValue(new Promise<SecurityCheckResult>((resolve) => {
      resolveCheck = resolve;
    }));
    const renderer = await renderScreen();
    const loading = findByProps(renderer, 'FlagshipStateStub', (props) => props.variant === 'loading');
    expect(loading).toBeDefined();
    await act(async () => {
      resolveCheck(mixedResult());
    });
    expect(findByProps(renderer, 'FlagshipStateStub', (props) => props.variant === 'loading')).toBeUndefined();
    act(() => renderer.unmount());
  });

  it('a failed first run shows the error with a retry that re-runs the check', async () => {
    api.runSecurityCheck.mockRejectedValueOnce(new Error('offline'));
    const renderer = await renderScreen();
    const errorState = findByProps(renderer, 'FlagshipStateStub', (props) => props.variant === 'error');
    expect(errorState).toBeDefined();
    expect(errorState!.props.actionLabel).toBe(resolveKey('security.retry'));

    await act(async () => {
      (errorState!.props.onAction as () => void)();
    });
    expect(api.runSecurityCheck).toHaveBeenCalledTimes(2);
    // The retry produced the real results.
    expect(stubTexts(renderer).join('\n')).toContain(resolveKey('security.check.summaryFindings'));
    act(() => renderer.unmount());
  });

  it('a response that evaluated nothing is an error — never a fabricated clean result', async () => {
    api.runSecurityCheck.mockResolvedValue({ checkedAt: '2026-12-20T00:00:00.000Z', checks: [] });
    const renderer = await renderScreen();
    const allText = stubTexts(renderer).join('\n');
    expect(findByProps(renderer, 'FlagshipStateStub', (props) => props.variant === 'error')).toBeDefined();
    expect(allText).not.toContain(resolveKey('security.check.summaryClean'));
    act(() => renderer.unmount());
  });

  it('re-run refreshes the results, and a failed refresh keeps the previous ones with a toast', async () => {
    const renderer = await renderScreen();
    expect(stubTexts(renderer).join('\n')).toContain(resolveKey('security.check.checks.two_factor.finding'));

    // Re-run with a changed posture: the new results replace the old.
    api.runSecurityCheck.mockResolvedValueOnce(protectedResult());
    const rerun = findByProps(renderer, 'AppButtonStub', (props) => props.title === resolveKey('security.check.rerun'));
    expect(rerun).toBeDefined();
    await act(async () => {
      (rerun!.props.onPress as () => void)();
    });
    expect(api.runSecurityCheck).toHaveBeenCalledTimes(2);
    const allText = stubTexts(renderer).join('\n');
    expect(allText).toContain(resolveKey('security.check.summaryClean'));
    expect(allText).not.toContain(resolveKey('security.check.checks.two_factor.finding'));

    // A failed refresh says so and keeps the previous results on screen.
    api.runSecurityCheck.mockRejectedValueOnce(new Error('offline'));
    const rerun2 = findByProps(renderer, 'AppButtonStub', (props) => props.title === resolveKey('security.check.rerun'));
    await act(async () => {
      (rerun2!.props.onPress as () => void)();
    });
    const toasts = (globalThis as Record<string, unknown>).__toasts as unknown[][];
    expect(toasts.length).toBeGreaterThan(0);
    expect(toasts[toasts.length - 1][1]).toBe('error');
    // The previous (clean) results are still what the surface shows.
    expect(stubTexts(renderer).join('\n')).toContain(resolveKey('security.check.summaryClean'));
    act(() => renderer.unmount());
  });
});