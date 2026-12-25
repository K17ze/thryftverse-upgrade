import React from 'react';
import {
  buildDefaultPushNotificationToggles,
  countEnabledPushNotificationToggles,
  DEFAULT_QUIET_HOURS,
  FilterPreset,
  getStoredPushNotificationToggles,
  getStoredSettingsPreferences,
  LANGUAGE_OPTIONS,
  PUSH_NOTIFICATION_DEFINITIONS,
  PushNotificationToggles,
  QuietHoursSettings,
  resolveLanguageOptionFromLocale,
  setStoredPushNotificationToggles,
  setStoredSettingsPreferences,
  SupportedLanguageOption,
} from '../preferences/settingsPreferences';
import { mapLanguageOptionToLocale, setI18nLocale } from '../i18n';
import {
  hydratePersistedLocale,
  mapLocaleToLanguageOption,
  setI18nLocale as setActiveLanguage,
} from '../i18n/i18n';
import { setAnalyticsOptOut as setTelemetryOptOut } from '../lib/telemetry';
import { setAnalyticsOptOut as setGateOptOut } from '../analytics/analyticsGate';
import { fetchPrivacyConsent, patchPrivacyConsent } from '../services/consentApi';
import { fetchMyProfile } from '../services/profileApi';
import { updateLocalePreferences } from '../services/accountApi';
import {
  addMyAccountSize,
  fetchMyAccountSizes,
  removeMyAccountSize,
} from '../services/accountApi';
import { useStore } from '../store/useStore';
import { getAccountScope, isAccountScopeCurrent } from '../lib/accountScope';
import { makeStableId } from '../utils/createStableId';
import { useToast } from './ToastContext';

interface SettingsPreferencesContextValue {
  language: SupportedLanguageOption;
  quietHours: QuietHoursSettings;
  mySizes: string[];
  pushNotificationToggles: PushNotificationToggles;
  pushEnabledCount: number;
  pushTotalCount: number;
  isHydrated: boolean;
  analyticsOptOut: boolean;
  developerMode: boolean;
  biometricEnabled: boolean;
  biometricLoginEnabled: boolean;
  personalizedAds: boolean;
  recommendationPersonalization: boolean;
  thirdPartySharing: boolean;
  autoTranslateMessages: boolean;
  setLanguage: (language: SupportedLanguageOption) => void;
  setQuietHours: (settings: Partial<QuietHoursSettings>) => void;
  setMySizes: (sizes: string[]) => void;
  toggleMySize: (size: string) => void;
  filterPresets: FilterPreset[];
  saveFilterPreset: (preset: Omit<FilterPreset, 'id' | 'createdAt'>) => void;
  removeFilterPreset: (id: string) => void;
  setPushNotificationToggle: (key: string, enabled: boolean) => void;
  setAllPushNotificationToggles: (enabled: boolean) => void;
  setAnalyticsOptOut: (optOut: boolean) => void;
  toggleAnalyticsOptOut: () => void;
  setDeveloperMode: (enabled: boolean) => void;
  toggleDeveloperMode: () => void;
  setBiometricEnabled: (enabled: boolean) => void;
  setBiometricLoginEnabled: (enabled: boolean) => void;
  setPersonalizedAds: (enabled: boolean) => void;
  setRecommendationPersonalization: (enabled: boolean) => void;
  setThirdPartySharing: (enabled: boolean) => void;
  setAutoTranslateMessages: (enabled: boolean) => void;
}

const DEFAULT_LANGUAGE = LANGUAGE_OPTIONS[0];
const DEFAULT_PUSH_NOTIFICATION_TOGGLES = buildDefaultPushNotificationToggles(
  PUSH_NOTIFICATION_DEFINITIONS.map((item) => item.key)
);

const SettingsPreferencesContext = React.createContext<SettingsPreferencesContextValue | undefined>(undefined);

