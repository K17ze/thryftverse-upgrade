/**
 * Security-surface source contracts — the closure locks for the security
 * truth pass (recovery factors, backup codes, i18n, settings grammar,
 * biometric re-probe).
 *
 * Held here:
 *   1. i18n resolution: every t('…') key the recovery and biometric screens
 *      ask for exists in the English base catalogue (the fallback every
 *      other locale inherits — the security namespace is en-authored with
 *      per-key fallback, the convention this repair follows).
 *   2. No English-hardcoded user copy remains on those screens: the strings
 *      that used to be literals are gone from the sources.
 *   3. Grammar inheritance: AccountSecurityScreen renders its sections
 *      through SettingsSection (the locked settings grammar) and no longer
 *      hand-rolls the section View + sectionTitle style pair.
 *   4. Backup-code wiring: TwoFactorSetupScreen owns the regeneration flow
 *      (service import, phase render) and the one-time display's export
 *      action; the recovery phase still clears the codes on exit.
 *   5. Re-probe wiring: App.tsx's AppState foreground path calls the
 *      owner-layer re-probe and re-arms the pending flag on a definite
 *      absence — the decision logic itself is locked in
 *      biometricLoginGate.test.ts.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const SCREEN = (name: string) => path.resolve(__dirname, '../screens', name);
const en = JSON.parse(readFileSync(path.resolve(__dirname, '../i18n/locales/en.json'), 'utf8')) as Record<string, unknown>;

function resolveCatalogueKey(key: string): unknown {
  // Bare keys resolve in the screen's bound namespace ('settings'); an
  // explicit `ns:key` resolves in that namespace. Both screens bind
  // 'settings', so 'security.…' paths live under en.settings.security.
  const explicit = key.includes(':');
  const namespace = explicit ? key.split(':')[0] : 'settings';
  const rest = (explicit ? key.slice(key.indexOf(':') + 1) : key).split('.');
  let node: unknown = en[namespace];
  for (const part of rest) {
    if (node === null || typeof node !== 'object') return undefined;
    node = (node as Record<string, unknown>)[part];
  }
  return node;
}

const read = (file: string) => readFileSync(file, 'utf8');

const recoveryScreen = read(SCREEN('AccountSecurityRecoveryScreen.tsx'));
const biometricScreen = read(SCREEN('BiometricLoginScreen.tsx'));
const twoFactorScreen = read(SCREEN('TwoFactorSetupScreen.tsx'));
const securityScreen = read(SCREEN('AccountSecurityScreen.tsx'));
const checkScreen = read(SCREEN('AccountSecurityCheckScreen.tsx'));
const appRoot = read(path.resolve(__dirname, '../../App.tsx'));

/** Every t('…') literal a source asks for. */
function askedKeys(source: string): string[] {
  return [...source.matchAll(/\bt\(\s*'([^']+)'/g)].map((m) => m[1]);
}

describe('security surfaces resolve their copy through the locale system', () => {
  it('every key the recovery screen asks for exists in the English base', () => {
    const keys = askedKeys(recoveryScreen);
    expect(keys.length).toBeGreaterThan(20); // the screen is fully translated, not a stub
    const missing = keys.filter((key) => typeof resolveCatalogueKey(key) !== 'string');
    expect(missing).toEqual([]);
  });

  it('every key the biometric screen asks for exists in the English base', () => {
    const keys = askedKeys(biometricScreen);
    expect(keys.length).toBeGreaterThan(8);
    const missing = keys.filter((key) => typeof resolveCatalogueKey(key) !== 'string');
    expect(missing).toEqual([]);
  });

  it('the recovery screen no longer carries its English literals', () => {
    const retired = [
      'Start verification',
      'Enter the code sent to your email',
      'Your account is being kept safe',
      'Steps to restore access',
      'Need help?',
      'Verifying…',
    ];
    for (const literal of retired) {
      expect(recoveryScreen.includes(`"${literal}"`) || recoveryScreen.includes(`'${literal}'`)).toBe(false);
    }
  });

  it('the biometric screen no longer carries its English literals', () => {
    const retired = ['Welcome back', 'Authenticate to continue', 'Sign in manually', 'Authentication failed'];
    for (const literal of retired) {
      // JSX text and string literals both count; the catalogue owns the copy now.
      expect(biometricScreen.includes(`>${literal}<`)).toBe(false);
      expect(biometricScreen.includes(`'${literal}'`)).toBe(false);
    }
  });

  it('every key the check surface asks for exists in the English base', () => {
    const keys = askedKeys(checkScreen);
    expect(keys.length).toBeGreaterThanOrEqual(12); // a fully translated surface, not a stub
    const missing = keys.filter((key) => typeof resolveCatalogueKey(key) !== 'string');
    expect(missing).toEqual([]);
  });

  it('every template-assembled check key exists in the English base', () => {
    // toCheckRow builds `security.check.checks.<id>.<slot>` from template
    // strings — invisible to the literal-key scan above, and a missing one
    // would render "MISSING:…" on a security surface. The exact key sets
    // mirror the screen's resolver (pass slot, finding slot, fix slot).
    const base = 'security.check.checks';
    const required: Record<string, string[]> = {
      two_factor: ['title', 'on', 'finding', 'fix'],
      backup_codes: ['title', 'remaining', 'finding', 'fix'],
      email: ['title', 'verified', 'findingUnverified', 'findingAbsent', 'fix'],
      phone: ['title', 'onFile', 'finding'],
      passkeys: ['title', 'registered', 'finding', 'fix'],
      biometric_login: ['title', 'unknown'],
      sign_in_devices: ['title', 'allRecognised', 'finding', 'fix'],
      recent_security_events: ['title', 'noneDetected', 'finding', 'fix'],
    };
    const missing: string[] = [];
    for (const [id, slots] of Object.entries(required)) {
      for (const slot of slots) {
        if (typeof resolveCatalogueKey(`${base}.${id}.${slot}`) !== 'string') {
          missing.push(`${base}.${id}.${slot}`);
        }
      }
    }
    expect(missing).toEqual([]);
    // The shared unknown sentences and the summary pair too.
    for (const key of [`${base}.unknownGeneric`, `${base}.unknownNotApplicable`]) {
      expect(typeof resolveCatalogueKey(key)).toBe('string');
    }
  });
});

describe('AccountSecurityScreen inherits the locked settings grammar', () => {
  it('renders its sections through SettingsSection, not hand-rolled section Views', () => {
    expect(securityScreen).toContain("import { SettingsSection } from '../components/settings/SettingsSection';");
    const sections = securityScreen.match(/<SettingsSection\b/g) ?? [];
    expect(sections.length).toBe(4); // security check · sessions · account access · support
    // The hand-rolled pair is gone from the style table.
    expect(securityScreen).not.toMatch(/sectionTitle:\s*\{/);
    expect(securityScreen).not.toMatch(/styles\.sectionTitle/);
  });

  it('opens the guided check from a real navigation row to a registered screen', () => {
    // The action navigates to the result surface, and the result surface is
    // registered in the navigator — a remediation or run row pointing at an
    // unregistered route is a dead control (§12).
    expect(securityScreen).toContain("navigation.navigate('AccountSecurityCheck')");
    const navigator = read(path.resolve(__dirname, '../navigation/AppNavigator.tsx'));
    expect(navigator).toContain('name="AccountSecurityCheck"');
    // Every remediation target the check surface can offer is a registered screen.
    expect(checkScreen).toContain("navigation.navigate('TwoFactorSetup')");
    expect(navigator).toContain('name="TwoFactorSetup"');
    expect(checkScreen).toContain("navigation.navigate('Verification')");
    expect(navigator).toContain('name="Verification"');
  });
});

describe('TwoFactorSetupScreen owns the backup-code vocabulary', () => {
  it('wires the regeneration flow to the new endpoint service', () => {
    expect(twoFactorScreen).toContain('regenerateTwoFactorRecoveryCodes');
    expect(twoFactorScreen).toContain("'regenerate'");
    // The proof input reuses the disable grammar's labels, not new parallel copy.
    expect(twoFactorScreen).toContain("twoFactor.setup.confirm.authenticatorLabel");
    expect(twoFactorScreen).toContain("twoFactor.setup.confirm.recoveryLabel");
  });

  it('wires the one-time display export to the established file grammar', () => {
    expect(twoFactorScreen).toContain('shareTwoFactorRecoveryCodes');
    expect(twoFactorScreen).toContain("twoFactor.setup.recovery.exportAll");
  });

  it('clears the codes from state when the one-time display is dismissed', () => {
    // The honest "we can't show this again" is a state contract, not just copy:
    // leaving the display empties the sensitive set.
    const doneBody = twoFactorScreen.slice(
      twoFactorScreen.indexOf('const handleRecoveryDone'),
      twoFactorScreen.indexOf('const handleRegenerate'),
    );
    expect(doneBody).toContain('setRecoveryCodes([])');
  });
});

describe('the biometric gate re-probes while the app lives', () => {
  it('App.tsx calls the owner-layer re-probe on the AppState foreground path', () => {
    expect(appRoot).toContain('reprobeBiometricGateOnForeground');
    // The re-arm happens only on the helper's definite-absence verdict…
    expect(appRoot).toMatch(/reprobeBiometricGateOnForeground\([\s\S]*?\}\)\.then\(\(reGate\)\s*=>\s*\{\s*if \(reGate\) \{/);
    // …and the pending flag is the gate the navigator consumes.
    expect(appRoot).toContain('setBiometricLoginPending(true)');
  });

  it('the navigator reacts to a mid-session pending flip', () => {
    const navigator = read(path.resolve(__dirname, '../navigation/AppNavigator.tsx'));
    // The stack key includes the gate state, so a mid-session re-arm actually
    // re-routes instead of riding a stale initialRouteName.
    expect(navigator).toContain("biometricLoginPending ? 'biometric-pending' : 'authenticated'");
  });
});