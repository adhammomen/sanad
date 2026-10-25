import { describe, expect, it, vi } from 'vitest';
import { registerServiceWorker, SERVICE_WORKER_URL } from './register';

const fakeRegistration = {} as ServiceWorkerRegistration;

describe('registerServiceWorker', () => {
  it('registers the worker at a document-relative url', async () => {
    const register = vi.fn(async () => fakeRegistration);

    const result = await registerServiceWorker({ container: { register } });

    expect(result).toBe(fakeRegistration);
    expect(register).toHaveBeenCalledWith(SERVICE_WORKER_URL);
  });

  it('resolves relative to the page so a subpath deployment works', () => {
    // Not an absolute path: a build served from /sanad/ must not reach for
    // /sw.js at the origin root, which would be out of scope and 404.
    expect(SERVICE_WORKER_URL.startsWith('/')).toBe(false);
    expect(SERVICE_WORKER_URL).toBe('./sw.js');
  });

  it('is a no-op when the browser has no service-worker support', async () => {
    await expect(registerServiceWorker({ container: null })).resolves.toBeNull();
    await expect(registerServiceWorker({ container: undefined })).resolves.toBeNull();
  });

  it('swallows a rejected registration so the app still boots', async () => {
    const onError = vi.fn();
    const register = vi.fn(async () => {
      throw new Error('insecure context');
    });

    const result = await registerServiceWorker({ container: { register }, onError });

    expect(result).toBeNull();
    expect(onError).toHaveBeenCalledOnce();
    expect(String(onError.mock.calls[0]?.[0])).toContain('insecure context');
  });

  it('reports the failure rather than failing silently', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      await registerServiceWorker({
        container: {
          register: async () => {
            throw new Error('boom');
          },
        },
      });
      expect(warn).toHaveBeenCalledOnce();
    } finally {
      warn.mockRestore();
    }
  });
});
