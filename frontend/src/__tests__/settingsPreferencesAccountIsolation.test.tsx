import React from 'react';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { account, preferenceLoads, preferenceDelays, preferenceWrites, pushWrites, fetchConsentMock, patchConsentMock, showMock } = vi.hoisted(() => ({
  account: { id: 'user-a' as string | null, listeners: new Set<() => void>() },
  preferenceLoads: [] as string[],
  preferenceDelays: new Map<string, Promise<unknown>>(),
  preferenceWrites: [] as Array<{ ownerId: string | null; value: unknown }>,
  pushWrites: [] as Array<{ ownerId: string | null; value: unknown }>,
  fetchConsentMock: vi.fn(),
  patchConsentMock: vi.fn(),
  showMock: vi.fn(),
}));

vi.mock('../store/useStore', async () => {
  const ReactRuntime = await import('react');
  return {
    useStore: (selector: (state: { currentUser: { id: string } | null }) => unknown) =>
      ReactRuntime.useSyncExternalStore(
        (notify) => { account.listeners.add(notify); return () => account.listeners.delete(notify); },
        () => selector({ currentUser: account.id ? { id: account.id } : null }),
        () => selector({ currentUser: account.id ? { id: account.id } : null }),
      ),
  };
});

vi.mock('../preferences/settingsPreferences', async () => {
  const real = await vi.importActual<typeof import('../preferences/settingsPreferences')>('../preferences/settingsPreferences');
  const privateByOwner = {
    'user-a': { mySizes: ['A-size'], autoTranslateMessages: false },
    'user-b': { mySizes: ['B-size'], autoTranslateMessages: true },
  } as Record<string, Record<string, unknown>>;
  const togglesByOwner = {
    'user-a': { messages: false },
    'user-b': { messages: true },
  } as Record<string, Record<string, boolean>>;
  return {
    ...real,
    getStoredSettingsPreferences: async (ownerId: string | null) => {
      preferenceLoads.push(ownerId ?? '<guest>');
      const delayed = preferenceDelays.get(ownerId ?? '<guest>');
      if (delayed) return delayed;
      return {
        ...real.DEFAULT_SETTINGS_PREFERENCES,
        language: 'French (FR)',
        developerMode: true,
        biometricEnabled: false,
        ...privateByOwner[ownerId ?? '']
      };
    },
    getStoredPushNotificationToggles: async (_defaults: unknown, ownerId: string | null) =>
      togglesByOwner[ownerId ?? ''] ?? {},
    setStoredSettingsPreferences: async (value: unknown, ownerId: string | null) => {
      preferenceWrites.push({ ownerId, value });
    },
    setStoredPushNotificationToggles: async (value: unknown, ownerId: string | null) => {
      pushWrites.push({ ownerId, value });
    },
  };
});

vi.mock('../i18n', () => ({
  mapLanguageOptionToLocale: () => 'fr',
  setI18nLocale: vi.fn(),
}));
vi.mock('../i18n/i18n', () => ({
  hydratePersistedLocale: async () => 'fr',
  mapLocaleToLanguageOption: () => 'French (FR)',
  setI18nLocale: vi.fn(async () => undefined),
}));
vi.mock('../lib/telemetry', () => ({ setAnalyticsOptOut: vi.fn() }));
vi.mock('../analytics/analyticsGate', () => ({ setAnalyticsOptOut: vi.fn() }));
vi.mock('../services/consentApi', () => ({
  fetchPrivacyConsent: (...args: unknown[]) => fetchConsentMock(...args),
  patchPrivacyConsent: (...args: unknown[]) => patchConsentMock(...args),
}));
vi.mock('../services/profileApi', () => ({ fetchMyProfile: async () => ({ locale: null }) }));
// The context now syncs account sizes on user change (fetchMyAccountSizes).
// The whole-module mock must offer it — an empty list is the handled
// "empty account: keep the device list" path and stays out of the way of
// the locale/consent isolation these cases assert.
vi.mock('../services/accountApi', () => ({
  updateLocalePreferences: vi.fn(async () => undefined),
  fetchMyAccountSizes: vi.fn(async () => []),
  addMyAccountSize: vi.fn(async () => undefined),
  removeMyAccountSize: vi.fn(async () => undefined),
}));
vi.mock('../utils/createStableId', () => ({ makeStableId: () => 'stable-id' }));
vi.mock('../context/ToastContext', () => ({ useToast: () => ({ show: showMock }) }));
import { SettingsPreferencesProvider, useSettingsPreferences } from '../context/SettingsPreferencesContext';
import { setAccountScope } from '../lib/accountScope';
import { DEFAULT_SETTINGS_PREFERENCES } from '../preferences/settingsPreferences';

