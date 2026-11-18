import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'fs';
import { resolve } from 'path';

function readSrc(filePath: string): string {
  return readFileSync(resolve(__dirname, '..', filePath), 'utf-8');
}

/**
 * SETTINGS ROUTE LEDGER — truthfulness audit for the settings/account
 * security surfaces. Security-relevant screens must never render fabricated
 * state: 2FA status comes from server payloads, session revocation hits real
 * endpoints, data export links only appear when the backend produced a live
 * signed URL, and account deletion reports the real synchronous outcome.
 */

describe('Route ledger — data export (request → processing → ready link)', () => {
  const screenSrc = readSrc('screens/DataExportScreen.tsx');
  const apiSrc = readSrc('services/accountApi.ts');

  it('requests the async export via the real DSAR endpoint', () => {
    expect(apiSrc).toContain("'/users/me/export/async'");
    expect(apiSrc).toContain('requestAsyncDataExport');
    expect(screenSrc).toContain('requestAsyncDataExport');
  });

  it('polls the real per-request status endpoint', () => {
    expect(apiSrc).toContain('/users/me/export/${encodeURIComponent(requestId)}');
    expect(apiSrc).toContain('fetchDataExportRequestStatus');
    expect(screenSrc).toContain('fetchDataExportRequestStatus');
  });

  it('checkDataExportStatus queries the status endpoint — it must not fabricate a new export', () => {
    const checkFn = apiSrc.slice(apiSrc.indexOf('export async function checkDataExportStatus'));
    expect(checkFn).toContain('fetchDataExportRequestStatus');
    expect(checkFn).not.toContain('requestMyDataExport');
  });

  it('only shows "ready" when the status payload carries a live downloadUrl', () => {
    expect(screenSrc).toContain("status === 'completed' && url");
    expect(screenSrc).toContain("flow === 'ready' && downloadUrl");
  });

  it('surfaces an honest expired state instead of a dead link', () => {
    expect(screenSrc).toContain("'expired'");
    expect(screenSrc).toContain('dataExport.expiredTitle');
  });

  it('polling is bounded — no indefinite spinner, manual check offered', () => {
    expect(screenSrc).toContain('POLL_MAX_ATTEMPTS');
    expect(screenSrc).toContain('pollExhausted');
    expect(screenSrc).toContain('dataExport.checkStatus');
  });

  it('cleans up the poll timer on unmount', () => {
    expect(screenSrc).toContain('clearTimeout');
    expect(screenSrc).toContain('mountedRef.current = false');
  });

  it('keeps the instant inline export writing the real payload to a file', () => {
    expect(screenSrc).toContain('requestDataExport');
    expect(screenSrc).toContain('JSON.stringify(instantResult.exportPayload');
  });
});

describe('Route ledger — account security center', () => {
  const src = readSrc('screens/AccountSecurityScreen.tsx');

  it('fetches real sessions and intervention state', () => {
    expect(src).toContain('fetchSecuritySessions');
    expect(src).toContain('fetchInterventionState');
  });

  it('revokes sessions via the real endpoint and reflects the outcome', () => {
    expect(src).toContain('revokeSecuritySession');
    expect(src).toContain('revokeOtherSecuritySessions');
    expect(src).toContain('isRevoked');
  });

  it('does not leave the recovery next-action as a dead end', () => {
    // The intervention payload carries a generic route, not a caseId — the
    // screen must resolve a real caseId (POST /incidents is idempotent and
    // returns the active case) before navigating to recovery.
    expect(src).toContain('declareCompromise');
    expect(src).toContain("navigate('AccountSecurityRecovery', { caseId: result.caseId })");
    expect(src).not.toContain("navigation.navigate('AccountSecurity');");
  });

  it('does not nest a second vertical ScrollView inside FlagshipScreen', () => {
    expect(src).toContain('scrollEnabled={false}');
  });

  it('routes all icons through AppIcon — no raw Ionicons bypass', () => {
    expect(src).not.toContain('<Ionicons');
    expect(src).not.toContain("from '@expo/vector-icons'");
  });
});

