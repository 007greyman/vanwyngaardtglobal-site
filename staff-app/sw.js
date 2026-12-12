/* Copyright (c) 2026 Jack van Wyngaardt. All rights reserved.
 * Proprietary and confidential. Licensed to Van Wyngaardt Global Ltd. See LICENSE.txt. */
// Offline cache for the app shell. Only the app's own files and the Supabase
// library are cached; database requests always go to the network.
const CACHE = 'vwg-staff-v33';
const ASSETS = ['./', './index.html', './hq.html', './styles.css', './config.js', './app.js', './logo.png', './icon-192.png', './apple-touch-icon.png', './favicon.png', './manifest.webmanifest', './hq.webmanifest', './forms/VWG-CON-02-Contractor-NDA.pdf', './vendor/leaflet/leaflet.js', './vendor/leaflet/leaflet.css', './uk-services.json'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)));
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
  );
  self.clients.claim();
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  const cacheable = url.origin === self.location.origin || url.hostname === 'cdn.jsdelivr.net';
  if (!cacheable) return;
  // Always check the server for the app's own files (a cheap "not modified" when nothing changed),
  // so a phone never keeps an old copy of the app; the offline cache is only the fallback.
  const sameOrigin = url.origin === self.location.origin;
  e.respondWith(
    fetch(e.request, sameOrigin ? { cache: 'no-cache' } : undefined)
      .then((res) => {
        // Only full responses: videos stream as partial (206) responses, which can't be cached.
        if (res.status === 200) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true }))
  );
});

// Phone alerts (Web Push). The browser decrypts the payload, which the vwg-push Supabase
// function encrypted for this device only.
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (err) { d = { body: e.data && e.data.text() }; }
  // SOS (build 32): stays on screen until tapped, long vibration, re-alerts each time (renotify).
  const sos = d.kind === 'sos';
  const important = sos || /intel|onboarding/i.test(d.title || '') || d.tag === 'brief';
  e.waitUntil(Promise.all([
    self.registration.showNotification(d.title || 'VWG', {
      body: d.body || '', tag: d.tag || undefined, renotify: !!d.tag, silent: false,
      requireInteraction: important, vibrate: sos ? [800, 200, 800, 200, 800, 200, 800] : [250, 120, 250, 120, 400],
      icon: './icon-192.png', badge: './icon-192.png', data: { url: d.url || './index.html' },
    }),
    // home-screen icon badge (iOS 16.4+ web apps, Android Chrome)
    self.navigator && self.navigator.setAppBadge ? self.navigator.setAppBadge().catch(() => {}) : Promise.resolve(),
    // if the app is open, it plays its alert tone (not for a message in the conversation already on screen)
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) =>
      list.forEach((c) => c.postMessage({ type: 'push', title: d.title, tag: d.tag, kind: d.kind, thread: d.thread }))),
  ]));
});

// Tapping an alert opens the app on the right page (a message alert: that conversation). An open
// app is told where to go (no reload); otherwise the app is opened at that address.
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || './index.html', self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    const ours = list.filter((c) => c.url.startsWith(self.registration.scope) && 'focus' in c);
    const c = ours.find((x) => !/hq\.html/.test(x.url)) || ours[0];
    if (c) { c.postMessage({ type: 'open', url }); return c.focus(); }
    return self.clients.openWindow(url);
  }));
});
