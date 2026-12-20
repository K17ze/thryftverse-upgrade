import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * C1 — the biometric app-launch gate.
 *
 * The "Require Face ID, Touch ID or fingerprint on app launch" toggle arms
 * `biometricLoginPending` in the boot restore path (App.tsx), and
 * AppNavigator routes to BiometricLoginScreen while the flag is set. The
 * decision that arms it lives in store/biometricLoginGate.ts so it can be
 * tested without mounting the app: the gate fires only with the opt-in
 * preference, a restored session snapshot, AND enrolled biometric hardware.
 *
 * The hardware condition is the truthfulness fix. Without it the flag was
 * armed on preference alone, and the screen's unavailable-hardware fallback —
 * which logs the restored session out — would force a manual sign-in on every
 * launch of a device with no enrolled biometrics. The settings row already
 * shows that state truthfully (disabled + "Not available on this device");
 * the boot path must agree with it.
 */

const gate = vi.hoisted(() => ({ isBiometricAvailable: vi.fn() }));

vi.mock('../hooks/useBiometricGate', () => ({
  isBiometricAvailable: gate.isBiometricAvailable,
}));

// The foreground re-probe talks to the native module directly (the same
// hasHardware + isEnrolled vocabulary the boot gate uses) and reads the
// stored device-scoped preference — both mocked at their boundaries so the
// decision logic under test is the helper's, not the platform's.
const localAuth = vi.hoisted(() => ({
  hasHardwareAsync: vi.fn(),
  isEnrolledAsync: vi.fn(),
}));
vi.mock('expo-local-authentication', () => ({
  hasHardwareAsync: localAuth.hasHardwareAsync,
  isEnrolledAsync: localAuth.isEnrolledAsync,
}));
const settingsPrefs = vi.hoisted(() => ({ getStoredSettingsPreferences: vi.fn() }));
vi.mock('../preferences/settingsPreferences', () => ({
  getStoredSettingsPreferences: settingsPrefs.getStoredSettingsPreferences,
}));

// Store-level mocks follow profileHydrationGeneration.test.ts: the real
// Zustand store runs, the external observers (analytics, profile API,
// snapshot persistence) are mocked at their boundaries.
const snapshotStore = vi.hoisted(() => ({
  clearSnapshot: vi.fn(async () => undefined),
  setSnapshot: vi.fn(async () => undefined),
}));

vi.mock('../services/profileApi', () => ({
  fetchMyProfile: vi.fn(),
  getBlockedUsers: vi.fn(async () => []),
  getMutedUsers: vi.fn(async () => []),
  getRestrictedUsers: vi.fn(async () => []),
}));
vi.mock('../preferences/authSnapshot', () => ({
  clearStoredAuthSnapshot: snapshotStore.clearSnapshot,
  setStoredAuthSnapshot: snapshotStore.setSnapshot,
}));
vi.mock('../analytics', () => ({
  identifyUser: vi.fn(),
  resetIdentity: vi.fn(),
  track: vi.fn(),
}));

import { Platform } from 'react-native';
import { reprobeBiometricGateOnForeground, shouldGateAppLaunchOnBiometrics } from '../store/biometricLoginGate';
import { useStore } from '../store/useStore';

const restoredSnapshot = {
  user: { id: 'user-a', username: 'user-a', avatar: null },
  twoFactorEnabled: false,
};

describe('biometric app-launch gate decision', () => {
  beforeEach(() => {
    gate.isBiometricAvailable.mockReset();
  });

  it('gates when the preference is on, a session was restored, and hardware is enrolled', async () => {
    gate.isBiometricAvailable.mockResolvedValue(true);

    await expect(shouldGateAppLaunchOnBiometrics({
      biometricLoginEnabled: true,
      snapshot: restoredSnapshot,
    })).resolves.toBe(true);
    expect(gate.isBiometricAvailable).toHaveBeenCalledOnce();
  });

  it('does not gate when the preference is off, without touching the hardware probe', async () => {
    await expect(shouldGateAppLaunchOnBiometrics({
      biometricLoginEnabled: false,
      snapshot: restoredSnapshot,
    })).resolves.toBe(false);
    expect(gate.isBiometricAvailable).not.toHaveBeenCalled();
  });

  it('does not gate without a restored session, without touching the hardware probe', async () => {
    await expect(shouldGateAppLaunchOnBiometrics({
      biometricLoginEnabled: true,
      snapshot: null,
    })).resolves.toBe(false);
    expect(gate.isBiometricAvailable).not.toHaveBeenCalled();
  });

  it('does not gate when the device has no enrolled biometrics', async () => {
    gate.isBiometricAvailable.mockResolvedValue(false);

    await expect(shouldGateAppLaunchOnBiometrics({
      biometricLoginEnabled: true,
      snapshot: restoredSnapshot,
    })).resolves.toBe(false);
  });

  it('fails open when the hardware probe throws — no gate, no forced sign-out', async () => {
    gate.isBiometricAvailable.mockRejectedValue(new Error('native module unavailable'));

    await expect(shouldGateAppLaunchOnBiometrics({
      biometricLoginEnabled: true,
      snapshot: restoredSnapshot,
    })).resolves.toBe(false);
  });
});

