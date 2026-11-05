import { deactivateBrowserPushDevice } from './notifications';

const STORAGE_PREFIX = 'webpush-device-id:v1:';

/** Remove this owner's browser subscription on logout or account change.
 * Server revocation is best effort because an expired session may no longer
 * authorize it; local unsubscribe still prevents alerts appearing in a
 * signed-out browser. */
export async function unregisterBrowserPushForOwner(ownerId: string): Promise<void> {
  if (typeof window === 'undefined') return;
  const storageKey = `${STORAGE_PREFIX}${ownerId}`;
  let rawDeviceId: string | null = null;
  try { rawDeviceId = window.localStorage.getItem(storageKey); } catch { /* still remove the browser subscription */ }
  const deviceId = rawDeviceId ? Number(rawDeviceId) : null;
  const serverRevocation = deviceId && Number.isInteger(deviceId)
    ? deactivateBrowserPushDevice(deviceId).catch(() => undefined)
    : Promise.resolve();
  try {
    if ('serviceWorker' in navigator) {
      const registration = await navigator.serviceWorker.getRegistration('/');
      const subscription = await registration?.pushManager.getSubscription();
      if (subscription) await subscription.unsubscribe();
    }
  } catch { /* server revocation or provider expiry still removes delivery */ }
  try { window.localStorage.removeItem(storageKey); } catch { /* device id is only a recovery hint */ }
  await serverRevocation;
}
