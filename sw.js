// =============================================================================
// sw.js — the "service worker"
// =============================================================================
// A service worker is a small script the browser runs in the background, separate
// from the page. Ours does one job: keep a copy of the app's files on the phone
// so the tracker still opens when you have no signal (e.g. in a garage gym).
//
// STRATEGY: "network first, cache as backup". Every request tries the internet
// first, so you always get the newest version after an update. Only if that
// fails (offline) do we serve the saved copy.
//
// UPDATING NOTE: if you change files and a phone seems stuck on an old version,
// change the CACHE name below (e.g. 'wt-v3'). The old cache is then deleted.
// =============================================================================

// Name of our cache (the browser's storage box for saved copies of the files).
const CACHE = 'wt-v2';

// Files saved up-front at install time so the app can open offline straight away.
// If you add a new file the app needs (another .js, an image), list it here.
const ASSETS = ['./', 'index.html', 'styles.css', 'program.js', 'app.js', 'manifest.webmanifest',
  'icon.svg', 'icon-180.png', 'icon-192.png', 'icon-512.png'];

// INSTALL: runs once when a new version of this file is first seen.
// Download and store all ASSETS, then `skipWaiting()` so this version takes over
// immediately instead of waiting for every tab to close.
// (`e.waitUntil` tells the browser "don't finish installing until this is done".)
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

// ACTIVATE: runs when this version takes over. Clean up: delete any caches
// whose name isn't the current CACHE (left behind by older versions), then
// `clients.claim()` to start controlling already-open pages right away.
self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// FETCH: runs for every file request the page makes. This is where "network
// first" happens.
self.addEventListener('fetch', e => {
  const req = e.request;
  // Only handle plain GET requests for OUR OWN site's files. Ignore everything
  // else (other websites, uploads) and let the browser deal with it normally.
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(
    // 1. Try the network.
    fetch(req)
      .then(res => {
        // 2. Success: quietly save a copy for next time (a response can only be
        //    read once, so we store a `clone()`), then return the fresh one.
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
        return res;
      })
      // 3. Network failed (offline): use the saved copy; if there isn't one,
      //    fall back to the main page so the app still opens.
      .catch(() => caches.match(req).then(hit => hit || caches.match('index.html')))
  );
});
