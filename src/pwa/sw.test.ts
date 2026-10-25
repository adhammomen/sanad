/**
 * Behavioural tests for the shipped service worker.
 *
 * `src/pwa/sw.js` is loaded as source, has its build placeholders filled in
 * the way `plugins/pwa.ts` fills them, and is then executed against a fake
 * `ServiceWorkerGlobalScope`. So these tests exercise the exact bytes that
 * ship — not a re-implementation of them.
 *
 * The fake Cache deliberately reproduces `Vary` semantics, because that is
 * what broke: the preview server answers `Vary: Origin`, the precache fetch
 * and the browser's later asset fetch disagree on that header, and every
 * `cache.match` missed. The shell still rendered, so the app looked like it
 * worked offline while serving a blank page. Driving it in Chromium is what
 * caught it; this is the cheap regression net underneath that.
 */

import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const HERE = dirname(fileURLToPath(import.meta.url));
const SW_SOURCE = readFileSync(resolve(HERE, 'sw.js'), 'utf8');

const ORIGIN = 'https://example.test/app/';
const PRECACHE = ['./index.html', './assets/app.js', './manifest.webmanifest'];

interface CacheOptions {
  ignoreVary?: boolean;
}

/**
 * Enough of the Cache API to be wrong in the same way the real one was.
 * `Vary` is honoured unless `ignoreVary` is passed, which is the whole point.
 */
class FakeCache {
  readonly entries = new Map<string, { response: Response; vary: string | null }>();

  async addAll(requests: Request[]): Promise<void> {
    for (const request of requests) {
      const response = await fakeFetch(request);
      if (!response.ok) throw new Error(`addAll failed for ${request.url}`);
      await this.put(request, response);
    }
  }

  async put(request: Request | string, response: Response): Promise<void> {
    const url = typeof request === 'string' ? request : request.url;
    this.entries.set(url, { response, vary: response.headers.get('vary') });
  }

  async match(
    request: Request | string,
    options: CacheOptions = {},
  ): Promise<Response | undefined> {
    const url = typeof request === 'string' ? request : request.url;
    const hit = this.entries.get(url);
    if (hit === undefined) return undefined;
    // A stored `Vary` blocks the match unless the caller opts out — the
    // real Cache API compares the varied header values, and a worker-issued
    // precache request never carries the same ones as a parser-issued one.
    if (hit.vary !== null && options.ignoreVary !== true) return undefined;
    return hit.response;
  }

  async keys(): Promise<Request[]> {
    return [...this.entries.keys()].map((url) => new Request(url));
  }
}

const caches = {
  store: new Map<string, FakeCache>(),
  async open(name: string): Promise<FakeCache> {
    let cache = this.store.get(name);
    if (cache === undefined) {
      cache = new FakeCache();
      this.store.set(name, cache);
    }
    return cache;
  },
  async keys(): Promise<string[]> {
    return [...this.store.keys()];
  },
  async delete(name: string): Promise<boolean> {
    return this.store.delete(name);
  },
};

/** The network. Every static response carries `Vary: Origin`, as vite's does. */
let online = true;
const SERVED: Record<string, string> = {
  [`${ORIGIN}index.html`]: '<!doctype html><title>سند</title>',
  [`${ORIGIN}assets/app.js`]: 'console.log("app")',
  [`${ORIGIN}manifest.webmanifest`]: '{"name":"سند"}',
};

async function fakeFetch(input: Request | string): Promise<Response> {
  if (!online) throw new TypeError('Failed to fetch');
  const url = typeof input === 'string' ? new URL(input, ORIGIN).href : input.url;
  const body = SERVED[url];
  if (body === undefined) return new Response('', { status: 404 });
  return new Response(body, { status: 200, headers: { Vary: 'Origin' } });
}

interface FetchEvent {
  request: Request;
  respondWith(response: Promise<Response>): void;
}

/**
 * Inside a real worker, `new Request('./index.html')` resolves against the
 * worker's own URL — which is exactly how the precache list stays portable
 * to a subpath deployment. Node's `Request` has no base and throws, so the
 * worker is handed this instead.
 */
class ScopedRequest extends Request {
  constructor(input: Request | string, init?: RequestInit) {
    super(
      typeof input === 'string' ? new URL(input, `${ORIGIN}sw.js`).href : input,
      init,
    );
  }
}