describe('Route ledger — two-factor authentication', () => {
  const src = readSrc('screens/TwoFactorSetupScreen.tsx');
  const storeSrc = readSrc('store/useStore.ts');

  it('enrollment and disable hit the real auth endpoints', () => {
    const authSrc = readSrc('services/authApi.ts');
    expect(authSrc).toContain("'/auth/2fa/enroll'");
    expect(authSrc).toContain("'/auth/2fa/verify'");
    expect(authSrc).toContain("'/auth/2fa/disable'");
  });

  it('refreshes the 2FA flag from the server payload on mount', () => {
    expect(src).toContain('fetchMyProfile');
  });

  it('sets the local flag only after server-confirmed verify/disable', () => {
    // setTwoFactorEnabled(true) must only run after verifyTwoFactorEnrollment
    // resolves; setTwoFactorEnabled(false) only after disableTwoFactor.
    const verifyIdx = src.indexOf('verifyTwoFactorEnrollment(fullCode)');
    const enableIdx = src.indexOf('setTwoFactorEnabled(true)');
    expect(verifyIdx).toBeGreaterThan(-1);
    expect(enableIdx).toBeGreaterThan(verifyIdx);
    const disableIdx = src.indexOf('await disableTwoFactor');
    const offIdx = src.indexOf('setTwoFactorEnabled(false)');
    expect(disableIdx).toBeGreaterThan(-1);
    expect(offIdx).toBeGreaterThan(disableIdx);
  });

  it('store profile hydrate syncs the top-level 2FA flag (not only currentUser)', () => {
    const fetchProfile = storeSrc.slice(
      storeSrc.indexOf('fetchMyProfile: async'),
      storeSrc.indexOf('fetchMyProfile: async') + 2200,
    );
    expect(fetchProfile).toContain('twoFactorEnabled');
    expect(fetchProfile).toMatch(/twoFactorEnabled:\s*\n?\s*typeof profile\.twoFactorEnabled/);
  });

  it('routes all icons through AppIcon — no raw Ionicons bypass', () => {
    expect(src).not.toContain('<Ionicons');
  });
});

describe('Route ledger — delete account', () => {
  const src = readSrc('screens/DeleteAccountScreen.tsx');

  it('reports the completed erasure honestly — backend deletes synchronously', () => {
    // Copy is localized — assert the i18n wiring and the en.json value.
    const en = JSON.parse(readSrc('i18n/locales/en.json'));
    expect(src).toContain("t('accountDeletion.success.deleted'");
    expect(en.settings.accountDeletion.success.deleted).toContain('Account deleted');
    expect(src).not.toContain('Account deletion submitted');
    expect(en.settings.accountDeletion.success.deleted).not.toContain('submitted');
  });

  it('requires typed confirmation, credential/OAuth proof and TOTP gate', () => {
    expect(src).toContain("DELETE_CONFIRM_PHRASE = 'DELETE'");
    expect(src).toContain('requestAccountDeletion');
    expect(src).toContain('oauthProof');
    expect(src).toContain('totpCode');
  });

  it('refreshes the server 2FA flag on mount so the TOTP field is honest', () => {
    expect(src).toContain('fetchMyProfile');
  });

  it('translates backend 409 blockers into specific copy', () => {
    expect(src).toContain('blockers');
    expect(src).toContain('open_orders');
    expect(src).toContain('pending_payouts');
  });

  it('keeps biometric re-auth gate before the deletion form', () => {
    expect(src).toContain('useBiometricGate');
    expect(src).toContain('BiometricGatePrompt');
  });

  it('routes all icons through AppIcon — no raw Ionicons bypass', () => {
    expect(src).not.toContain('<Ionicons');
    expect(src).not.toContain("from '@expo/vector-icons'");
  });
});

describe('Route ledger — blocked users', () => {
  const src = readSrc('screens/BlockedUsersScreen.tsx');

  it('renders the server block list, not a local-only list', () => {
    expect(src).toContain('getBlockedUsers');
    expect(src).toContain('serverEntries');
  });

  it('unblocks via the real endpoint and removes the row on success only', () => {
    const unblockIdx = src.indexOf('await unblockUser(userId)');
    const removeIdx = src.indexOf('removeBlockedUser(userId)');
    expect(unblockIdx).toBeGreaterThan(-1);
    expect(removeIdx).toBeGreaterThan(unblockIdx);
  });

  it('has loading, error-with-retry and empty states', () => {
    expect(src).toContain('isInitialLoading');
    expect(src).toContain('loadError');
    expect(src).toMatch(/ctaLabel=.*retry/i);
    expect(src).toContain("t('blockedUsers.emptyTitle')");
  });
});

