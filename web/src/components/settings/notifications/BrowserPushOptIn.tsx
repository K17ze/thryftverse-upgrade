'use client';

import { useEffect, useState } from 'react';
import { useSession } from '@/lib/session/SessionProvider';
import { useToast } from '@/components/ui/Toast';
import { DATA_MODE } from '@/lib/api/client';
import * as notifications from '@/lib/api/services/notifications';

const STORAGE_PREFIX = 'webpush-device-id:v1:';

function decodeApplicationServerKey(value: string): Uint8Array {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - value.length % 4) % 4);
  const raw = window.atob(padded);
  return Uint8Array.from(raw, (character) => character.charCodeAt(0));
}

export function BrowserPushOptIn() {
  const { user, isGuest } = useSession();
  const { show } = useToast();
  const [supported, setSupported] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (DATA_MODE !== 'live' || isGuest || !user?.id) return;
    const supportedHere = typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
    setSupported(supportedHere);
    if (!supportedHere) return;
    let active = true;
    void (async () => {
      try {
        const config = await notifications.fetchBrowserPushConfig();
        if (active) setConfigured(config.configured);
        const registration = await navigator.serviceWorker.getRegistration('/');
        const subscription = await registration?.pushManager.getSubscription();
        if (active) setEnabled(Boolean(subscription));
      } catch {
        if (active) setConfigured(false);
      }
    })();
    return () => { active = false; };
  }, [user?.id, isGuest]);

  if (DATA_MODE !== 'live' || isGuest || !user?.id) return null;
  const key = `${STORAGE_PREFIX}${user.id}`;

  const toggle = async () => {
    if (busy || !supported) return;
    setBusy(true); setError(null);
    try {
      let permission: NotificationPermission | null = null;
      if (!enabled) {
        permission = Notification.permission;
        if (permission === 'default') permission = await Notification.requestPermission();
        if (permission !== 'granted') throw new Error(permission === 'denied' ? 'Notifications are blocked in browser settings.' : 'Notification permission was not granted.');
      }
      if (enabled) {
        const registration = await navigator.serviceWorker.getRegistration('/');
        const subscription = await registration?.pushManager.getSubscription();
        const storedId = window.localStorage.getItem(key);
        const device = subscription && !storedId ? await notifications.registerBrowserPushSubscription(subscription) : null;
        const deviceId = storedId ? Number(storedId) : device?.id;
        if (deviceId && Number.isInteger(deviceId)) await notifications.deactivateBrowserPushDevice(deviceId);
        else if (subscription) throw new Error('This browser subscription is not linked to a device record. Re-enable it to sync its state.');
        if (subscription) {
          const removed = await subscription.unsubscribe();
          if (!removed) throw new Error('The browser did not remove its push subscription.');
        }
        window.localStorage.removeItem(key);
        setEnabled(false);
        show('Browser push notifications disabled.', 'info');
        return;
      }
      const pushConfig = await notifications.fetchBrowserPushConfig();
      if (!pushConfig.configured || !pushConfig.publicKey) throw new Error('Browser push is not configured for this service.');
      const registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
      await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: decodeApplicationServerKey(pushConfig.publicKey) as BufferSource });
      const device = await notifications.registerBrowserPushSubscription(subscription);
      window.localStorage.setItem(key, String(device.id));
      setEnabled(true);
      show('Browser push is enabled for this account.', 'success');
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : 'Browser push could not be updated.';
      setError(message);
      show(message, 'error');
    } finally { setBusy(false); }
  };

  return <section className="mx-4 my-3 rounded-lg border border-border-subtle bg-surface p-4 sm:mx-5" aria-label="Browser push notifications">
    <h3 className="text-body font-semibold text-text-primary">This browser</h3>
    <p className="mt-1 text-caption text-text-secondary">{!supported ? 'This browser does not support background notifications.' : configured === false ? 'Background notifications are not configured for this service.' : enabled ? 'This browser is registered to receive account notifications.' : 'Choose whether this browser may receive notifications while Thryftverse is closed.'}</p>
    {supported && (enabled || configured !== false) ? <button type="button" className="pressable mt-3 inline-flex min-h-11 items-center rounded-md border border-border px-4 text-caption font-semibold text-text-primary disabled:opacity-60" disabled={busy || (!enabled && configured === null)} onClick={() => void toggle()}>{busy ? 'Updating…' : enabled ? 'Disable browser push' : 'Enable browser push'}</button> : null}
    {error ? <p className="mt-2 text-caption text-danger-text" role="alert">{error}</p> : null}
  </section>;
}
