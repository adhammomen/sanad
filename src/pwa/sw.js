/*
 * Sanad service worker — the thing that makes the installed app work with
 * the network off.
 *
 * This file ships almost verbatim: the build (see `plugins/pwa.ts`) replaces
 * only the two placeholders below, then emits it at the deploy root so its
 * scope covers the whole app. It is deliberately hand-written and short —
 * the repo's argument is that the safety-critical parts are inspectable, and
 * a generated 4,000-line Workbox bundle sitting between the patient and the
 * app would undercut that.
 *
 * Caching strategy, and why:
 *
 *   navigations  → cache-first on the app shell, revalidated in the
 *                  background. The shell must render with no network at all,
 *                  and it is the one file whose name is not content-hashed,
 *                  so the background fetch is what eventually picks up a new
 *                  deploy.
 *   same-origin  → cache-first. Vite content-hashes every asset it emits, so
 *   GET assets     a cached hit can never be stale: a changed file is a
 *                  different URL, and the new URL arrives via a new shell.
 *   everything   → untouched. No POSTs happen (there is no server), and
 *   else           cross-origin requests are passed straight to the network
 *                  rather than silently cached.
 *
 * There is no runtime cache growth: anything fetched that was not precached
 * is stored, but the whole cache is dropped wholesale when VERSION changes.
 *
 * Every lookup passes `ignoreVary`. This is not a micro-optimisation — it is
 * load-bearing. Static hosts routinely answer with `Vary: Origin` or
 * `Vary: Accept-Encoding` (vite's own preview server sends the former), and
 * the Cache API then refuses to match a stored response unless the replaying
 * request carries byte-identical values for those headers — which a
 * precache fetch issued by the worker and a later `<script type="module">`
 * fetch issued by the parser do not. Without it the shell came back offline
 * but every asset 504'd: a blank page that had "worked". Nothing this app
 * serves actually varies by request header; it is a folder of static files.
 */

const VERSION = '__SANAD_SW_VERSION__';
const PRECACHE = __SANAD_PRECACHE__;

const CACHE_NAME = `sanad-${VERSION}`;
const CACHE_PREFIX = 'sanad-';
const SHELL_URL = new URL('./index.html', self.location).href;

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      // `reload` bypasses the HTTP cache so an install never precaches a
      // stale copy of a file the browser happens to be holding.
      await cache.addAll(PRECACHE.map((path) => new Request(path, { cache: 'reload' })));
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
          .map((key) => caches.delete(key)),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith(serveShell());
    return;
  }

  event.respondWith(cacheFirst(request));
});

/**
 * Every navigation inside the scope resolves to the same single-page shell,
 * so a home-screen launch, a reload and a deep link all boot offline.
 */
async function serveShell() {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(SHELL_URL, { ignoreVary: true });

  if (cached !== undefined) {
    // Fire-and-forget: a failure here is the normal offline case.
    revalidate(cache, SHELL_URL);
    return cached;
  }

  try {
    const response = await fetch(SHELL_URL, { cache: 'reload' });
    if (response.ok) await cache.put(SHELL_URL, response.clone());
    return response;
  } catch {
    return offlineFallback();
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request, { ignoreVary: true });
  if (cached !== undefined) return cached;

  try {
    const response = await fetch(request);
    // Opaque/error responses are passed through but never stored.
    if (response.ok && response.type === 'basic') {
      await cache.put(request, response.clone());
    }
    return response;
  } catch {
    return new Response('', { status: 504, statusText: 'Offline' });
  }
}

async function revalidate(cache, url) {
  try {
    const fresh = await fetch(url, { cache: 'reload' });
    if (fresh.ok) await cache.put(url, fresh);
  } catch {
    /* offline — the cached shell is the correct answer */
  }
}

/**
 * Only reachable if the very first visit was itself offline, in which case
 * nothing was ever precached. Bilingual and framed like the rest of the app;
 * it deliberately repeats the emergency instruction, because that is the one
 * message that must survive a broken app.
 */
function offlineFallback() {
  return new Response(
    `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">` +
      `<meta name="viewport" content="width=device-width, initial-scale=1">` +
      `<title>سند — من غير اتصال</title></head><body style="font-family:sans-serif;` +
      `max-width:32rem;margin:2rem auto;padding:1rem;line-height:1.7">` +
      `<h1>سند</h1><p>مش قادر يفتح ومفيش اتصال بالإنترنت. افتح الصفحة مرة وانت متصل، ` +
      `وبعدها هتشتغل من غير نت.</p><p><strong>لو في أعراض خطيرة أو مقلقة، روح الطوارئ ` +
      `فورًا أو اتصل بالإسعاف (123 في مصر).</strong></p>` +
      `<p lang="en" dir="ltr">Sanad could not load and there is no network. Open it once ` +
      `online and it will work offline afterwards. NOT MEDICAL ADVICE — in an emergency go ` +
      `to the nearest emergency department.</p></body></html>`,
    { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } },
  );
}
