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
import { useStore } from '../store/useStore';
import { makeStableId } from '../utils/createStableId';
import { useToast } from './ToastContext';

interface SettingsPreferencesContextValue {
  language: SupportedLanguageOption;
  emailNotificationsEnabled: boolean;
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
  setEmailNotificationsEnabled: (enabled: boolean) => void;
  toggleEmailNotifications: () => void;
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
  const [language, setLanguage] = React.useState<SupportedLanguageOption>(DEFAULT_LANGUAGE);
  const [emailNotificationsEnabled, setEmailNotificationsEnabled] = React.useState(true);
  const [quietHours, setQuietHoursState] = React.useState<QuietHoursSettings>(DEFAULT_QUIET_HOURS);
  const [mySizes, setMySizesState] = React.useState<string[]>([]);
  const [filterPresets, setFilterPresets] = React.useState<FilterPreset[]>([]);
  const [pushNotificationToggles, setPushNotificationToggles] = React.useState<PushNotificationToggles>(
    DEFAULT_PUSH_NOTIFICATION_TOGGLES
  );
  const [analyticsOptOut, setAnalyticsOptOutState] = React.useState(false);
  const [developerMode, setDeveloperModeState] = React.useState(false);
  const [biometricEnabled, setBiometricEnabledState] = React.useState(true);
  const [biometricLoginEnabled, setBiometricLoginEnabledState] = React.useState(false);
  const [personalizedAds, setPersonalizedAdsState] = React.useState(false);
  const [recommendationPersonalization, setRecommendationPersonalizationState] = React.useState(true);
  const [thirdPartySharing, setThirdPartySharingState] = React.useState(false);
  const [autoTranslateMessages, setAutoTranslateMessagesState] = React.useState(false);
  const [isHydrated, setIsHydrated] = React.useState(false);
  // Tracks the last locale value PATCHed to the server so the hydration-time
  // assignment doesn't fire a redundant write.
  const prevSyncedLocaleRef = React.useRef<string | null>(null);
  // The authenticated user — server locale preference rides on /users/me.
  const currentUserId = useStore((state) => state.currentUser?.id ?? null);
  const { show } = useToast();

  // GDPR-relevant consent toggles write through to the backend. When the
  // patch fails we revert the optimistic value and tell the user — the UI
  // must never display consent state the server never recorded.
  const reportConsentSyncFailure = React.useCallback(() => {
    show('Couldn’t save this privacy setting — check your connection and try again.', 'error');
  }, [show]);

  React.useEffect(() => {
    let isMounted = true;

    Promise.all([
      getStoredSettingsPreferences(),
      getStoredPushNotificationToggles(DEFAULT_PUSH_NOTIFICATION_TOGGLES),
      hydratePersistedLocale(),
    ])
      .then(([settingsPreferences, storedPushToggles, persistedLocale]) => {
        if (!isMounted) {
          return;
        }

        const localeToLanguage = mapLocaleToLanguageOption(persistedLocale) as SupportedLanguageOption;
        const isSupportedLanguageOption = LANGUAGE_OPTIONS.includes(localeToLanguage);
        setLanguage(isSupportedLanguageOption ? localeToLanguage : settingsPreferences.language);
        setEmailNotificationsEnabled(settingsPreferences.emailNotificationsEnabled);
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
        if (isMounted) {
          setIsHydrated(true);
        }
      });

    fetchPrivacyConsent()
      .then((consent) => {
        if (!isMounted) return;
        setAnalyticsOptOutState(consent.analyticsOptOut);
        setPersonalizedAdsState(consent.personalisedAds);
        setRecommendationPersonalizationState(consent.recommendationPersonalisation);
        setThirdPartySharingState(consent.partnerSharing);
        setTelemetryOptOut(consent.analyticsOptOut);
        setGateOptOut(consent.analyticsOptOut);
      })
      .catch(() => {
        // Backend unreachable — local preferences remain in effect.
      });

    return () => {
      isMounted = false;
    };
  }, []);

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

    setStoredSettingsPreferences({
      language,
      emailNotificationsEnabled,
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
    }).catch(() => {
      // Best-effort persistence should not block preferences updates.
    });
  }, [language, emailNotificationsEnabled, quietHours, mySizes, filterPresets, analyticsOptOut, developerMode, biometricEnabled, biometricLoginEnabled, personalizedAds, recommendationPersonalization, thirdPartySharing, autoTranslateMessages, isHydrated]);

  React.useEffect(() => {
    if (!isHydrated) {
      return;
    }

    setStoredPushNotificationToggles(pushNotificationToggles).catch(() => {
      // Best-effort persistence should not block preferences updates.
    });
  }, [pushNotificationToggles, isHydrated]);

  const toggleEmailNotifications = React.useCallback(() => {
    setEmailNotificationsEnabled((prev) => !prev);
  }, []);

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

  const setAnalyticsOptOutPref = React.useCallback((optOut: boolean) => {
    const previous = analyticsOptOut;
    setAnalyticsOptOutState(optOut);
    setTelemetryOptOut(optOut);
    setGateOptOut(optOut);
    patchPrivacyConsent({ analyticsOptOut: optOut }).catch(() => {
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
  }, [analyticsOptOut, reportConsentSyncFailure]);

  const toggleAnalyticsOptOut = React.useCallback(() => {
    // Resolve `next` inside the functional update so a rapid double-tap
    // flips the committed value twice instead of writing the stale closure
    // value twice.
    setAnalyticsOptOutState((prev) => {
      const next = !prev;
      setTelemetryOptOut(next);
      setGateOptOut(next);
      patchPrivacyConsent({ analyticsOptOut: next }).catch(() => {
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
  }, [reportConsentSyncFailure]);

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
    const previous = personalizedAds;
    setPersonalizedAdsState(enabled);
    patchPrivacyConsent({ personalisedAds: enabled }).catch(() => {
      setPersonalizedAdsState((current) => (current === enabled ? previous : current));
      reportConsentSyncFailure();
    });
  }, [personalizedAds, reportConsentSyncFailure]);

  const setRecommendationPersonalization = React.useCallback((enabled: boolean) => {
    const previous = recommendationPersonalization;
    setRecommendationPersonalizationState(enabled);
    patchPrivacyConsent({ recommendationPersonalisation: enabled }).catch(() => {
      setRecommendationPersonalizationState((current) => (current === enabled ? previous : current));
      reportConsentSyncFailure();
    });
  }, [recommendationPersonalization, reportConsentSyncFailure]);

  const setThirdPartySharing = React.useCallback((enabled: boolean) => {
    const previous = thirdPartySharing;
    setThirdPartySharingState(enabled);
    patchPrivacyConsent({ partnerSharing: enabled }).catch(() => {
      setThirdPartySharingState((current) => (current === enabled ? previous : current));
      reportConsentSyncFailure();
    });
  }, [thirdPartySharing, reportConsentSyncFailure]);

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
      emailNotificationsEnabled,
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
      setEmailNotificationsEnabled,
      toggleEmailNotifications,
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
      emailNotificationsEnabled,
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
      toggleEmailNotifications,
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