'use client';

/**
 * Settings surface — orchestrator. Mirrors the native SettingsScreen
 * structure: identity row + Thryft balance, then grouped hairline
 * sections (Your account → Buying & selling → Notifications →
 * Experience → Connected services → Help & legal) with the destructive
 * account actions separated at the bottom.
 *
 * Appearance control writes localStorage 'thryftverse.theme' +
 * document.documentElement.dataset.theme — same contract as the pre-paint
 * resolver in layout.tsx, which follows the OS while no key is stored and
 * re-resolves on the 'thryftverse:theme-mode' window event.
 * Decomposed into modular domain components (< 400 LOC standard):
 *  - SettingsSearch
 *  - SettingsIdentityRow
 *  - SettingsExperienceSection
 *  - SettingsModals
 */

import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { SettingsSection } from './SettingsSection';
import { SettingsRow } from './SettingsRow';
import { DeleteAccountRow } from './DataView';
import { SettingsSearch } from './SettingsSearch';
import { SettingsIdentityRow } from './SettingsIdentityRow';
import { SettingsHealthPills } from './SettingsHealthPills';
import { SettingsExperienceSection } from './SettingsExperienceSection';
import { SettingsModals } from './SettingsModals';
import { SettingsRouteSync } from './SettingsRouteSync';
import type { SettingsDestination, SettingsSheetId } from './settingsDestinations';
import { isSettingsSheetId, settingsSectionId } from './settingsDestinations';
import { useSession } from '@/lib/session/SessionProvider';
import { useToast } from '@/components/ui/Toast';
import { useWalletData } from '@/components/wallet/useWalletData';
import { useHydrated } from '@/lib/store/useStore';
import { useSettingsPrefs } from '@/lib/store/settingsPrefs';
import { DEFAULT_CURRENCY_CODE, toSupportedCurrency } from '@/lib/constants/currencies';
import { useDensity } from '@/lib/density';
import { useAccent } from '@/lib/accent';
import { useLocale } from '@/lib/i18n/useLocale';

const THEME_KEY = 'thryftverse.theme';
/** 'system' = no stored key — the layout resolver follows the OS. */
export type ThemeMode = 'system' | 'light' | 'dark';
const THEME_MODE_EVENT = 'thryftverse:theme-mode';
const SYSTEM_THEME_QUERY = '(prefers-color-scheme: light)';
type SheetId = SettingsSheetId | null;

