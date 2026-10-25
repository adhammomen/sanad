import { defineConfig } from 'vite';
import { sanadPwa } from './plugins/pwa.ts';

export default defineConfig({
  // Relative, so the built app runs from any subpath (GitHub Pages) — and so
  // the service worker's scope is wherever it happens to be deployed.
  base: './',
  plugins: [sanadPwa()],
  build: {
    target: 'es2022',
  },
});
