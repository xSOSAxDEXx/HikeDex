/* HikeDex service worker — keeps the app and recently viewed map tiles available offline.
   When you change app files, bump VERSION so phones pick up the new copy. */
const VERSION = 'v27';
const SHELL_CACHE = `shell-${VERSION}`;
const LIB_CACHE = 'libs-v1';
const TILE_CACHE = 'tiles-v1';
const MAX_TILES = 5000; // roughly 100–150 MB worst case

const SHELL = [
  './', './index.html', './styles.css', './app.js', './db.js', './stats.js', './recorder.js', './waypoints.js', './history.js', './fit.js', './gpx.js', './backup.js', './native.js', './offline.js', './legend.js', './weather.js', './trails.js', './peaks.js', './goals.js', './icons.js', './logo-badge.svg', './home.js', './nav.js', './group.js', './live.js', './chat.js', './share.js', './safety.js', './config.js',
  './manifest.webmanifest',
  './icon-192.png', './icon-512.png', './apple-touch-icon.png'
];
const LIBS = [
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css',
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js',
  'https://unpkg.com/@supabase/supabase-js@2/dist/umd/supabase.js'
];
const TILE_HOSTS = ['tile.opentopomap.org', 'tile.openstreetmap.org', 'basemap.nationalmap.gov'];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const shell = await caches.open(SHELL_CACHE);
    // cache: 'reload' skips the browser's own short-term cache, so a new version never saves stale files
    await shell.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })));
    const libs = await caches.open(LIB_CACHE);
    await Promise.all(LIBS.map((u) => libs.add(new Request(u, { mode: 'cors' })).catch(() => {})));
    self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keep = [SHELL_CACHE, LIB_CACHE, TILE_CACHE];
    // Never delete downloaded offline map areas ("offline-…" caches)
    for (const key of await caches.keys()) if (!keep.includes(key) && !key.startsWith('offline-')) await caches.delete(key);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  if (TILE_HOSTS.some((h) => url.hostname.endsWith(h))) {
    event.respondWith(tileCacheFirst(req));
  } else if (url.hostname === 'unpkg.com') {
    event.respondWith(cacheFirst(req, LIB_CACHE));
  } else if (url.origin === self.location.origin) {
    event.respondWith(networkFirst(req));
  }
});

// Map tiles: use a saved copy if we have one (recently viewed, or a downloaded offline area),
// otherwise download it and keep it in the recently-viewed cache.
async function tileCacheFirst(req) {
  const hit = await caches.match(req.url, { ignoreVary: true });   // looks in every cache, including offline areas
  if (hit) return hit;
  const cache = await caches.open(TILE_CACHE);
  try {
    let res;
    try {
      res = await fetch(new Request(req.url, { mode: 'cors', credentials: 'omit' }));  // savable copy
    } catch {
      res = await fetch(req);                                                            // server without CORS: show it, don't save it
    }
    if (res.ok) { cache.put(req.url, res.clone()).then(() => trimTiles(cache)); }
    return res;
  } catch {
    return new Response('', { status: 504, statusText: 'Offline – tile not saved' });
  }
}

let trimming = false;
async function trimTiles(cache) {
  if (trimming || Math.random() > 0.05) return; // check occasionally, not on every tile
  trimming = true;
  try {
    const keys = await cache.keys();
    const extra = keys.length - MAX_TILES;
    for (let i = 0; i < extra; i++) await cache.delete(keys[i]); // oldest first
  } finally { trimming = false; }
}

async function cacheFirst(req, name) {
  const cache = await caches.open(name);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) cache.put(req, res.clone());
  return res;
}

// App files: with signal, load the latest version (giving up after 3 s on a weak connection);
// with no signal, use the saved copy. Updates show up on the first reopen.
async function networkFirst(req) {
  const cache = await caches.open(SHELL_CACHE);
  try {
    const res = await Promise.race([
      fetch(req, { cache: 'no-cache' }),          // ask GitHub whether the file changed
      new Promise((_, reject) => setTimeout(() => reject(new Error('slow')), 3000))
    ]);
    if (res.ok) { cache.put(req, res.clone()); return res; }
    throw new Error('HTTP ' + res.status);
  } catch {
    return (await cache.match(req, { ignoreSearch: true })) || (await cache.match('./index.html')) ||
      new Response('Offline', { status: 503 });
  }
}

// (older strategy, kept for reference)
async function staleWhileRevalidate(req) {
  const cache = await caches.open(SHELL_CACHE);
  const hit = await cache.match(req, { ignoreSearch: true });
  const network = fetch(req).then((res) => {
    if (res.ok) cache.put(req, res.clone());
    return res;
  }).catch(() => null);
  return hit || (await network) || (await cache.match('./index.html')) || new Response('Offline', { status: 503 });
}
