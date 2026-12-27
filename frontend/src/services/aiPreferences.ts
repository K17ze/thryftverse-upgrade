import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * aiPreferences — the on-device assisted-feature preference store.
 *
 * Single source of truth for the `@thryftverse/ai_prefs` AsyncStorage key, its
 * shape, and its defaults. The writer (AIPreferencesScreen) and every reader
 * surface (the discovery typeahead, and future sell/chat surfaces) import from
 * here so the key, the interface, and the defaults cannot drift apart.
 *
 * Honesty contract (AGENTS.md §11): these preferences are DEVICE-LOCAL — the
 * backend account-preferences endpoint does not yet support AI feature toggles.
 * A surface that honours a flag must degrade to its current behaviour when the
 * store is absent or unreadable (fail-open to the defaults below), never to a
 * fabricated state. Readers therefore treat "no stored value" as the default,
 * which today matches the always-on behaviour they had before this store was
 * wired — so enabling this module changes nothing for a user who has never
 * opened the AI-preferences screen.
 */

/** The single AsyncStorage key holding the whole preference object. */
export const AI_PREFS_KEY = '@thryftverse/ai_prefs';

/**
 * The full preference set. `masterEnabled` is the kill switch; the remaining
 * six flags are individual assisted-feature toggles. All are plain booleans so
 * a partial/corrupt store degrades to defaults rather than crashing a reader.
 */
export interface AIPrefs {
  masterEnabled: boolean;
  listingSuggestions: boolean;
  photoEnhancement: boolean;
  searchAutocomplete: boolean;
  chatAgents: boolean;
  smartSell: boolean;
  confidenceDisplay: boolean;
}

/**
 * The individual assisted-feature flags — every key except the master toggle.
 * `useAIPreferenceEnabled` accepts one of these.
 */
export type AIPreferenceFlag = Exclude<keyof AIPrefs, 'masterEnabled'>;

/**
 * The defaults every reader falls back to. `masterEnabled` and the listing /
 * photo / autocomplete / chat / confidence flags default ON (the behaviour the
 * surfaces had before this store was wired); `smartSell` defaults OFF because
 * no surface offers it yet.
 */
export const DEFAULT_PREFS: AIPrefs = {
  masterEnabled: true,
  listingSuggestions: true,
  photoEnhancement: true,
  searchAutocomplete: true,
  chatAgents: true,
  smartSell: false,
  confidenceDisplay: true,
};

/**
 * Reads the stored preferences, tolerating a missing, corrupt, or
 * non-object entry. Returns a Partial — absent keys fall back to DEFAULT_PREFS
 * at the call site (matching the writer screen's per-field hydration). Never
 * throws: a storage failure degrades to "no stored value", i.e. the defaults.
 */
export async function readStoredAIPreferences(): Promise<Partial<AIPrefs>> {
  try {
    const raw = await AsyncStorage.getItem(AI_PREFS_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as Partial<AIPrefs>;
  } catch {
    return {};
  }
}

/**
 * Persists the full preference object. Never throws — a failed write keeps the
 * caller's in-memory state, and the next successful write wins.
 */
export async function writeStoredAIPreferences(prefs: AIPrefs): Promise<void> {
  try {
    await AsyncStorage.setItem(AI_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Intentionally swallowed: the writer owns the in-memory truth and retries
    // on the next change. Surfacing a toast here would be a fabricated success
    // path the user cannot act on.
  }
}
