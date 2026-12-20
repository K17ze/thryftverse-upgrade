import * as LocalAuthentication from 'expo-local-authentication';
import { Platform } from 'react-native';
import { isBiometricAvailable } from '../hooks/useBiometricGate';
import type { StoredAuthSnapshot } from '../preferences/authSnapshot';
import { getStoredSettingsPreferences } from '../preferences/settingsPreferences';

/**
 * C1 — the biometric app-launch gate decision: the only runtime effect of the
 * "Require Face ID, Touch ID or fingerprint on app launch" setting.
 *
 * The gate fires only when ALL of these hold:
 *   1. the user's opt-in preference is on (`biometricLoginEnabled` — a
 *      device-scoped security setting, stored and scoped exactly like
 *      `biometricEnabled`, the sensitive-action gate);
 *   2. a session snapshot was restored from SecureStore at boot — no snapshot
 *      means no restored session to gate, the user signs in manually;
 *   3. the device actually has enrolled biometric hardware, probed with the
 *      same hasHardware + isEnrolled vocabulary `useBiometricGate` uses.
 *
 * Condition 3 is what keeps the setting truthful on hardware-less devices.
 * Without it the pending flag was armed on preference alone, and
 * BiometricLoginScreen's unavailable-hardware fallback — which logs the
 * restored session out — would force a manual sign-in on EVERY launch of a
 * device with no enrolled biometrics: the user could never stay signed in.
 * The settings row already renders that state truthfully (disabled toggle +
 * "Not available on this device"); the boot path now agrees with it. The
 * screen keeps its own runtime probe as the backstop for enrolment removed
 * between boot and the prompt.
 *
 * Fails open: a probe error means no gate. The app never blocks or
 * force-logs-out a user because a native module misbehaved.
 *
 * Scoping notes (account switching): the flag this decision arms is transient
 * — it is not in the store's persisted partialize, `logout()` clears it, and
 * this decision runs only in the boot restore path for the snapshot user. A
 * session restored for user B is therefore gated on the device posture that
 * user B sees in Settings, never on a flag left over from user A.
 */
export async function shouldGateAppLaunchOnBiometrics(input: {
  biometricLoginEnabled: boolean;
  snapshot: StoredAuthSnapshot | null;
}): Promise<boolean> {
  if (!input.biometricLoginEnabled || !input.snapshot?.user) {
    return false;
  }
  try {
    return await isBiometricAvailable();
  } catch {
    return false;
  }
}

/**
 * Foreground re-probe — the boot gate's answer goes stale the moment the
 * enrolment changes while the app lives. The user who opted into "Require
 * biometrics on app launch" and then REMOVES their enrolled biometrics
 * mid-session keeps a session that satisfies no gate the device can honour;
 * the next boot would (correctly) refuse to gate it, but until then the app
 * runs ungated against an explicitly-gated posture.
 *
 * This re-probes hasHardware + isEnrolled on the AppState foreground path
 * and returns true when the caller should re-arm the pending flag — which
 * routes the session through BiometricLoginScreen. That screen probes for
 * itself and, finding the enrolment gone, takes its existing honest
 * fallback (manual sign-in) rather than blocking: the gate re-asserts the
 * user's posture, and the resolution is the screen's, not this helper's.
 *
 * Three deliberate refusals to re-gate:
 *   - gate preference off, not authenticated, or already pending — nothing
 *     to re-assert;
 *   - web — there is no biometric hardware surface there at all, and
 *     `isBiometricAvailable()` answers false for a reason that means
 *     "not this platform", not "enrolment vanished";
 *   - an indeterminate probe (native module error) — the boot gate fails
 *     open for the same reason: a misbehaving module must never log a user
 *     out. Only a DEFINITIVE absence (hardware gone, or enrolment removed)
 *     re-gates.
 */
export async function reprobeBiometricGateOnForeground(input: {
  isAuthenticated: boolean;
  biometricLoginPending: boolean;
  ownerId: string | null;
}): Promise<boolean> {
  if (!input.isAuthenticated || input.biometricLoginPending) {
    return false;
  }
  if (Platform.OS === 'web') {
    return false;
  }
  let settings;
  try {
    settings = await getStoredSettingsPreferences(input.ownerId);
  } catch {
    return false;
  }
  if (!settings.biometricLoginEnabled) {
    return false;
  }
  try {
    const hasHardware = await LocalAuthentication.hasHardwareAsync();
    if (!hasHardware) return true;
    const enrolled = await LocalAuthentication.isEnrolledAsync();
    return !enrolled;
  } catch {
    // Indeterminate — fail open, exactly like the boot gate.
    return false;
  }
}
