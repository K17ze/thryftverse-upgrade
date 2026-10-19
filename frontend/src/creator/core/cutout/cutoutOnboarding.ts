/**
 * cutoutOnboarding — persisted first-use gate for the cutout tool.
 *
 * Benchmark (`snap_editor_scissor_tool`, research doc 121 §A.7): Snap
 * shows `ScissorToolOnboardingView` with a regional video on first use.
 * We ship no onboarding video asset, so the sheet renders a static
 * explanatory surface instead (AGENTS.md §11 — never fake media we do
 * not have). What this module owns is only the *gate*: a durable
 * "seen it" flag so the explainer appears once, then never again.
 *
 * Storage is AsyncStorage, matching preferences/createModePreferences.
 * The factory is exported so tests can inject an in-memory adapter
 * without touching the mocked module.
 *
 * Failure posture: persistence is best-effort. A write failure means
 * the explainer may appear again on a later open — harmless. A read
 * failure reports "seen" so a broken store can never gate the tool
 * behind an explainer the user can never dismiss for good.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

export const CUTOUT_ONBOARDING_STORAGE_KEY =
  'thryftverse:cutout-onboarding-seen:v1';

/**
 * Minimal storage contract — the two AsyncStorage calls this gate needs.
 * Kept structural so tests (or a future MMKV migration) can substitute
 * an implementation without module mocking.
 */
export interface CutoutOnboardingStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
}

const SEEN_VALUE = '1';

export interface CutoutOnboardingGate {
  /** True once the explainer has been shown (or storage is unreadable). */
  hasSeen(): Promise<boolean>;
  /** Persist "seen". Best-effort — failures are swallowed. */
  markSeen(): Promise<void>;
}

export function createCutoutOnboardingGate(
  storage: CutoutOnboardingStorage,
  key: string = CUTOUT_ONBOARDING_STORAGE_KEY,
): CutoutOnboardingGate {
  return {
    async hasSeen() {
      try {
        return (await storage.getItem(key)) === SEEN_VALUE;
      } catch {
        // Fail-open: a broken store must not re-gate the tool forever.
        return true;
      }
    },
    async markSeen() {
      try {
        await storage.setItem(key, SEEN_VALUE);
      } catch {
        // Best-effort — the tool still works if persistence fails.
      }
    },
  };
}

const defaultGate = createCutoutOnboardingGate(AsyncStorage);

/** True once the cutout explainer has been shown to this user. */
export function hasSeenCutoutOnboarding(): Promise<boolean> {
  return defaultGate.hasSeen();
}

/** Mark the cutout explainer as seen. Best-effort persistence. */
export function markCutoutOnboardingSeen(): Promise<void> {
  return defaultGate.markSeen();
}
