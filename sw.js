/* TCC Plotter service worker: makes the app installable and usable offline.
 *
 * - On install, every file the app needs is downloaded into a cache named after
 *   APP_VERSION. On activate, caches from older versions are deleted.
 * - The app page itself (index.html, manifest, icons) is fetched network-first,
 *   so an online user always gets the latest page; offline, the cached copy is used.
 * - Libraries under vendor/ live in version-named folders and never change, so they
 *   are served cache-first.
 * Bump APP_VERSION on every release (it must match APP_VERSION in index.html).
 */
const APP_VERSION = '1.12';
const CACHE = `tcc-plotter-${APP_VERSION}`;

const APP_SHELL = [
    './',
    './index.html',
    './sld.js',
    './sld.css',
    './manifest.webmanifest',
    './icons/icon.svg',
    './icons/icon-192.png',
    './icons/icon-512.png',
    './icons/icon-maskable-512.png',
    './icons/apple-touch-icon.png'
];
const VENDOR = [
    './vendor/plotly-2.27.0/plotly.min.js',
    './vendor/jspdf-2.5.1/jspdf.umd.min.js',
    './vendor/jspdf-autotable-3.5.31/jspdf.plugin.autotable.min.js',
    './vendor/fontawesome-free-6.4.0/css/fontawesome.min.css',
    './vendor/fontawesome-free-6.4.0/css/solid.min.css',
    './vendor/fontawesome-free-6.4.0/css/regular.min.css',
    './vendor/fontawesome-free-6.4.0/webfonts/fa-solid-900.woff2',
    './vendor/fontawesome-free-6.4.0/webfonts/fa-regular-400.woff2'
];
const NETWORK_TIMEOUT_MS = 4000;

self.addEventListener('install', event => {
    // 'reload' skips the HTTP cache so a new version never caches a stale file
    event.waitUntil(caches.open(CACHE).then(cache =>
        cache.addAll([...APP_SHELL, ...VENDOR].map(url => new Request(url, { cache: 'reload' })))
    ));
});

self.addEventListener('activate', event => {
    event.waitUntil((async () => {
        const keys = await caches.keys();
        await Promise.all(keys.filter(k => k.startsWith('tcc-plotter-') && k !== CACHE).map(k => caches.delete(k)));
        await self.clients.claim();
    })());
});

// The page asks a waiting worker to take over when the user accepts an update
self.addEventListener('message', event => {
    if (event.data === 'skipWaiting') self.skipWaiting();
    else if (event.data === 'getVersion' && event.ports[0]) event.ports[0].postMessage(APP_VERSION);
});

async function networkFirst(request) {
    const cache = await caches.open(CACHE);
    try {
        const response = await Promise.race([
            fetch(request),
            new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), NETWORK_TIMEOUT_MS))
        ]);
        if (response && response.ok && response.type === 'basic') cache.put(request, response.clone());
        return response;
    } catch (err) {
        const cached = await cache.match(request, { ignoreSearch: true })
            || (request.mode === 'navigate' ? await cache.match('./index.html') : undefined);
        if (cached) return cached;
        throw err;
    }
}

async function cacheFirst(request) {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(request, { ignoreSearch: true });
    if (cached) return cached;
    const response = await fetch(request);
    if (response && response.ok && response.type === 'basic') cache.put(request, response.clone());
    return response;
}

self.addEventListener('fetch', event => {
    const { request } = event;
    if (request.method !== 'GET') return;
    const url = new URL(request.url);
    if (url.origin !== self.location.origin) return;          // the app makes no cross-origin requests
    const scope = new URL(self.registration.scope);
    if (!url.pathname.startsWith(scope.pathname)) return;
    const path = url.pathname.slice(scope.pathname.length);
    event.respondWith(path.startsWith('vendor/') ? cacheFirst(request) : networkFirst(request));
});