/**
 * The foreground re-probe — the boot gate goes stale while the app lives.
 * An enrolment removed mid-session must re-arm the gate (the caller sets
 * `biometricLoginPending`, the navigator routes through BiometricLoginScreen,
 * and that screen's existing unavailable-hardware fallback resolves it
 * honestly). Only a DEFINITE absence re-gates; web and indeterminate probes
 * refuse, exactly like the boot gate's fail-open rule.
 */
describe('biometric foreground re-probe', () => {
  const input = { isAuthenticated: true, biometricLoginPending: false, ownerId: 'user-a' };

  beforeEach(() => {
    // The helper gates out on web; the tests exercise the native decision.
    (Platform as { OS: string }).OS = 'ios';
    gate.isBiometricAvailable.mockReset();
    localAuth.hasHardwareAsync.mockReset();
    localAuth.isEnrolledAsync.mockReset();
    settingsPrefs.getStoredSettingsPreferences.mockReset();
    settingsPrefs.getStoredSettingsPreferences.mockResolvedValue({ biometricLoginEnabled: true });
    localAuth.hasHardwareAsync.mockResolvedValue(true);
    localAuth.isEnrolledAsync.mockResolvedValue(true);
  });

  it('re-gates when the enrolment vanished while the app was alive', async () => {
    localAuth.isEnrolledAsync.mockResolvedValue(false);

    await expect(reprobeBiometricGateOnForeground(input)).resolves.toBe(true);
    expect(localAuth.hasHardwareAsync).toHaveBeenCalledOnce();
    expect(localAuth.isEnrolledAsync).toHaveBeenCalledOnce();
  });

  it('re-gates when the hardware itself is gone (enrolment probe short-circuits)', async () => {
    localAuth.hasHardwareAsync.mockResolvedValue(false);

    await expect(reprobeBiometricGateOnForeground(input)).resolves.toBe(true);
    expect(localAuth.isEnrolledAsync).not.toHaveBeenCalled();
  });

  it('does not re-gate while the enrolment is intact', async () => {
    await expect(reprobeBiometricGateOnForeground(input)).resolves.toBe(false);
  });

  it('does not re-gate when the gate preference is off — no probe at all', async () => {
    settingsPrefs.getStoredSettingsPreferences.mockResolvedValue({ biometricLoginEnabled: false });

    await expect(reprobeBiometricGateOnForeground(input)).resolves.toBe(false);
    expect(localAuth.hasHardwareAsync).not.toHaveBeenCalled();
  });

  it('does not re-gate an unauthenticated or already-pending session', async () => {
    await expect(reprobeBiometricGateOnForeground({ ...input, isAuthenticated: false })).resolves.toBe(false);
    await expect(reprobeBiometricGateOnForeground({ ...input, biometricLoginPending: true })).resolves.toBe(false);
    expect(settingsPrefs.getStoredSettingsPreferences).not.toHaveBeenCalled();
    expect(localAuth.hasHardwareAsync).not.toHaveBeenCalled();
  });

  it('fails open when the probe is indeterminate — a misbehaving module never logs the user out', async () => {
    localAuth.hasHardwareAsync.mockRejectedValue(new Error('native module unavailable'));

    await expect(reprobeBiometricGateOnForeground(input)).resolves.toBe(false);
  });

  it('fails open when the stored preference cannot be read', async () => {
    settingsPrefs.getStoredSettingsPreferences.mockRejectedValue(new Error('storage unavailable'));

    await expect(reprobeBiometricGateOnForeground(input)).resolves.toBe(false);
    expect(localAuth.hasHardwareAsync).not.toHaveBeenCalled();
  });

  it('never re-gates on web — there is no biometric surface there to lose', async () => {
    (Platform as { OS: string }).OS = 'web';

    await expect(reprobeBiometricGateOnForeground(input)).resolves.toBe(false);
    expect(localAuth.hasHardwareAsync).not.toHaveBeenCalled();
  });
});

describe('biometric pending-flag scoping across accounts', () => {
  it('logout clears the pending flag so the next account starts ungated', () => {
    // A session restored for user A may sit on the gate. Signing A out and
    // signing user B in must not inherit A's armed flag — the flag is
    // transient (not in the store's persisted partialize) and logout owns
    // its reset, so B's launch is decided fresh from B's restored session
    // and the device posture B sees in Settings.
    useStore.setState({
      currentUser: { id: 'user-a', username: 'user-a', avatar: null },
      isAuthenticated: true,
      twoFactorEnabled: false,
      biometricLoginPending: true,
    });

    useStore.getState().logout();

    expect(useStore.getState().biometricLoginPending).toBe(false);
    expect(useStore.getState().isAuthenticated).toBe(false);
  });
});