export function SettingsView() {
  const router = useRouter();
  const { user, signOut, isGuest } = useSession();
  const { show } = useToast();
  const [sheet, setSheet] = useState<SheetId>(null);
  const [themeMode, setThemeModeState] = useState<ThemeMode>('system');
  // Resolved theme ('light'|'dark') — feeds the accent swatch preview and
  // the search-destination toggle. Tracked separately from the mode so a
  // 'system' choice still knows which theme is actually applied.
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const { locale, locales } = useLocale();
  const language = locales.find((l) => l.code === locale)?.label ?? 'English';
  const [settingsQuery, setSettingsQuery] = useState('');
  const [signOutConfirm, setSignOutConfirm] = useState(false);
  // The wallet row reads the same hook /wallet uses — live snapshot in
  // live mode, the shared fixture in fixture mode; no value while loading.
  const { data: wallet, isError: walletError, isFetching: walletPending } = useWalletData();
  // Persisted display prefs — hydration-gated so SSR and the first client
  // render agree before the stored choice lands.
  const hydrated = useHydrated();
  const { density, setDensity } = useDensity();
  const { accent, setAccent } = useAccent();
  // Display-currency pref — persisted slice; a foreign stored value
  // resolves to the default rather than reaching the formatters.
  const storedCurrency = useSettingsPrefs((s) => s.preferredCurrency);
  const setPreferredCurrency = useSettingsPrefs((s) => s.setPreferredCurrency);
  const currencyCode = toSupportedCurrency(storedCurrency) ?? DEFAULT_CURRENCY_CODE;

  // Hydrate from the document + stored key — the pre-paint resolver in
  // layout.tsx already applied stored/system theme, then keep this view
  // in step when the OS flips (system mode) or another surface re-syncs.
  useEffect(() => {
    const stored = window.localStorage.getItem(THEME_KEY);
    setThemeModeState(stored === 'light' || stored === 'dark' ? stored : 'system');
    const sync = () => {
      const current = document.documentElement.dataset.theme;
      if (current === 'light' || current === 'dark') setTheme(current);
    };
    sync();
    const mq = window.matchMedia(SYSTEM_THEME_QUERY);
    mq.addEventListener('change', sync);
    window.addEventListener(THEME_MODE_EVENT, sync);
    return () => {
      mq.removeEventListener('change', sync);
      window.removeEventListener(THEME_MODE_EVENT, sync);
    };
  }, []);

  // Desktop-rail deep links — sheet-backed destinations (language, accent,
  // density, …) arrive as /settings?sheet=… and open the matching index
  // sheet. The param is validated against the known sheet ids.
  const [sheetParam, setSheetParam] = useState<string | null>(null);
  const previousRouteSheet = useRef<string | null>(null);
  const syncRouteSheet = useCallback((candidate: string | null) => {
    const previous = previousRouteSheet.current;
    previousRouteSheet.current = candidate;
    setSheetParam(candidate);
    if (isSettingsSheetId(candidate)) setSheet(candidate);
    else if (isSettingsSheetId(previous)) {
      setSheet((current) => current === previous ? null : current);
    }
  }, []);

  /** Closing a sheet that was opened via ?sheet= also drops the param so
   *  the same rail link (or another sheet link) can open it again. */
  const closeSheet = () => {
    setSheet(null);
    if (sheetParam) router.replace('/settings', { scroll: false });
  };

  /** 'system' clears the stored key so the resolver follows the OS again;
   *  explicit modes write key + dataset. The event re-runs the layout
   *  resolver so its OS-follow subscription re-evaluates without reload. */
  const setThemeMode = (mode: ThemeMode) => {
    const resolved: 'light' | 'dark' =
      mode === 'system'
        ? window.matchMedia(SYSTEM_THEME_QUERY).matches
          ? 'light'
          : 'dark'
        : mode;
    if (mode === 'system') {
      window.localStorage.removeItem(THEME_KEY);
    } else {
      window.localStorage.setItem(THEME_KEY, mode);
    }
    document.documentElement.dataset.theme = resolved;
    setTheme(resolved);
    setThemeModeState(mode);
    window.dispatchEvent(new Event(THEME_MODE_EVENT));
  };

  const handleSignOut = () => {
    signOut();
    show('Signed out', 'info');
    router.push('/auth');
  };

  /** Search-result activation — routes push, index sheets open in place,
      and the theme row toggles directly (it lives on this page). */
  const activateDestination = (d: SettingsDestination) => {
    switch (d.target.kind) {
      case 'route':
        router.push(d.target.href);
        return;
      case 'sheet':
        setSheet(d.target.sheet);
        return;
      case 'theme': {
        // Search-hit toggle — picks the explicit opposite of the theme
        // currently resolved on the document (works from 'system' too).
        const resolved =
          document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
        setThemeMode(resolved === 'light' ? 'dark' : 'light');
        return;
      }
    }
  };

  const searching = settingsQuery.trim().length > 0;

  return (
    <>
      <Suspense fallback={null}>
        <SettingsRouteSync onChange={syncRouteSheet} />
      </Suspense>
      <SettingsSearch
        query={settingsQuery}
        onQueryChange={setSettingsQuery}
        onActivate={activateDestination}
      />

      {searching ? null : (
        <>
          <SettingsIdentityRow
            user={user}
            isGuest={isGuest}
            wallet={wallet}
            walletError={walletError}
            walletPending={walletPending}
            onSignIn={() => router.push('/auth')}
          />

          {/* Account-health pills — completed security steps only, each
              derived from real session/account state (mobile
              SettingsHealthPills grammar). */}
          <SettingsHealthPills />

          <SettingsSection
            id={settingsSectionId('Your account')}
            title="Your account"
          >
            <SettingsRow icon="edit" label="Edit profile" href="/profile/edit" />
            <SettingsRow
              icon="profile"
              label="Personal info"
              subtitle="Email, phone and date of birth"
              href="/settings/personal"
            />
            <SettingsRow
              icon="key"
              label="Security"
              subtitle="Password, two-factor and sessions"
              href="/settings/security"
            />
            <SettingsRow
              icon="lockOpen"
              label="Recovery codes"
              subtitle="Backup codes for two-factor sign-in"
              href="/settings/security/recovery"
            />
            <SettingsRow
              icon="link"
              label="Connected accounts"
              subtitle="Google, Apple and Facebook sign-in"
              href="/settings/security/connected"
            />
            <SettingsRow
              icon="settings"
              label="Account control"
              subtitle="Restrict, export and delete"
              href="/settings/security/control"
            />
            <SettingsRow
              icon="verified"
              label="Verification"
              subtitle="Confirm your identity"
              onClick={() => setSheet('verification')}
            />
            <SettingsRow
              icon="fingerprint"
              label="Age confirmation"
              onClick={() => setSheet('age')}
            />
            <SettingsRow
              icon="shield"
              label="Privacy"
              subtitle="Visibility, blocked and restricted members"
              href="/settings/privacy"
            />
            <SettingsRow
              icon="inbox"
              label="Messaging"
              subtitle="Who can message you and chat privacy"
              href="/settings/messaging"
            />
            <SettingsRow
              icon="download"
              label="Data & export"
              subtitle="Consent choices and your data"
              href="/settings/data"
            />
          </SettingsSection>

          <SettingsSection
            id={settingsSectionId('Buying & selling')}
            title="Buying & selling"
          >
            <SettingsRow icon="location" label="Addresses" href="/settings/addresses" />
            <SettingsRow icon="card" label="Payments" href="/settings/payments" />
            <SettingsRow icon="box" label="Shipping preferences" href="/settings/postage" />
            <SettingsRow
              icon="dashboard"
              label="Seller hub"
              subtitle="Listings, orders and payouts"
              href="/seller-hub"
            />
            <SettingsRow
              icon="analytics"
              label="Creator analytics"
              subtitle="Views, engagement and earnings"
              href="/creator-analytics"
            />
            <SettingsRow
              icon="bag"
              label="Holiday mode"
              subtitle="Pause your shop while you're away"
              href="/seller-hub/settings"
            />
          </SettingsSection>

          <SettingsSection
            id={settingsSectionId('Notifications')}
            title="Notifications"
          >
            <SettingsRow
              icon="notifications"
              label="Notifications"
              subtitle="Push, email and quiet hours"
              href="/settings/notifications"
            />
          </SettingsSection>

          <SettingsExperienceSection
            themeMode={themeMode}
            setThemeMode={setThemeMode}
            hydrated={hydrated}
            accent={accent}
            density={density}
            currencyCode={currencyCode}
            language={language}
            onOpenSheet={setSheet}
          />

          <SettingsSection
            id={settingsSectionId('Connected services')}
            title="Connected services"
          >
            <SettingsRow
              icon="sparkles"
              label="AI agents"
              subtitle="Automated helpers for your closet"
              href="/agents"
            />
          </SettingsSection>

          <SettingsSection
            id={settingsSectionId('Help & legal')}
            title="Help & legal"
          >
            <SettingsRow icon="help" label="Help centre" href="/help" />
            <SettingsRow
              icon="chat"
              label="Support centre"
              subtitle="Cases and resolution centre"
              href="/support"
            />
            <SettingsRow
              icon="flag"
              label="Report a problem"
              onClick={() => setSheet('report')}
            />
            <SettingsRow icon="shieldCheck" label="Appeal a decision" href="/appeal" />
            <SettingsRow icon="document" label="Terms of service" href="/terms" />
            <SettingsRow icon="lock" label="Privacy policy" href="/privacy" />
            <SettingsRow icon="info" label="About Thryftverse" href="/about" />
          </SettingsSection>

          {/* Destructive/account actions — separated at the bottom, mirroring
              the mobile "Account" group. Guests get the sign-in prompt at the
              top of the page instead of a destructive zone. */}
          {!isGuest ? (
            <div className="mt-8 border-y border-border-subtle">
              <SettingsRow
                icon="exit"
                label="Sign out"
                danger
                onClick={() => setSignOutConfirm(true)}
              />
              <DeleteAccountRow />
            </div>
          ) : null}

          <p className="px-4 pb-4 pt-6 text-center text-meta text-text-muted sm:px-5">
            Thryftverse 1.0 · Made for circular fashion
          </p>
        </>
      )}

      <SettingsModals
        sheet={sheet}
        onCloseSheet={closeSheet}
        signOutConfirm={signOutConfirm}
        onDismissSignOut={() => setSignOutConfirm(false)}
        onConfirmSignOut={() => {
          setSignOutConfirm(false);
          handleSignOut();
        }}
        theme={theme}
        accent={accent}
        onSelectAccent={setAccent}
        density={density}
        onSelectDensity={setDensity}
        currency={currencyCode}
        onSelectCurrency={setPreferredCurrency}
      />
    </>
  );
}
