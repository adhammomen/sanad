/**
 * Build-time service-worker assembly.
 *
 * `src/pwa/sw.js` is the real, readable service worker. This plugin does the
 * one thing that source file cannot do for itself: fill in the exact list of
 * files to precache, and stamp a version that changes if and only if one of
 * those files changed.
 *
 * Why hand-rolled instead of vite-plugin-pwa/Workbox: the shipped worker is
 * ~160 lines a reviewer can read end to end, which is the same argument the
 * rest of this repo makes about its clinical logic. The cost is this file.
 *
 * It runs in `closeBundle`, after Rollup has written its output *and* after
 * vite has copied `public/` — so the precache list is read off the finished
 * `dist/`, not predicted from the bundle. That is the difference between
 * "the files we think we emitted" and "the files that shipped".
 *
 * The version is a content hash, not a timestamp, so two builds of the same
 * tree produce a byte-identical worker; the browser's byte-comparison then
 * correctly decides there is no update to install.
 */

import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { posix, resolve } from 'node:path';
import type { Plugin } from 'vite';

const SW_SOURCE = 'src/pwa/sw.js';
const SW_OUTPUT = 'sw.js';

/** Emitted for a debugger to fetch on demand, never worth precaching. */
const PRECACHE_EXCLUDE = [/\.map$/, /^sw\.js$/];

async function listFiles(dir: string, base = ''): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const files: string[] = [];

  for (const entry of entries) {
    const rel = posix.join(base, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await listFiles(resolve(dir, entry.name), rel)));
    } else {
      files.push(rel);
    }
  }
  return files.sort();
}

export function sanadPwa(): Plugin {
  let root = process.cwd();
  let outDir = 'dist';

  return {
    name: 'sanad-pwa',
    apply: 'build',

    configResolved(config) {
      root = config.root;
      outDir = config.build.outDir;
    },

    async closeBundle() {
      const dist = resolve(root, outDir);
      const shipped = await listFiles(dist);

      const precached = shipped.filter(
        (path) => !PRECACHE_EXCLUDE.some((pattern) => pattern.test(path)),
      );

      for (const required of ['index.html', 'manifest.webmanifest']) {
        if (!precached.includes(required)) {
          this.error(`sanad-pwa: ${required} is missing from ${outDir}/`);
        }
      }

      // Version = hash of (name, content) for every precached file, so a
      // changed byte anywhere produces a new cache and a new activation.
      const digest = createHash('sha256');
      for (const path of precached) {
        digest.update(path);
        digest.update('\0');
        digest.update(createHash('sha256').update(await readFile(resolve(dist, path))).digest());
      }
      const version = digest.digest('hex').slice(0, 16);

      // Relative to the worker's own location, which is the deploy root —
      // this is what lets the app work under a GitHub Pages subpath.
      const precache = precached.map((path) => `./${path}`);

      const template = await readFile(resolve(root, SW_SOURCE), 'utf8');
      const source = template
        .replace('__SANAD_SW_VERSION__', version)
        .replace('__SANAD_PRECACHE__', JSON.stringify(precache, null, 2));

      if (source.includes('__SANAD_')) {
        this.error('sanad-pwa: a placeholder in src/pwa/sw.js was not substituted');
      }

      await writeFile(resolve(dist, SW_OUTPUT), source, 'utf8');
      this.info(`sanad-pwa: ${SW_OUTPUT} precaches ${precache.length} files, version ${version}`);
    },
  };
}
