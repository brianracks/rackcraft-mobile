// Offline cache for RackCraft Mobile.
// Bump CACHE_VERSION when index.html, rackcraft.css, analytics.js, or vendor/three.r128.min.js changes,
// and use the same number in those files' ?v= query (see index.html).
// Activating a new version deletes older caches. While a version is current, HTML is
// network-first (so an open connection gets the new page) and other GETs are
// stale-while-revalidate (fast repeat loads, refresh in the background).
const CACHE_VERSION = 'rackcraft-18';

const PRECACHE_URLS = [
    './index.html',
    './rackcraft.css?v=18',
    './analytics.js?v=18',
    './manifest.webmanifest',
    './icon.svg',
    './icon-maskable.svg',
    './vendor/three.r128.min.js?v=18'
];

self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(CACHE_VERSION)
            .then((cache) => cache.addAll(PRECACHE_URLS))
            .then(() => self.skipWaiting())
    );
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys()
            .then((keys) => Promise.all(
                keys.filter((key) => key !== CACHE_VERSION).map((key) => caches.delete(key))
            ))
            .then(() => self.clients.claim())
    );
});

function isCachedRequest(url) {
    return url.origin === self.location.origin
        || url.hostname === 'fonts.googleapis.com'
        || url.hostname === 'fonts.gstatic.com';
}

function isNavigation(request, url) {
    return request.mode === 'navigate'
        || url.pathname.endsWith('/index.html')
        || url.pathname.endsWith('/');
}

async function networkFirst(request) {
    const cache = await caches.open(CACHE_VERSION);
    try {
        const fresh = await fetch(request);
        if (fresh && fresh.ok) cache.put(request, fresh.clone());
        return fresh;
    } catch (err) {
        const cached = await cache.match(request) || await cache.match('./index.html');
        if (cached) return cached;
        throw err;
    }
}

function cacheFreshResponse(cache, request) {
    return fetch(request).then((response) => {
        if (response && (response.ok || response.type === 'opaque')) {
            cache.put(request, response.clone());
        }
        return response;
    }).catch(() => null);
}

async function staleWhileRevalidate(event) {
    const cache = await caches.open(CACHE_VERSION);
    const cached = await cache.match(event.request);
    const refresh = cacheFreshResponse(cache, event.request);
    // Keep the worker alive so the background refresh is stored.
    event.waitUntil(refresh.then(() => undefined));
    if (cached) return cached;
    const fresh = await refresh;
    if (fresh) return fresh;
    return new Response('Offline', { status: 503, headers: { 'Content-Type': 'text/plain' } });
}

self.addEventListener('fetch', (event) => {
    const request = event.request;
    if (request.method !== 'GET') return;
    const url = new URL(request.url);
    if (!isCachedRequest(url)) return;

    if (isNavigation(request, url)) {
        event.respondWith(networkFirst(request));
        return;
    }
    event.respondWith(staleWhileRevalidate(event));
});
