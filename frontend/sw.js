/**
 * Service Worker for Simple Chat PWA (FR-28, FR-29)
 * Supports offline asset caching, network-first live updates, and push notifications.
 */

const CACHE_NAME = 'simple-chat-v6';
const STATIC_ASSETS = [
    './',
    './index.html',
    './css/style.css',
    './js/app.js',
    './js/api.js',
    './js/auth.js',
    './js/contacts.js',
    './js/chat.js',
    './js/lazy.js',
    './js/fcm.js',
    './manifest.json',
    './icons/icon-192.png',
    './icons/icon-512.png',
];

// Install Event: Cache and activate immediately
self.addEventListener('install', (event) => {
    self.skipWaiting();
    event.waitUntil(
        caches.open(CACHE_NAME).then((cache) => {
            return cache.addAll(STATIC_ASSETS).catch((err) => {
                console.warn('Pre-cache partial fail (acceptable in dev):', err);
            });
        })
    );
});

// Activate Event: Delete old caches completely
self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys().then((keys) => {
            return Promise.all(
                keys.map((key) => {
                    if (key !== CACHE_NAME) {
                        console.log('Removing old cache:', key);
                        return caches.delete(key);
                    }
                })
            );
        }).then(() => self.clients.claim())
    );
});

// Fetch Event: Network-First for HTML/JS/CSS to prevent stale code issues during dev/testing
self.addEventListener('fetch', (event) => {
    const url = new URL(event.request.url);

    // Bypass cross-origin, API, and uploaded media requests to always go straight to network
    if (
        url.origin !== self.location.origin ||
        url.pathname.startsWith('/api/') ||
        url.pathname.startsWith('/uploads/')
    ) {
        return;
    }

    // Network-First for HTML, JS, CSS, manifest
    if (
        event.request.mode === 'navigate' ||
        url.pathname.endsWith('.html') ||
        url.pathname.endsWith('.js') ||
        url.pathname.endsWith('.css') ||
        url.pathname.endsWith('.json')
    ) {
        event.respondWith(
            fetch(event.request)
                .then((networkResponse) => {
                    if (networkResponse && networkResponse.status === 200) {
                        const responseClone = networkResponse.clone();
                        caches.open(CACHE_NAME).then((cache) => {
                            cache.put(event.request, responseClone);
                        });
                    }
                    return networkResponse;
                })
                .catch(() => caches.match(event.request))
        );
        return;
    }

    // Cache-first for images and static media
    event.respondWith(
        caches.match(event.request).then((cachedResponse) => {
            if (cachedResponse) {
                return cachedResponse;
            }
            return fetch(event.request).then((networkResponse) => {
                if (networkResponse && networkResponse.status === 200 && networkResponse.type === 'basic') {
                    const responseToCache = networkResponse.clone();
                    caches.open(CACHE_NAME).then((cache) => {
                        cache.put(event.request, responseToCache);
                    });
                }
                return networkResponse;
            });
        })
    );
});

// Remote Push Notification Event (FR-29)
self.addEventListener('push', (event) => {
    let payload = { title: 'Pesan Baru', body: 'Anda menerima pesan baru di Simple Chat.' };

    if (event.data) {
        try {
            payload = event.data.json();
        } catch {
            payload.body = event.data.text();
        }
    }

    const options = {
        body: payload.body || payload.notification?.body,
        icon: '/icons/icon-192.png',
        badge: '/icons/icon-192.png',
        data: payload.data || {},
        vibrate: [100, 50, 100],
    };

    event.waitUntil(
        self.registration.showNotification(payload.title || payload.notification?.title || 'Pesan Baru', options)
    );
});

// Notification Click Event: focus existing window and jump directly to sender's chat
self.addEventListener('notificationclick', (event) => {
    event.notification.close();
    const data = event.notification.data || {};
    const partnerId = data.sender_id || data.partnerId || data.partner_id || '';

    event.waitUntil(
        self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (clientList) => {
            for (const client of clientList) {
                if (client.url && 'focus' in client) {
                    await client.focus();
                    if (partnerId && 'postMessage' in client) {
                        client.postMessage({
                            type: 'OPEN_CHAT',
                            payload: { ...data, partnerId },
                        });
                    }
                    return client;
                }
            }
            if (self.clients.openWindow) {
                const targetUrl = partnerId
                    ? `./index.html?chat=${encodeURIComponent(partnerId)}`
                    : './';
                return self.clients.openWindow(targetUrl);
            }
        })
    );
});