/** Runs sw.js and hands back its registered listeners. */
function loadWorker(): {
  install(): Promise<void>;
  activate(): Promise<void>;
  fetch(request: Request): Promise<Response | undefined>;
  skipWaiting: ReturnType<typeof vi.fn>;
  claim: ReturnType<typeof vi.fn>;
} {
  const source = SW_SOURCE.replace('__SANAD_SW_VERSION__', 'testversion').replace(
    '__SANAD_PRECACHE__',
    JSON.stringify(PRECACHE),
  );

  const listeners = new Map<string, (event: unknown) => void>();
  const skipWaiting = vi.fn(async () => {});
  const claim = vi.fn(async () => {});

  const self = {
    location: new URL(`${ORIGIN}sw.js`),
    clients: { claim },
    skipWaiting,
    addEventListener(type: string, handler: (event: unknown) => void) {
      listeners.set(type, handler);
    },
  };

  // eslint-disable-next-line @typescript-eslint/no-implied-eval
  new Function('self', 'caches', 'fetch', 'Request', 'Response', 'URL', source)(
    self,
    caches,
    fakeFetch,
    ScopedRequest,
    Response,
    URL,
  );

  const lifecycle = (type: string) => async () => {
    let waited: Promise<unknown> = Promise.resolve();
    listeners.get(type)?.({ waitUntil: (promise: Promise<unknown>) => (waited = promise) });
    await waited;
  };

  return {
    install: lifecycle('install'),
    activate: lifecycle('activate'),
    async fetch(request: Request) {
      let responded: Promise<Response> | undefined;
      const event: FetchEvent = {
        request,
        respondWith: (promise) => (responded = promise),
      };
      listeners.get('fetch')?.(event);
      return responded === undefined ? undefined : await responded;
    },
    skipWaiting,
    claim,
  };
}

/**
 * `mode: 'navigate'` cannot be constructed from script — only the browser
 * makes navigation requests — so this is the shape the worker reads, not a
 * real Request.
 */
function navigation(url: string): Request {
  return { method: 'GET', url, mode: 'navigate' } as Request;
}

describe('service worker', () => {
  beforeEach(() => {
    caches.store.clear();
    online = true;
  });

  it('precaches every listed file on install', async () => {
    const worker = loadWorker();
    await worker.install();

    const cache = await caches.open('sanad-testversion');
    expect([...cache.entries.keys()].sort()).toEqual([
      `${ORIGIN}assets/app.js`,
      `${ORIGIN}index.html`,
      `${ORIGIN}manifest.webmanifest`,
    ]);
    expect(worker.skipWaiting).toHaveBeenCalledOnce();
  });

  it('drops caches from older versions on activate', async () => {
    (await caches.open('sanad-oldversion')).put(`${ORIGIN}stale.js`, new Response('old'));
    await caches.open('someone-elses-cache');

    const worker = loadWorker();
    await worker.install();
    await worker.activate();

    expect(await caches.keys()).toEqual(['someone-elses-cache', 'sanad-testversion']);
    expect(worker.claim).toHaveBeenCalledOnce();
  });

  describe('with the network off', () => {
    it('serves the shell for a navigation to the app root', async () => {
      const worker = loadWorker();
      await worker.install();
      online = false;

      const response = await worker.fetch(navigation(ORIGIN));

      expect(response?.status).toBe(200);
      await expect(response?.text()).resolves.toContain('سند');
    });

    it('serves the shell for a deep link, not a 404', async () => {
      const worker = loadWorker();
      await worker.install();
      online = false;

      const response = await worker.fetch(navigation(`${ORIGIN}anything`));

      await expect(response?.text()).resolves.toContain('سند');
    });

    it('serves precached assets despite a Vary header on the response', async () => {
      // The regression: without `ignoreVary` this returned 504 and the shell
      // rendered an empty page with no script and no stylesheet.
      const worker = loadWorker();
      await worker.install();
      online = false;

      const response = await worker.fetch(new Request(`${ORIGIN}assets/app.js`));

      expect(response?.status).toBe(200);
      await expect(response?.text()).resolves.toContain('app');
    });

    it('falls back to a bilingual offline page if nothing was ever cached', async () => {
      const worker = loadWorker();
      online = false; // never installed while online

      const response = await worker.fetch(navigation(ORIGIN));
      const body = await response?.text();

      expect(response?.status).toBe(200);
      // The one instruction that has to survive a broken app.
      expect(body).toContain('123');
      expect(body).toContain('NOT MEDICAL ADVICE');
    });

    it('answers an uncached asset with a 504 rather than hanging', async () => {
      const worker = loadWorker();
      await worker.install();
      online = false;

      const response = await worker.fetch(new Request(`${ORIGIN}assets/never-seen.js`));

      expect(response?.status).toBe(504);
    });
  });

  describe('request filtering', () => {
    it('ignores non-GET requests entirely', async () => {
      const worker = loadWorker();
      await worker.install();

      const response = await worker.fetch(
        new Request(`${ORIGIN}assets/app.js`, { method: 'POST' }),
      );

      expect(response).toBeUndefined();
    });

    it('ignores cross-origin requests rather than caching them', async () => {
      const worker = loadWorker();
      await worker.install();

      const response = await worker.fetch(new Request('https://elsewhere.test/tracker.js'));

      expect(response).toBeUndefined();
    });
  });

  it('serves the cached shell first and revalidates behind it', async () => {
    const worker = loadWorker();
    await worker.install();

    SERVED[`${ORIGIN}index.html`] = '<!doctype html><title>سند v2</title>';
    const first = await worker.fetch(navigation(ORIGIN));
    await expect(first?.text()).resolves.toContain('<title>سند</title>');

    // The background fetch updates the cache for the *next* launch.
    await vi.waitFor(async () => {
      const cache = await caches.open('sanad-testversion');
      const stored = await cache.match(`${ORIGIN}index.html`, { ignoreVary: true });
      await expect(stored?.text()).resolves.toContain('v2');
    });

    SERVED[`${ORIGIN}index.html`] = '<!doctype html><title>سند</title>';
  });
});