let current!: ReturnType<typeof useSettingsPreferences>;
function Probe() {
  current = useSettingsPreferences();
  return null;
}

function consent(analyticsOptOut: boolean, personalisedAds = false) {
  return {
    analyticsOptOut,
    personalisedAds,
    recommendationPersonalisation: true,
    partnerSharing: false,
    updatedAt: null,
  };
}

function switchTo(ownerId: string | null) {
  account.id = ownerId;
  setAccountScope(ownerId);
  for (const listener of account.listeners) listener();
}

async function settleEffects() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
}

describe('mounted settings preference account isolation', () => {
  let renderer: ReactTestRenderer | undefined;
  beforeEach(() => {
    renderer?.unmount();
    renderer = undefined;
    account.listeners.clear();
    account.id = 'user-a';
    setAccountScope('user-a');
    preferenceLoads.length = 0;
    preferenceDelays.clear();
    preferenceWrites.length = 0;
    pushWrites.length = 0;
    vi.clearAllMocks();
    fetchConsentMock.mockResolvedValue(consent(false));
    patchConsentMock.mockResolvedValue(consent(false));
  });

  it('changes account preferences in place while retaining device language and security settings', async () => {
    await act(async () => { renderer = create(<SettingsPreferencesProvider><Probe /></SettingsPreferencesProvider>); });
    await settleEffects();
    expect(current.mySizes).toEqual(['A-size']);
    expect(current.language).toBe('French (FR)');
    expect(current.biometricEnabled).toBe(false);

    await act(async () => switchTo('user-b'));
    await settleEffects();

    expect(current.mySizes).toEqual(['B-size']);
    expect(current.autoTranslateMessages).toBe(true);
    expect(current.language).toBe('French (FR)');
    expect(current.developerMode).toBe(true);
    expect(current.biometricEnabled).toBe(false);
    expect(preferenceLoads).toEqual(['user-a', 'user-b']);
    expect(preferenceWrites.every((write) => write.ownerId === 'user-a' || write.ownerId === 'user-b')).toBe(true);
    expect(pushWrites.every((write) => write.ownerId === 'user-a' || write.ownerId === 'user-b')).toBe(true);
  });

  it('ignores consent reads and rollback failures that finish for the previous account', async () => {
    let resolveConsentA!: (value: ReturnType<typeof consent>) => void;
    let rejectPatchA!: (reason: Error) => void;
    fetchConsentMock
      .mockImplementationOnce(() => new Promise((resolve) => { resolveConsentA = resolve; }))
      .mockResolvedValueOnce(consent(false, false));
    patchConsentMock.mockImplementationOnce(() => new Promise((_resolve, reject) => { rejectPatchA = reject; }));

    await act(async () => { renderer = create(<SettingsPreferencesProvider><Probe /></SettingsPreferencesProvider>); });
    await settleEffects();
    act(() => current.setPersonalizedAds(true));
    expect(current.personalizedAds).toBe(true);

    await act(async () => switchTo('user-b'));
    await settleEffects();
    expect(current.personalizedAds).toBe(false);
    expect(current.analyticsOptOut).toBe(false);

    await act(async () => {
      resolveConsentA(consent(true, true));
      rejectPatchA(new Error('late account A failure'));
      await Promise.resolve();
    });

    expect(current.personalizedAds).toBe(false);
    expect(current.analyticsOptOut).toBe(false);
    expect(showMock).not.toHaveBeenCalled();
  });

  it('applies fast server consent after a delayed local read so local state cannot overwrite it', async () => {
    let resolveLocalB!: (value: unknown) => void;
    preferenceDelays.set('user-b', new Promise((resolve) => { resolveLocalB = resolve; }));
    fetchConsentMock.mockResolvedValue(consent(false, false));

    await act(async () => { renderer = create(<SettingsPreferencesProvider><Probe /></SettingsPreferencesProvider>); });
    await settleEffects();
    expect(fetchConsentMock).toHaveBeenCalledTimes(1);

    await act(async () => switchTo('user-b'));
    await settleEffects();
    expect(current.mySizes).toEqual([]);
    expect(current.analyticsOptOut).toBe(true);
    // B's consent request waits until B's local settings have loaded.
    expect(fetchConsentMock).toHaveBeenCalledTimes(1);

    resolveLocalB({
      ...DEFAULT_SETTINGS_PREFERENCES,
      personalizedAds: true,
      analyticsOptOut: true,
    });
    await settleEffects();
    expect(fetchConsentMock).toHaveBeenCalledTimes(2);
    await settleEffects();

    expect(current.personalizedAds).toBe(false);
    expect(current.analyticsOptOut).toBe(false);
  });
});
