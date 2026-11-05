/* Thryftverse browser push worker. Payload text is already privacy-filtered
 * by the server's notification preference projection. */
self.addEventListener('push', (event) => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; } catch { payload = {}; }
  const title = typeof payload.title === 'string' ? payload.title : 'Thryftverse';
  const options = {
    body: typeof payload.body === 'string' ? payload.body : 'You have a new notification.',
    tag: typeof payload.tag === 'string' ? payload.tag : undefined,
    data: { url: payload.url, eventId: payload.eventId },
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const fallback = new URL('/notifications', self.location.origin);
  let target = fallback;
  try {
    const requested = new URL(event.notification.data?.url || '/notifications', self.location.origin);
    if (requested.origin === self.location.origin) target = requested;
  } catch { /* keep same-origin notifications fallback */ }
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of windows) {
      if (new URL(client.url).origin !== self.location.origin) continue;
      await client.navigate(target.href);
      return client.focus();
    }
    return self.clients.openWindow(target.href);
  })());
});
