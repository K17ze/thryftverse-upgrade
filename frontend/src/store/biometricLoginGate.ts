import { isBiometricAvailable } from '../hooks/useBiometricGate';
import type { StoredAuthSnapshot } from '../preferences/authSnapshot';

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
