/**
 * Service-worker registration.
 *
 * Kept out of the app module on purpose: caching is not allowed to be on the
 * critical path. Every failure mode here — no `serviceWorker` in the
 * navigator (old browser), an insecure context (plain http on a LAN IP), a
 * rejected registration, a 404 on the worker itself — resolves to `null` and
 * the app runs exactly as it did before, online. An intake conversation that
 * refuses to start because a cache could not be primed would be a strictly
 * worse app than the one that has no cache at all.
 */

/** The slice of `navigator.serviceWorker` this module actually uses. */
export interface ServiceWorkerHost {
  register(url: string, options?: { scope?: string }): Promise<ServiceWorkerRegistration>;
}

export interface RegisterOptions {
  /** Injected so the failure paths can be tested without a browser. */
  container?: ServiceWorkerHost | null | undefined;
  /** Resolved against the document, so a subpath deployment still works. */
  url?: string;
  onError?(error: unknown): void;
}

export const SERVICE_WORKER_URL = './sw.js';

export async function registerServiceWorker(
  options: RegisterOptions = {},
): Promise<ServiceWorkerRegistration | null> {
  const {
    container = typeof navigator === 'undefined' ? null : navigator.serviceWorker,
    url = SERVICE_WORKER_URL,
    onError = (error: unknown) => {
      console.warn('sanad: offline support unavailable —', error);
    },
  } = options;

  if (container === null || container === undefined) return null;

  try {
    return await container.register(url);
  } catch (error) {
    onError(error);
    return null;
  }
}
