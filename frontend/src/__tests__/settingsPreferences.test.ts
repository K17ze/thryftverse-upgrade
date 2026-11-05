import { beforeEach, describe, expect, it, vi } from 'vitest';

const asyncStorageMock = vi.hoisted(() => ({
  getItem: vi.fn(),
  setItem: vi.fn(),
}));

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: asyncStorageMock,
}));

import {
  buildDefaultPushNotificationToggles,
  countEnabledPushNotificationToggles,
  DEFAULT_QUIET_HOURS,
  DEFAULT_SETTINGS_PREFERENCES,
  DEVICE_SETTINGS_PREF_STORAGE_KEY,
  getStoredPushNotificationToggles,
  getStoredSettingsPreferences,
  PUSH_NOTIF_PREF_STORAGE_KEY,
  SETTINGS_PREF_STORAGE_KEY,
  setStoredPushNotificationToggles,
  setStoredSettingsPreferences,
} from '../preferences/settingsPreferences';

describe('settings preference helpers', () => {
  it('builds a default push-toggle map with all keys enabled', () => {
    const toggles = buildDefaultPushNotificationToggles(['messages', 'offers', 'priceDrops']);

    expect(toggles).toEqual({
      messages: true,
      offers: true,
      priceDrops: true,
    });
  });

  it('counts only enabled push notification types', () => {
    const enabledCount = countEnabledPushNotificationToggles({
      messages: true,
      offers: false,
      wishlist: true,
      news: false,
    });

    expect(enabledCount).toBe(2);
  });

  it('handles empty push toggle sets', () => {
    expect(countEnabledPushNotificationToggles({})).toBe(0);
  });
});

describe('settings preference persistence', () => {
  beforeEach(() => {
    asyncStorageMock.getItem.mockReset();
    asyncStorageMock.setItem.mockReset();
  });

  it('reads stored settings preferences when payload is valid', async () => {
    asyncStorageMock.getItem
      .mockResolvedValueOnce(JSON.stringify({ language: 'French (FR)' }))
      .mockResolvedValueOnce(JSON.stringify({ language: 'German (DE)', mySizes: ['legacy-private'] }))
      .mockResolvedValueOnce(JSON.stringify({ emailNotificationsEnabled: false, analyticsOptOut: true }));

    const preferences = await getStoredSettingsPreferences('account-a');

    expect(asyncStorageMock.getItem.mock.calls).toEqual([
      [DEVICE_SETTINGS_PREF_STORAGE_KEY],
      [SETTINGS_PREF_STORAGE_KEY],
      ['thryftverse:settings-account-pref:v1:account-a'],
    ]);
    expect(preferences).toEqual({
      language: 'French (FR)',
      emailNotificationsEnabled: false,
      quietHours: DEFAULT_QUIET_HOURS,
      mySizes: [],
      filterPresets: [],
      analyticsOptOut: true,
      developerMode: false,
      biometricEnabled: true,
      biometricLoginEnabled: false,
      personalizedAds: false,
      recommendationPersonalization: true,
      thirdPartySharing: false,
      autoTranslateMessages: false,
    });
  });

  it('falls back to defaults when stored settings payload is malformed', async () => {
    asyncStorageMock.getItem.mockResolvedValueOnce('not-json');

    const preferences = await getStoredSettingsPreferences();

    expect(preferences).toEqual(DEFAULT_SETTINGS_PREFERENCES);
  });

  it('defaults analyticsOptOut to false when not present in storage', async () => {
    asyncStorageMock.getItem.mockResolvedValueOnce(
      JSON.stringify({ language: 'English (EN)' })
    );

    const preferences = await getStoredSettingsPreferences();

    expect(preferences.analyticsOptOut).toBe(false);
  });

  it('writes settings preferences to storage', async () => {
    asyncStorageMock.setItem.mockResolvedValue(undefined);

    await setStoredSettingsPreferences({
      language: 'Spanish (ES)',
      emailNotificationsEnabled: true,
      quietHours: DEFAULT_QUIET_HOURS,
      mySizes: [],
      filterPresets: [],
      analyticsOptOut: true,
      developerMode: false,
      biometricEnabled: true,
      biometricLoginEnabled: false,
      personalizedAds: false,
      recommendationPersonalization: true,
      thirdPartySharing: false,
      autoTranslateMessages: false,
    }, 'account-a');

    expect(asyncStorageMock.setItem.mock.calls).toEqual([
      [DEVICE_SETTINGS_PREF_STORAGE_KEY, JSON.stringify({
        language: 'Spanish (ES)', developerMode: false, biometricEnabled: true, biometricLoginEnabled: false,
      })],
      ['thryftverse:settings-account-pref:v1:account-a', JSON.stringify({
        emailNotificationsEnabled: true, quietHours: DEFAULT_QUIET_HOURS, mySizes: [], filterPresets: [],
        analyticsOptOut: true, personalizedAds: false, recommendationPersonalization: true,
        thirdPartySharing: false, autoTranslateMessages: false,
      })],
    ]);
  });
  it('keeps unowned legacy private values quarantined while retaining safe device preferences', async () => {
    asyncStorageMock.getItem
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(JSON.stringify({ language: 'Japanese (JA)', mySizes: ['legacy-size'], analyticsOptOut: true }))
      .mockResolvedValueOnce(null);

    const preferences = await getStoredSettingsPreferences('account-b');

    expect(preferences.language).toBe('Japanese (JA)');
    expect(preferences.mySizes).toEqual([]);
    expect(preferences.analyticsOptOut).toBe(false);
    expect(asyncStorageMock.setItem).not.toHaveBeenCalled();
  });
});

describe('push notification toggle persistence', () => {
  const defaultToggles = {
    messages: true,
    offers: true,
    wishlist: true,
  };

  beforeEach(() => {
    asyncStorageMock.getItem.mockReset();
    asyncStorageMock.setItem.mockReset();
  });

  it('merges stored boolean toggle values onto defaults', async () => {
    asyncStorageMock.getItem.mockResolvedValueOnce(
      JSON.stringify({ messages: false, offers: true, wishlist: 'invalid', unknown: false })
    );

    const toggles = await getStoredPushNotificationToggles(defaultToggles, 'account-a');

    expect(asyncStorageMock.getItem).toHaveBeenCalledWith(`${PUSH_NOTIF_PREF_STORAGE_KEY}:account-a`);
    expect(toggles).toEqual({
      messages: false,
      offers: true,
      wishlist: true,
    });
  });

  it('falls back to defaults when reading push toggles throws', async () => {
    asyncStorageMock.getItem.mockRejectedValueOnce(new Error('storage unavailable'));

    const toggles = await getStoredPushNotificationToggles(defaultToggles);

    expect(toggles).toEqual(defaultToggles);
  });

  it('writes push toggles to storage', async () => {
    const nextToggles = {
      messages: false,
      offers: false,
      wishlist: true,
    };

    asyncStorageMock.setItem.mockResolvedValueOnce(undefined);
    await setStoredPushNotificationToggles(nextToggles, 'account-a');

    expect(asyncStorageMock.setItem).toHaveBeenCalledWith(
      `${PUSH_NOTIF_PREF_STORAGE_KEY}:account-a`,
      JSON.stringify(nextToggles)
    );
  });
});
