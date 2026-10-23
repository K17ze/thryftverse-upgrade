'use client';

/**
 * SettingsHealthPills — web port of the mobile
 * frontend/src/components/settings/SettingsHealthPills.tsx.
 *
 * A quiet row of status chips under the identity/balance block showing
 * COMPLETED account-health steps at a glance: email confirmed, 2FA,
 * passkey, saved payment method, saved address. Each chip is a check +
 * label derived from real session/account state only:
 *
 *  - email       — /users/me contact fields live, the demo record in
 *                  fixture (useAccountContact, same as Personal info);
 *  - 2FA         — accountIdentity.twoFactorEnabled live, the persisted
 *                  pref slice in fixture (TwoFactorSection's truth);
 *  - passkey     — the shared ['security','passkeys'] query live, the
 *                  persisted passkey records in fixture (PasskeysSection);
 *  - payment     — useManagedPaymentMethods (server rail live, saved
 *                  overlay fixture);
 *  - address     — useManagedAddresses (server rail live, saved overlay
 *                  fixture).
 *
 * Incomplete or unreadable steps are OMITTED — never rendered as red
 * warnings, never a fabricated check. Loading, error and unresolved
 * states simply produce no pill (native grammar). Renders only for a
 * signed-in user after hydration — persisted slices differ between SSR
 * and the first client render.
 */

import { useQuery } from '@tanstack/react-query';
import { Icon } from '@/components/ui/Icon';
import { useHydrated } from '@/lib/store/useStore';
import { useSettingsPrefs } from '@/lib/store/settingsPrefs';
import { useSession } from '@/lib/session/SessionProvider';
import { useAccountContact } from './useAccountContact';
import { useManagedAddresses, useManagedPaymentMethods } from '@/lib/hooks/instrument-queries';
import { DATA_MODE } from '@/lib/api/client';
import * as securityService from '@/lib/api/services/security';

const isLive = DATA_MODE === 'live';

function HealthPill({ label }: { label: string }) {
  return (
    <li className="inline-flex items-center gap-1 rounded-full bg-success-subtle px-2.5 py-1">
      <Icon name="verified" size={12} className="shrink-0 text-success-text" />
      <span className="text-meta font-semibold text-success-text">{label}</span>
    </li>
  );
}

export function SettingsHealthPills() {
  const hydrated = useHydrated();
  const { user, isGuest, accountIdentity } = useSession();
  const { contact } = useAccountContact();

  const fixtureTwoFactor = useSettingsPrefs((s) => s.twoFactorEnabled);
  const fixturePasskeys = useSettingsPrefs((s) => s.passkeys);

  // Same query key + fetcher as PasskeysSection — the pill reads the
  // shared cache rather than owning a second request.
  const livePasskeys = useQuery({
    queryKey: ['security', 'passkeys'],
    queryFn: ({ signal }) => securityService.listPasskeys(signal),
    enabled: isLive && !!user,
    staleTime: 15_000,
  });

  const { methods, isLoading: methodsLoading, isError: methodsError } =
    useManagedPaymentMethods();
  const { addresses, isLoading: addressesLoading, isError: addressesError } =
    useManagedAddresses();

  if (!hydrated || isGuest || !user) return null;

  const pills: string[] = [];

  // Unreadable states yield no pill — the list only ever asserts truths.
  if (contact?.emailVerified === true) pills.push('Email confirmed');
  if (isLive ? accountIdentity?.twoFactorEnabled === true : fixtureTwoFactor) {
    pills.push('2FA');
  }
  if (
    isLive
      ? (livePasskeys.data?.length ?? 0) > 0
      : fixturePasskeys.length > 0
  ) {
    pills.push('Passkey');
  }
  if (!methodsLoading && !methodsError && methods.length > 0) pills.push('Payment');
  if (!addressesLoading && !addressesError && addresses.length > 0) pills.push('Address');

  if (pills.length === 0) return null;

  return (
    <ul
      aria-label="Account health"
      className="mb-8 flex flex-wrap gap-1.5 px-4 sm:px-5"
    >
      {pills.map((label) => (
        <HealthPill key={label} label={label} />
      ))}
    </ul>
  );
}
