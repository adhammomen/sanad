/**
 * Browser entry point.
 *
 * The provider is selected from `?provider=<id>` so the pluggable backend
 * can be demonstrated without a rebuild; an unknown id falls back to the
 * offline default rather than failing to boot.
 */

import './ui/styles.css';
import { mountApp } from './ui/app';
import { DEFAULT_PROVIDER_ID, getProvider } from './providers';
import { registerServiceWorker } from './pwa/register';

const root = document.querySelector<HTMLElement>('#app');
if (root === null) throw new Error('#app root element is missing');

const requested = new URLSearchParams(window.location.search).get('provider');
let provider = getProvider(DEFAULT_PROVIDER_ID);
if (requested !== null) {
  try {
    provider = getProvider(requested);
  } catch (error) {
    console.warn(`Falling back to the offline provider:`, error);
  }
}

mountApp(root, { provider });

// After mounting, never before: the conversation must not wait on a cache.
// Only the build emits sw.js, so registering under `vite dev` would 404 and
// leave a red error in the console for no benefit.
if (import.meta.env.PROD) void registerServiceWorker();