export function SettingsPreferencesProvider({ children }: { children: React.ReactNode }) {
  const ownerId = useStore((state) => state.currentUser?.id ?? null);
  return (
    <SettingsPreferencesOwnerProvider key={ownerId ?? '<guest>'} ownerId={ownerId}>
      {children}
    </SettingsPreferencesOwnerProvider>
  );
}

function SettingsPreferencesOwnerProvider({
  children,
  ownerId: currentUserId,
}: {
  children: React.ReactNode;
  ownerId: string | null;
}) {
  const [language, setLanguage] = React.useState<SupportedLanguageOption>(DEFAULT_LANGUAGE);
  const [quietHours, setQuietHoursState] = React.useState<QuietHoursSettings>(DEFAULT_QUIET_HOURS);
  const [mySizes, setMySizesState] = React.useState<string[]>([]);
  const [filterPresets, setFilterPresets] = React.useState<FilterPreset[]>([]);
  const [pushNotificationToggles, setPushNotificationToggles] = React.useState<PushNotificationToggles>(
    DEFAULT_PUSH_NOTIFICATION_TOGGLES
  );
  const [analyticsOptOut, setAnalyticsOptOutState] = React.useState(true);
  const [developerMode, setDeveloperModeState] = React.useState(false);
  const [biometricEnabled, setBiometricEnabledState] = React.useState(true);
  const [biometricLoginEnabled, setBiometricLoginEnabledState] = React.useState(false);
  const [personalizedAds, setPersonalizedAdsState] = React.useState(false);
  const [recommendationPersonalization, setRecommendationPersonalizationState] = React.useState(true);
  const [thirdPartySharing, setThirdPartySharingState] = React.useState(false);
  const [autoTranslateMessages, setAutoTranslateMessagesState] = React.useState(false);
  const [hydratedOwnerId, setHydratedOwnerId] = React.useState<string | null | undefined>(undefined);
  // Tracks the last locale value PATCHed to the server so the hydration-time
  // assignment doesn't fire a redundant write.
  const prevSyncedLocaleRef = React.useRef<string | null>(null);
  // The authenticated user — server locale preference rides on /users/me.
  const isHydrated = hydratedOwnerId !== undefined && hydratedOwnerId === currentUserId;
  // My Sizes account sync (migration 426): the account profile is the
  // cross-device source of truth; the device mirror stays the offline layer.
  // label(lowercase) → { id, label } for the account rows this device knows
  // about, so the diff effect only writes real deltas.
  const accountSizesRef = React.useRef<Map<string, { id: string; label: string }>>(new Map());
  // The owner whose account sizes have finished syncing (null = not yet, or
  // guest). The diff effect stays closed until the adopt/migrate pass lands,
  // so hydration can never race a write.
  const mySizesSyncUserRef = React.useRef<string | null>(null);
  const { show } = useToast();

  // GDPR-relevant consent toggles write through to the backend. When the
  // patch fails we revert the optimistic value and tell the user — the UI
  // must never display consent state the server never recorded.
  const reportConsentSyncFailure = React.useCallback(() => {
    show('Couldn’t save this privacy setting — check your connection and try again.', 'error');
  }, [show]);

  React.useLayoutEffect(() => {
    // The keyed owner subtree starts with a closed analytics gate before
    // passive preference/consent loading begins.
    setTelemetryOptOut(true);
    setGateOptOut(true);
  }, [currentUserId]);

  React.useEffect(() => {
    let isMounted = true;
    const scope = getAccountScope();
    setHydratedOwnerId(undefined);

    // Private settings belong to the active account. Clear them while the
    // next owner is loading so the mounted provider never renders A's state
    // under B's identity. Device preferences intentionally remain in place.
    setQuietHoursState(DEFAULT_QUIET_HOURS);
    setMySizesState([]);
    setFilterPresets([]);
    setPushNotificationToggles(DEFAULT_PUSH_NOTIFICATION_TOGGLES);
    // Fail closed while consent ownership is unknown during hydration.
    setAnalyticsOptOutState(true);
    setPersonalizedAdsState(false);
    setRecommendationPersonalizationState(true);
    setThirdPartySharingState(false);
    setAutoTranslateMessagesState(false);
    setTelemetryOptOut(true);
    setGateOptOut(true);

    Promise.all([
      getStoredSettingsPreferences(currentUserId),
      getStoredPushNotificationToggles(DEFAULT_PUSH_NOTIFICATION_TOGGLES, currentUserId),
      hydratePersistedLocale(),
    ])
      .then(([settingsPreferences, storedPushToggles, persistedLocale]) => {
        if (!isMounted || !isAccountScopeCurrent(scope) || scope.ownerId !== currentUserId) {
          return;
        }

        const localeToLanguage = mapLocaleToLanguageOption(persistedLocale) as SupportedLanguageOption;
        const isSupportedLanguageOption = LANGUAGE_OPTIONS.includes(localeToLanguage);
        setLanguage(isSupportedLanguageOption ? localeToLanguage : settingsPreferences.language);
        setQuietHoursState(settingsPreferences.quietHours);
        setMySizesState(settingsPreferences.mySizes);
        setFilterPresets(settingsPreferences.filterPresets);
        setPushNotificationToggles(storedPushToggles);
        setAnalyticsOptOutState(settingsPreferences.analyticsOptOut);
        setDeveloperModeState(settingsPreferences.developerMode);
        setBiometricEnabledState(settingsPreferences.biometricEnabled);
        setBiometricLoginEnabledState(settingsPreferences.biometricLoginEnabled);
        setPersonalizedAdsState(settingsPreferences.personalizedAds);
        setRecommendationPersonalizationState(settingsPreferences.recommendationPersonalization);
        setThirdPartySharingState(settingsPreferences.thirdPartySharing);
        setAutoTranslateMessagesState(settingsPreferences.autoTranslateMessages);
        setTelemetryOptOut(settingsPreferences.analyticsOptOut);
        setGateOptOut(settingsPreferences.analyticsOptOut);
      })
      .catch(() => {
        // Keep defaults when persistence is unavailable.
      })
      .finally(() => {
        if (isMounted && isAccountScopeCurrent(scope) && scope.ownerId === currentUserId) {
          setHydratedOwnerId(currentUserId);
          if (currentUserId) {
            // The server consent record is authoritative. Fetch after local
            // hydration so a slower device read cannot overwrite it.
            fetchPrivacyConsent()
              .then((consent) => {
                if (!isMounted || !isAccountScopeCurrent(scope) || scope.ownerId !== currentUserId) return;
                setAnalyticsOptOutState(consent.analyticsOptOut);
                setPersonalizedAdsState(consent.personalisedAds);
                setRecommendationPersonalizationState(consent.recommendationPersonalisation);
                setThirdPartySharingState(consent.partnerSharing);
                setTelemetryOptOut(consent.analyticsOptOut);
                setGateOptOut(consent.analyticsOptOut);
              })
              .catch(() => {
                // Backend unreachable — this owner's local preferences remain in effect.
              });
          }
        }
      });

    return () => {
      isMounted = false;
    };
  }, [currentUserId]);

  // Server-locale hydrate: GET /users/me emits the account's persisted
  // locale — when present it wins over the on-device preference so a
  // sign-in on a second device (or after reinstall) renders the account
  // language. Gated on isHydrated so the AsyncStorage choice lands first
  // and can't overwrite the server value mid-flight. Applied through
  // setLanguage so the persistence effect keeps working; the sync ref is
  // pre-seeded so adopting the server value doesn't echo a redundant PATCH.
  const serverLocaleUserRef = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (!isHydrated) return;
    if (!currentUserId) {
      serverLocaleUserRef.current = null;
      return;
    }
    if (serverLocaleUserRef.current === currentUserId) return;
    serverLocaleUserRef.current = currentUserId;
    let cancelled = false;
    fetchMyProfile()
      .then((profile) => {
        if (cancelled) return;
        const option = resolveLanguageOptionFromLocale(profile.locale);
        if (!option) return;
        // The server already holds this locale — adopting it must not
        // fire the PATCH-on-change path back at the same value.
        prevSyncedLocaleRef.current = mapLanguageOptionToLocale(option);
        setLanguage(option);
      })
      .catch(() => {
        // Profile unreachable — the on-device preference stands.
      });
    return () => {
      cancelled = true;
    };
  }, [currentUserId, isHydrated]);

  // My Sizes account sync — the same grammar as the server-locale hydrate
  // above: the account wins after device hydration, a failed read keeps the
  // device profile in effect, and guests stay device-only.
  //
  //   account has sizes  → adopt them (cross-device truth, canonical casing)
  //   account empty      → the device profile IS the truth; the diff effect
  //                        below rides it up to the account (one-time
  //                        migration for profiles saved before migration 426)
  React.useEffect(() => {
    if (!isHydrated) return;
    if (!currentUserId) {
      mySizesSyncUserRef.current = null;
      accountSizesRef.current = new Map();
      return;
    }
    if (mySizesSyncUserRef.current === currentUserId) return;
    mySizesSyncUserRef.current = currentUserId;
    const scope = getAccountScope();
    let cancelled = false;
    fetchMyAccountSizes()
      .then((accountSizes) => {
        if (cancelled || !isAccountScopeCurrent(scope) || scope.ownerId !== currentUserId) return;
        if (accountSizes.length === 0) {
          // Empty account: keep the device list; the diff effect pushes it.
          accountSizesRef.current = new Map();
          return;
        }
        accountSizesRef.current = new Map(
          accountSizes.map((s) => [s.sizeLabel.toLowerCase(), { id: s.id, label: s.sizeLabel }]),
        );
        setMySizesState(accountSizes.map((s) => s.sizeLabel));
      })
      .catch(() => {
        // Backend unreachable — the device profile stands. The sync marker
        // stays set so a later change still diffs against an empty map and
        // rides the device list up on the next successful pass.
        accountSizesRef.current = new Map();
      });
    return () => {
      cancelled = true;
    };
  }, [currentUserId, isHydrated]);

  // Diff write-through: whatever the device profile holds that the account
  // does not is added; account rows the device dropped are deleted. This
  // covers every mutation path (long-press save/remove, save-selection)
  // without touching a single caller — setMySizes/toggleMySize stay pure
  // state updates and the existing persistence effect keeps the device
  // mirror. Best-effort: a failed write leaves the device truth in effect.
  React.useEffect(() => {
    if (!isHydrated || !currentUserId) return;
    if (mySizesSyncUserRef.current !== currentUserId) return;
    const scope = getAccountScope();
    if (scope.ownerId !== currentUserId || !isAccountScopeCurrent(scope)) return;

    const wanted = new Map<string, string>();
    for (const label of mySizes) wanted.set(label.trim().toLowerCase(), label.trim());

    for (const [key, entry] of Array.from(accountSizesRef.current.entries())) {
      if (!wanted.has(key)) {
        accountSizesRef.current.delete(key);
        void removeMyAccountSize(entry.id).catch(() => {
          // Restore the mapping so a later pass retries the delete.
          accountSizesRef.current.set(key, entry);
        });
      }
    }
    for (const [key, label] of wanted.entries()) {
      if (accountSizesRef.current.has(key)) continue;
      void addMyAccountSize(label)
        .then((created) => {
          accountSizesRef.current.set(created.sizeLabel.toLowerCase(), {
            id: created.id,
            label: created.sizeLabel,
          });
        })
        .catch(() => {
          // Server-side dedupe makes a retry safe: re-adding an existing
          // size returns the existing row.
        });
    }
  }, [mySizes, isHydrated, currentUserId]);

  React.useEffect(() => {
    const locale = mapLanguageOptionToLocale(language);
    // Both halves of the copy system need the language this person chose. The flat
    // catalogue keeps its own reader state and the i18next runtime keeps its own, so
    // this is the one place in the app that has to set them together. Until now it
    // set only the flat one: a language change moved the screens written against
    // src/i18n/index.ts and left every screen written against the namespaces on the
    // previous language until the next launch re-hydrated it through
    // hydratePersistedLocale. The catalogue is set first because it is synchronous,
    // and any re-render i18next causes should already be reading the right table.
    setI18nLocale(locale);
    void setActiveLanguage(locale);
    // Best-effort server sync — PATCH /users/me/locale persists the choice to
    // the account so other devices render the same language. Only fires after
    // hydration so the mount-time default doesn't write 'en' over a stored
    // preference, and only when the value actually changed.
    if (!isHydrated || prevSyncedLocaleRef.current === locale) {
      prevSyncedLocaleRef.current = locale;
      return;
    }
    prevSyncedLocaleRef.current = locale;
    updateLocalePreferences({ locale }).catch(() => {
      // Locale still applies locally — a sync failure must not revert the UI.
    });
  }, [language, isHydrated]);

  React.useEffect(() => {
    if (!isHydrated) {
      return;
    }

    const scope = getAccountScope();
    if (scope.ownerId !== currentUserId || !isAccountScopeCurrent(scope)) return;
    setStoredSettingsPreferences({
      language,
      quietHours,
      mySizes,
      filterPresets,
      analyticsOptOut,
      developerMode,
      biometricEnabled,
      biometricLoginEnabled,
      personalizedAds,
      recommendationPersonalization,
      thirdPartySharing,
      autoTranslateMessages,
    }, currentUserId).catch(() => {
      // Best-effort persistence should not block preferences updates.
    });
  }, [language, quietHours, mySizes, filterPresets, analyticsOptOut, developerMode, biometricEnabled, biometricLoginEnabled, personalizedAds, recommendationPersonalization, thirdPartySharing, autoTranslateMessages, currentUserId, isHydrated]);

  React.useEffect(() => {
    if (!isHydrated) {
      return;
    }

    const scope = getAccountScope();
    if (scope.ownerId !== currentUserId || !isAccountScopeCurrent(scope)) return;
    setStoredPushNotificationToggles(pushNotificationToggles, currentUserId).catch(() => {
      // Best-effort persistence should not block preferences updates.
    });
  }, [pushNotificationToggles, currentUserId, isHydrated]);

  const setQuietHours = React.useCallback((settings: Partial<QuietHoursSettings>) => {
    setQuietHoursState((prev) => ({ ...prev, ...settings }));
  }, []);

  const setMySizes = React.useCallback((sizes: string[]) => {
    setMySizesState(sizes);
  }, []);

  const toggleMySize = React.useCallback((size: string) => {
    setMySizesState((prev) =>
      prev.includes(size) ? prev.filter((s) => s !== size) : [...prev, size]
    );
  }, []);

  const saveFilterPreset = React.useCallback((preset: Omit<FilterPreset, 'id' | 'createdAt'>) => {
    setFilterPresets((prev) => {
      // Deduplicate by name — update existing preset with same name
      const normalized = preset.name.trim().toLowerCase();
      const existing = prev.find((p) => p.name.trim().toLowerCase() === normalized);
      if (existing) {
        return prev.map((p) =>
          p.id === existing.id ? { ...preset, id: existing.id, createdAt: existing.createdAt } : p
        );
      }
      const newPreset: FilterPreset = {
        ...preset,
        id: makeStableId('filter_preset'),
        createdAt: new Date().toISOString(),
      };
      return [newPreset, ...prev].slice(0, 12);
    });
  }, []);

  const removeFilterPreset = React.useCallback((id: string) => {
    setFilterPresets((prev) => prev.filter((p) => p.id !== id));
  }, []);

  const setPushNotificationToggle = React.useCallback((key: string, enabled: boolean) => {
    setPushNotificationToggles((prev) => {
      if (!(key in prev)) {
        return prev;
      }

      return {
        ...prev,
        [key]: enabled,
      };
    });
  }, []);

  const setAllPushNotificationToggles = React.useCallback((enabled: boolean) => {
    const nextState = buildDefaultPushNotificationToggles(
      PUSH_NOTIFICATION_DEFINITIONS.map((item) => item.key)
    );

    if (!enabled) {
      Object.keys(nextState).forEach((key) => {
        nextState[key] = false;
      });
    }

    setPushNotificationToggles(nextState);
  }, []);

  const captureConsentScope = React.useCallback(() => {
    const scope = getAccountScope();
    return scope.ownerId === currentUserId && isAccountScopeCurrent(scope) ? scope : null;
  }, [currentUserId]);

  const isConsentScopeCurrent = React.useCallback((scope: ReturnType<typeof getAccountScope>) =>
    scope.ownerId === currentUserId && isAccountScopeCurrent(scope), [currentUserId]);

  const setAnalyticsOptOutPref = React.useCallback((optOut: boolean) => {
    const scope = captureConsentScope();
    if (!scope) return;
    const previous = analyticsOptOut;
    setAnalyticsOptOutState(optOut);
    setTelemetryOptOut(optOut);
    setGateOptOut(optOut);
    if (!scope.ownerId) return;
    patchPrivacyConsent({ analyticsOptOut: optOut }).catch(() => {
      if (!isConsentScopeCurrent(scope)) return;
      // Only roll back if this optimistic value is still current — a newer
      // toggle supersedes it and carries its own failure handling. The
      // functional update reads the committed state at apply time, so a
      // rejection landing before any passive ref/effect sync can't strand
      // the optimistic value while the failure toast is showing.
      setAnalyticsOptOutState((current) => {
        if (current !== optOut) {
          return current;
        }
        setTelemetryOptOut(previous);
        setGateOptOut(previous);
        return previous;
      });
      reportConsentSyncFailure();
    });
  }, [analyticsOptOut, captureConsentScope, isConsentScopeCurrent, reportConsentSyncFailure]);

  const toggleAnalyticsOptOut = React.useCallback(() => {
    const scope = captureConsentScope();
    if (!scope) return;
    // Resolve `next` inside the functional update so a rapid double-tap
    // flips the committed value twice instead of writing the stale closure
    // value twice.
    setAnalyticsOptOutState((prev) => {
      const next = !prev;
      setTelemetryOptOut(next);
      setGateOptOut(next);
      if (!scope.ownerId) return next;
      patchPrivacyConsent({ analyticsOptOut: next }).catch(() => {
        if (!isConsentScopeCurrent(scope)) return;
        setAnalyticsOptOutState((current) => {
          if (current !== next) {
            return current;
          }
          setTelemetryOptOut(prev);
          setGateOptOut(prev);
          return prev;
        });
        reportConsentSyncFailure();
      });
      return next;
    });
  }, [captureConsentScope, isConsentScopeCurrent, reportConsentSyncFailure]);

  const setDeveloperMode = React.useCallback((enabled: boolean) => {
    setDeveloperModeState(enabled);
  }, []);

  const toggleDeveloperMode = React.useCallback(() => {
    setDeveloperModeState((prev) => !prev);
  }, []);

  const setBiometricEnabled = React.useCallback((enabled: boolean) => {
    setBiometricEnabledState(enabled);
  }, []);

  const setBiometricLoginEnabled = React.useCallback((enabled: boolean) => {
    setBiometricLoginEnabledState(enabled);
  }, []);

  const setPersonalizedAds = React.useCallback((enabled: boolean) => {
    const scope = captureConsentScope();
    if (!scope) return;
    const previous = personalizedAds;
    setPersonalizedAdsState(enabled);
    if (!scope.ownerId) return;
    patchPrivacyConsent({ personalisedAds: enabled }).catch(() => {
      if (!isConsentScopeCurrent(scope)) return;
      setPersonalizedAdsState((current) => (current === enabled ? previous : current));
      reportConsentSyncFailure();
    });
  }, [personalizedAds, captureConsentScope, isConsentScopeCurrent, reportConsentSyncFailure]);

  const setRecommendationPersonalization = React.useCallback((enabled: boolean) => {
    const scope = captureConsentScope();
    if (!scope) return;
    const previous = recommendationPersonalization;
    setRecommendationPersonalizationState(enabled);
    if (!scope.ownerId) return;
    patchPrivacyConsent({ recommendationPersonalisation: enabled }).catch(() => {
      if (!isConsentScopeCurrent(scope)) return;
      setRecommendationPersonalizationState((current) => (current === enabled ? previous : current));
      reportConsentSyncFailure();
    });
  }, [recommendationPersonalization, captureConsentScope, isConsentScopeCurrent, reportConsentSyncFailure]);

  const setThirdPartySharing = React.useCallback((enabled: boolean) => {
    const scope = captureConsentScope();
    if (!scope) return;
    const previous = thirdPartySharing;
    setThirdPartySharingState(enabled);
    if (!scope.ownerId) return;
    patchPrivacyConsent({ partnerSharing: enabled }).catch(() => {
      if (!isConsentScopeCurrent(scope)) return;
      setThirdPartySharingState((current) => (current === enabled ? previous : current));
      reportConsentSyncFailure();
    });
  }, [thirdPartySharing, captureConsentScope, isConsentScopeCurrent, reportConsentSyncFailure]);

  const setAutoTranslateMessages = React.useCallback((enabled: boolean) => {
    setAutoTranslateMessagesState(enabled);
  }, []);

  const pushEnabledCount = React.useMemo(
    () => countEnabledPushNotificationToggles(pushNotificationToggles),
    [pushNotificationToggles]
  );

  const value = React.useMemo<SettingsPreferencesContextValue>(
    () => ({
      language,
      quietHours,
      mySizes,
      filterPresets,
      pushNotificationToggles,
      pushEnabledCount,
      pushTotalCount: PUSH_NOTIFICATION_DEFINITIONS.length,
      isHydrated,
      analyticsOptOut,
      developerMode,
      biometricEnabled,
      biometricLoginEnabled,
      personalizedAds,
      recommendationPersonalization,
      thirdPartySharing,
      autoTranslateMessages,
      setLanguage,
      setQuietHours,
      setMySizes,
      toggleMySize,
      saveFilterPreset,
      removeFilterPreset,
      setPushNotificationToggle,
      setAllPushNotificationToggles,
      setAnalyticsOptOut: setAnalyticsOptOutPref,
      toggleAnalyticsOptOut,
      setDeveloperMode,
      toggleDeveloperMode,
      setBiometricEnabled,
      setBiometricLoginEnabled,
      setPersonalizedAds,
      setRecommendationPersonalization,
      setThirdPartySharing,
      setAutoTranslateMessages,
    }),
    [
      analyticsOptOut,
      developerMode,
      biometricEnabled,
      biometricLoginEnabled,
      personalizedAds,
      recommendationPersonalization,
      thirdPartySharing,
      autoTranslateMessages,
      filterPresets,
      isHydrated,
      language,
      mySizes,
      pushEnabledCount,
      pushNotificationToggles,
      quietHours,
      removeFilterPreset,
      saveFilterPreset,
      setAllPushNotificationToggles,
      setAnalyticsOptOutPref,
      setDeveloperMode,
      setBiometricEnabled,
      setBiometricLoginEnabled,
      setPersonalizedAds,
      setRecommendationPersonalization,
      setThirdPartySharing,
      setAutoTranslateMessages,
      setMySizes,
      setPushNotificationToggle,
      setQuietHours,
      toggleAnalyticsOptOut,
      toggleDeveloperMode,
      toggleMySize,
    ]
  );

  return <SettingsPreferencesContext.Provider value={value}>{children}</SettingsPreferencesContext.Provider>;
}

export function useSettingsPreferences() {
  const context = React.useContext(SettingsPreferencesContext);
  if (!context) {
    throw new Error('useSettingsPreferences must be used within SettingsPreferencesProvider');
  }

  return context;
}