describe('Route ledger — saved addresses', () => {
  const src = readSrc('screens/SavedAddressesScreen.tsx');

  it('lists and deletes via the real commerce endpoints', () => {
    expect(src).toContain('listUserAddresses');
    expect(src).toContain('deleteUserAddress');
  });

  it('error fallback populates the list honestly — never "populated" with zero rows', () => {
    // A fetch failure with a cached local address must map it into the list;
    // claiming 'populated' with an empty array renders a fabricated count.
    const catchBlock = src.slice(src.indexOf('} catch (error) {'));
    expect(catchBlock).toContain('setAddresses([');
    expect(catchBlock).not.toMatch(/savedAddress\) \{\s*setLoadState\('populated'\)/);
  });

  it('confirms destructive removal and reports real outcome', () => {
    expect(src).toContain('ConfirmationSheet');
    expect(src).toContain('Remove address');
    expect(src).toContain('Address removed');
  });

  it('routes all icons through AppIcon — no raw Ionicons bypass', () => {
    expect(src).not.toContain('<Ionicons');
  });
});

describe('Route ledger — language picker', () => {
  const src = readSrc('components/LanguagePickerSheet.tsx');
  const prefsSrc = readSrc('preferences/settingsPreferences.ts');

  it('picker options match the real supported-locale set', () => {
    const localeFiles = readdirSync(resolve(__dirname, '../i18n/locales'))
      .filter((f) => f.endsWith('.json'))
      .map((f) => f.replace('.json', ''))
      .sort();
    // Extract locale codes declared in LOCALE_DISPLAY_INFO
    const declared = [...prefsSrc.matchAll(/locale: '([a-z]{2})', endonym:/g)].map((m) => m[1]).sort();
    expect(declared).toEqual(localeFiles);
  });

  it('every declared locale maps to a language option', () => {
    const declared = [...prefsSrc.matchAll(/locale: '([a-z]{2})', endonym:/g)].map((m) => m[1]);
    for (const locale of declared) {
      expect(src).toContain(`${locale}:`);
    }
  });

  it('routes all icons through AppIcon — no raw Ionicons bypass', () => {
    expect(src).not.toContain('<Ionicons');
  });
});

describe('Route ledger — consent & settings hub integrity', () => {
  it('consent toggles write through to the real endpoint with rollback', () => {
    const ctxSrc = readSrc('context/SettingsPreferencesContext.tsx');
    expect(ctxSrc).toContain('patchPrivacyConsent');
    expect(ctxSrc).toContain('reportConsentSyncFailure');
    expect(ctxSrc).toContain('fetchPrivacyConsent');
  });

  it('consentApi hits the real consent endpoints', () => {
    const apiSrc = readSrc('services/consentApi.ts');
    expect(apiSrc).toContain("'/users/me/consent'");
  });

  it('settings search only navigates to registered routes', () => {
    const metaSrc = readSrc('hooks/settings/settingsRouteMetadata.ts');
    const navSrc = readSrc('navigation/AppNavigator.tsx');
    const routeKeys = [...metaSrc.matchAll(/key: '([A-Za-z]+)'/g)].map((m) => m[1]);
    const missing = routeKeys.filter((k) => !navSrc.includes(`name="${k}"`));
    expect(missing).toEqual([]);
  });

  it('no fabricated "coming soon" or "not available yet" rows in settings sections', () => {
    for (const f of [
      'components/settings/SettingsAccountSection.tsx',
      'components/settings/SettingsBuyingSellingSection.tsx',
      'components/settings/SettingsNotificationsSection.tsx',
      'components/settings/SettingsExperienceSection.tsx',
      'components/settings/SettingsConnectedServicesSection.tsx',
      'components/settings/SettingsHelpLegalSection.tsx',
      'components/settings/SettingsAdvancedSection.tsx',
      'components/settings/SettingsAccountActionsSection.tsx',
      'components/settings/SettingsSyncSection.tsx',
    ]) {
      const src = readSrc(f);
      expect(src).not.toMatch(/coming soon/i);
      expect(src).not.toMatch(/not available yet/i);
      expect(src).not.toMatch(/placeholder/i);
    }
  });
});
