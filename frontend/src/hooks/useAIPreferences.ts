import { useEffect, useState } from 'react';

import {
  DEFAULT_PREFS,
  readStoredAIPreferences,
  type AIPreferenceFlag,
  type AIPrefs,
} from '../services/aiPreferences';

/**
 * useAIPreferences — the reader side of the on-device assisted-feature
 * preference store (`@thryftverse/ai_prefs`, owned by aiPreferences.ts).
 *
 * `useAIPreferenceEnabled(flag)` returns the EFFECTIVE state of one flag:
 * the master kill switch AND the individual flag. It is the single entry point
 * every assisted-feature surface should use to decide whether to render, so
 * the "master switch wins" rule lives in exactly one place.
 *
 * Fail-open to the documented defaults (AGENTS.md §11 + the aiPreferences.ts
 * contract): before hydration — and on any storage failure — the hook returns
 * `DEFAULT_PREFS.masterEnabled && DEFAULT_PREFS[flag]`. Because those defaults
 * match the always-on behaviour the surfaces had before this store was wired,
 * a user who has never opened the AI-preferences screen sees no change, and a
 * transient read failure never strips a surface the user expects to be there.
 *
 * Hydration is a single AsyncStorage read per mount. The first render reports
 * the default; the effect then corrects it once the stored value lands. For a
 * user who disabled a feature this can mean one frame of default behaviour
 * before the surface collapses — the deliberate trade against hiding a surface
 * from every user during the read.
 */
export function useAIPreferenceEnabled(flag: AIPreferenceFlag): boolean {
  const [stored, setStored] = useState<Partial<AIPrefs>>({});

  useEffect(() => {
    let mounted = true;
    void readStoredAIPreferences().then((parsed) => {
      if (mounted) setStored(parsed);
    });
    return () => {
      mounted = false;
    };
  }, []);

  const masterEnabled = stored.masterEnabled ?? DEFAULT_PREFS.masterEnabled;
  const flagEnabled = stored[flag] ?? DEFAULT_PREFS[flag];
  return masterEnabled && flagEnabled;
}
