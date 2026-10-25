/**
 * Installability + offline verification — `npm run pwa:check`.
 *
 * This is the evidence behind the "it is a phone app" claim, so the first
 * question about it is not "does it pass" but "could it fail". An independent
 * review of the previous version found that it mostly could not:
 * `Page.getInstallabilityErrors`, the check the README leant on hardest,
 * returns `[]` in Chromium 151 for a blank page with no manifest, no service
 * worker and no icons. It was a PASS line carrying no information.
 *
 * So this script runs a **negative control**. Before it measures the app it
 * measures a deliberately non-installable page — bare HTML, nothing else —
 * through the identical probes, and prints what each one said about it. A
 * probe that passes the control is reported as non-discriminating and is not
 * counted as evidence for anything. The control output is part of the receipt
 * precisely so a reader can see which checks have teeth.
 *
 * What is then verified against the real, freshly built app:
 *
 *   1. the manifest as *Chrome fetched and parsed it* (CDP Page.getAppManifest
 *      — the bytes Chrome holds, not the file we wrote), and every field
 *      installability actually depends on, asserted by value;
 *   2. the declared icons, fetched and decoded in the browser, checked for
 *      real dimensions and for actually containing an image — a fully
 *      transparent 512px PNG used to satisfy every check in this repo;
 *   3. the precache, entry by entry, against the list the build injected into
 *      dist/sw.js — not merely "a cache exists";
 *   4. offline, with its own negative control: a non-precached URL must fail
 *      first, proving the network really is severed, and only then does a
 *      complete six-question intake, a restart, and a red-flag escalation
 *      count for anything;
 *   5. a cold start offline in a fresh tab, which is the case that proves the
 *      cache is serving navigations rather than a warm bfcache.
 *
 * The app is built by this script rather than assumed on disk: `dist/` is
 * gitignored, so a receipt describing "the built app" otherwise describes
 * whatever build happened to be sitting there. The precache version is a
 * content hash of that build and is printed at the top of the receipt, so a
 * stale receipt is detectable by inspection.
 *
 * Exits non-zero on any failure, and always writes docs/pwa-check.txt with a
 * verdict line — including when the run dies part way, which previously left
 * a truncated all-PASS transcript with no verdict at all.
 *
 * Set SANAD_CHROMIUM to a Chromium/Chrome binary if Playwright's own
 * download is not present.
 */

import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, posix, resolve } from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { chromium, type CDPSession, type Page } from 'playwright';
import { preview } from 'vite';

const execFileAsync = promisify(execFile);

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT_FILE = resolve(ROOT, 'docs/pwa-check.txt');
const PORT = 5198;
const CONTROL_PORT = 5199;
const ORIGIN = `http://localhost:${PORT}`;
const CONTROL_ORIGIN = `http://localhost:${CONTROL_PORT}`;

/** A whole intake, driven with the network off. */
const OFFLINE_INTAKE = [
  'عندي صداع شديد في نص راسي وبيزيد مع النور',
  'بقالي يومين',
  '٧ من ١٠',
  'حاسس بغثيان وعندي حساسية من الضوء',
  'مفيش أمراض مزمنة',
  'مش بآخد أي أدوية',
];
/** Same escalating complaint the screenshots use, driven offline this time. */
const ESCALATING_COMPLAINT = 'حاسس بألم جامد في صدري وضيق في النفس من ساعة';
/** Not precached, and not a navigation — must 504 out of the worker offline. */
const NOT_PRECACHED = '/__offline-probe.txt';

/**
 * The only files allowed to ship without being precached, stated here rather
 * than imported from `plugins/pwa.ts`. That duplication is the point: if this
 * script asked the plugin what should be precached, the answer would agree
 * with the plugin by construction and the check below could not fail. Source
 * maps are for a debugger to fetch on demand; the worker cannot precache
 * itself.
 */
const MAY_BE_UNPRECACHED = [/\.map$/, /^sw\.js$/];

/** Every file in dist/, relative and posix-separated — the shipped tree. */
async function listShipped(dir: string, base = ''): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const rel = posix.join(base, entry.name);
    if (entry.isDirectory()) files.push(...(await listShipped(resolve(dir, entry.name), rel)));
    else files.push(rel);
  }
  return files.sort();
}

const lines: string[] = [];
let failures = 0;

function log(message: string): void {
  lines.push(message);
  console.log(message);
}

function check(label: string, ok: boolean, detail: string): void {
  if (!ok) failures += 1;
  log(`${ok ? 'PASS' : 'FAIL'}  ${label}\n        ${detail}`);
}

/** Drives the composer exactly as `shots.ts` does — as a patient would. */
async function answer(page: Page, text: string): Promise<void> {
  const before = await page.locator('.transcript li').count();
  await page.fill('#composer-input', text);
  await page.press('#composer-input', 'Enter');
  await page.waitForFunction(
    (n) => document.querySelectorAll('.transcript li').length >= n + 2,
    before,
  );
}

/** The manifest Chrome is holding for this page, and its raw bytes. */
async function readManifest(
  cdp: CDPSession,
): Promise<{ url: string; critical: string[]; notes: string[]; fields: Record<string, unknown> }> {
  const parsed = await cdp.send('Page.getAppManifest');
  // CDP reports `critical` as 0/1, not a boolean.
  const critical = parsed.errors.filter((error) => error.critical !== 0).map((e) => e.message);
  const notes = parsed.errors.filter((error) => error.critical === 0).map((e) => e.message);
  let fields: Record<string, unknown> = {};
  try {
    fields = JSON.parse(parsed.data ?? '{}') as Record<string, unknown>;
  } catch {
    fields = {};
  }
  return { url: parsed.url, critical, notes, fields };
}

/** `Page.getInstallabilityErrors`, or null if this build no longer has it. */
async function readInstallability(cdp: CDPSession): Promise<string[] | null> {
  try {
    const result = (await cdp.send(
      'Page.getInstallabilityErrors' as 'Page.getAppManifest',
    )) as unknown as { installabilityErrors: Array<{ errorId: string }> };
    return result.installabilityErrors.map((error) => error.errorId);
  } catch {
    return null;
  }
}

async function main(): Promise<void> {
  // Build, so the receipt cannot describe a stale dist/ (which is gitignored).
  //
  // In a child process running the real CLI, deliberately. Calling vite's
  // `build()` from inside this script instead produced a bundle with the
  // service-worker registration *tree-shaken out*: vite-node runs with
  // NODE_ENV=development, vite derives `isProduction` from it, and
  // `if (import.meta.env.PROD) void registerServiceWorker()` in src/main.ts
  // was therefore eliminated as dead code. Nothing warned; the app simply
  // never registered a worker and `navigator.serviceWorker.ready` hung
  // forever. This runs the same `vite build` the README tells a reader to run.
  log('--- build ---');
  await execFileAsync(process.execPath, [resolve(ROOT, 'node_modules/vite/bin/vite.js'), 'build'], {
    cwd: ROOT,
    env: { ...process.env, NODE_ENV: 'production' },
  });
  const swSource = await readFile(resolve(ROOT, 'dist/sw.js'), 'utf8');
  const precacheList = JSON.parse(
    /const PRECACHE = (\[[\s\S]*?\]);/.exec(swSource)?.[1] ?? '[]',
  ) as string[];
  const swVersion = /const VERSION = ['"]([^'"]+)['"]/.exec(swSource)?.[1] ?? '(unknown)';
  log(`built this run — precache ${precacheList.length} files, build fingerprint ${swVersion}`);

  const server = await preview({
    root: ROOT,
    preview: { port: PORT, strictPort: true },
  });

  // The negative control: a page that must not qualify as installable.
  const controlServer = createServer((_request, response) => {
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    response.end(
      '<!doctype html><html lang="en"><head><meta charset="utf-8">' +
        '<title>not an app</title></head><body>no manifest, no service worker, no icons</body></html>',
    );
  });
  await new Promise<void>((done) => controlServer.listen(CONTROL_PORT, done));

  const browser = await chromium.launch({
    ...(process.env['SANAD_CHROMIUM'] !== undefined
      ? { executablePath: process.env['SANAD_CHROMIUM'] }
      : {}),
  });

  /** Set by the control run: probes that pass the control prove nothing. */
  let installabilityDiscriminates = false;

  try {
    const phone = {
      // A phone, not a shrunk desktop: iPhone-class logical viewport.
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 3,
      isMobile: true,
      hasTouch: true,
      locale: 'ar-EG',
    } as const;

    log('');
    log(`sanad PWA check — ${ORIGIN} (built app, Chromium ${browser.version()})`);

    // ---- 0. negative control -------------------------------------------
    // Every probe below is run first against a bare HTML page. Anything that
    // "passes" here is not measuring installability, and is reported as such.
    log('');
    log(`--- negative control: ${CONTROL_ORIGIN}, a bare page with no manifest, no`);
    log('    service worker and no icons. A probe that passes here proves nothing. ---');
    const controlContext = await browser.newContext(phone);
    try {
      const controlPage = await controlContext.newPage();
      const controlCdp = await controlContext.newCDPSession(controlPage);
      await controlCdp.send('Page.enable');
      await controlPage.goto(`${CONTROL_ORIGIN}/`, { waitUntil: 'load' });
      // Give Chrome the same settling time the real page gets.
      await controlPage.waitForTimeout(1500);

      const controlManifest = await readManifest(controlCdp);
      check(
        'control: Chrome finds no manifest (the manifest probe discriminates)',
        controlManifest.url === '',
        `Page.getAppManifest url=${JSON.stringify(controlManifest.url)}` +
          ` errors=${controlManifest.critical.length + controlManifest.notes.length}`,
      );

      const controlInstallability = await readInstallability(controlCdp);
      installabilityDiscriminates = controlInstallability !== null && controlInstallability.length > 0;
      log(
        `INFO  control: Page.getInstallabilityErrors → ${
          controlInstallability === null ? 'unavailable in this build' : JSON.stringify(controlInstallability)
        }`,
      );
      log(
        installabilityDiscriminates
          ? '        it reports errors for a non-installable page, so it discriminates and is used as evidence below.'
          : '        it reports NOTHING WRONG with a page that is plainly not installable, so in this' +
            '\n        Chromium it cannot distinguish an installable app from a blank document. It is' +
            '\n        reported below for completeness and is NOT counted as evidence. The manifest,' +
            '\n        icon and offline checks are what carry the claim.',
      );

      const controlSw = await controlPage.evaluate(
        () => navigator.serviceWorker.controller !== null,
      );
      check(
        'control: no service worker controls the bare page',
        !controlSw,
        `navigator.serviceWorker.controller = ${controlSw ? 'present' : 'null'}`,
      );
    } finally {
      await controlContext.close();
    }

    const context = await browser.newContext(phone);
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    await cdp.send('Page.enable');

    // `beforeinstallprompt` is Chrome telling the page "I would install
    // this". Listen before the first navigation or it is missed.
    await page.addInitScript(() => {
      (window as unknown as { __installable: boolean }).__installable = false;
      window.addEventListener('beforeinstallprompt', (event) => {
        event.preventDefault();
        (window as unknown as { __installable: boolean }).__installable = true;
      });
    });

    log('');
    log('--- the app ---');

    // ---- 1. service worker registers and activates ---------------------
    await page.goto(`${ORIGIN}/`, { waitUntil: 'load' });
    // Every wait here is bounded. `navigator.serviceWorker.ready` never
    // rejects — a worker that is never registered, or whose install handler
    // throws, leaves it pending forever, which used to hang the whole run
    // instead of producing a FAIL line a reader could see.
    const swState = await page.evaluate(async () => {
      const timeout = <T,>(promise: Promise<T>, ms: number): Promise<T | null> =>
        Promise.race([promise, new Promise<null>((done) => setTimeout(() => done(null), ms))]);

      const registration = await timeout(navigator.serviceWorker.ready, 15_000);
      if (registration === null) {
        const registrations = await navigator.serviceWorker.getRegistrations();
        return {
          scope: '(none)',
          state: 'never became ready',
          script: `${registrations.length} registration(s) after 15s`,
        };
      }
      const worker = registration.active;
      // `ready` resolves as soon as there *is* an active worker, which may
      // still be running its activate handler — wait for the state itself.
      if (worker !== null && worker.state !== 'activated') {
        await timeout(
          new Promise<void>((done) => {
            worker.addEventListener('statechange', () => {
              if (worker.state === 'activated') done();
            });
          }),
          15_000,
        );
      }
      return {
        scope: registration.scope,
        state: worker?.state ?? 'none',
        script: worker?.scriptURL ?? 'none',
      };
    });
    check(
      'service worker activates',
      swState.state === 'activated',
      `state=${swState.state} scope=${swState.scope} script=${swState.script}`,
    );

    // ---- 2. the manifest as Chrome fetched and parsed it ---------------
    const manifest = await readManifest(cdp);
    check(
      'Chrome fetched and parsed a manifest',
      manifest.url !== '' && manifest.critical.length === 0,
      manifest.critical.length > 0
        ? manifest.critical.join('; ')
        : `${manifest.url} — ${manifest.notes.length} non-critical note(s)`,
    );
    for (const note of manifest.notes) log(`        note: ${note}`);

    // Installability is a list of specific requirements. Chrome will not tell
    // us whether they are met (see the control above), so each one is asserted
    // by value against the manifest Chrome is actually holding.
    const icons = Array.isArray(manifest.fields['icons'])
      ? (manifest.fields['icons'] as Array<{ src?: string; sizes?: string; purpose?: string }>)
      : [];
    const sizesOf = (purpose: string): number[] =>
      icons
        .filter((icon) => (icon.purpose ?? 'any').split(/\s+/).includes(purpose))
        .flatMap((icon) => (icon.sizes ?? '').split(/\s+/))
        .map((size) => Number.parseInt(size, 10))
        .filter((size) => Number.isFinite(size));
    const anySizes = sizesOf('any');
    const maskableSizes = sizesOf('maskable');
    const requirements: Array<[string, boolean, string]> = [
      ['name or short_name', typeof manifest.fields['name'] === 'string', `name=${String(manifest.fields['name'])}`],
      ['start_url', typeof manifest.fields['start_url'] === 'string', `start_url=${String(manifest.fields['start_url'])}`],
      [
        'display is a standalone-class mode',
        ['standalone', 'fullscreen', 'minimal-ui'].includes(String(manifest.fields['display'])),
        `display=${String(manifest.fields['display'])}`,
      ],
      ['orientation is portrait', manifest.fields['orientation'] === 'portrait', `orientation=${String(manifest.fields['orientation'])}`],
      ['an icon of at least 192px', anySizes.some((size) => size >= 192), `any: ${anySizes.join(', ') || 'none'}`],
      ['an icon of at least 512px', anySizes.some((size) => size >= 512), `any: ${anySizes.join(', ') || 'none'}`],
      ['a maskable icon', maskableSizes.length > 0, `maskable: ${maskableSizes.join(', ') || 'none'}`],
      ['theme_color and background_color', typeof manifest.fields['theme_color'] === 'string' && typeof manifest.fields['background_color'] === 'string', `theme=${String(manifest.fields['theme_color'])} background=${String(manifest.fields['background_color'])}`],
    ];
    const unmet = requirements.filter(([, ok]) => !ok);
    check(
      'the manifest meets every installability requirement, field by field',
      unmet.length === 0,
      unmet.length === 0
        ? requirements.map(([label, , detail]) => `${label} ✓ (${detail})`).join('; ')
        : unmet.map(([label, , detail]) => `MISSING ${label} — ${detail}`).join('; '),
    );

    // ---- 3. the icons are real images ----------------------------------
    // A fully transparent PNG of the right dimensions satisfied every check
    // this repo had. Decode them and look at the pixels.
    const iconReport = await page.evaluate(async (sources: string[]) => {
      const results: Array<{ src: string; status: number; width: number; height: number; opaque: number }> = [];
      for (const src of sources) {
        const response = await fetch(src);
        const blob = await response.blob();
        let width = 0;
        let height = 0;
        let opaque = 0;
        try {
          const bitmap = await createImageBitmap(blob);
          width = bitmap.width;
          height = bitmap.height;
          const canvas = new OffscreenCanvas(width, height);
          const ctx = canvas.getContext('2d')!;
          ctx.drawImage(bitmap, 0, 0);
          const { data } = ctx.getImageData(0, 0, width, height);
          for (let i = 3; i < data.length; i += 4) if (data[i]! > 8) opaque += 1;
        } catch {
          /* leaves width/height/opaque at 0, which fails below */
        }
        results.push({ src, status: response.status, width, height, opaque });
      }
      return results;
    }, [...new Set(icons.map((icon) => icon.src ?? '').filter(Boolean))]);
    const badIcons = iconReport.filter(
      (icon) => icon.status !== 200 || icon.width === 0 || icon.opaque < icon.width * icon.height * 0.05,
    );
    check(
      'every declared icon downloads and decodes to a non-blank image',
      iconReport.length > 0 && badIcons.length === 0,
      iconReport.length === 0
        ? 'no icons declared'
        : badIcons.length > 0
          ? badIcons.map((icon) => `${icon.src} status=${icon.status} ${icon.width}×${icon.height} opaque=${icon.opaque}px`).join('; ')
          : iconReport
              .map((icon) => `${icon.src.replace(/^.*\//, '')} ${icon.width}×${icon.height} ${Math.round((icon.opaque / (icon.width * icon.height)) * 100)}% opaque`)
              .join('; '),
    );

    // ---- 4. Chrome's own installability verdict, for what it is worth --
    const installability = await readInstallability(cdp);
    log(
      `INFO  Page.getInstallabilityErrors → ${
        installability === null ? 'unavailable in this build' : JSON.stringify(installability)
      }` +
        (installabilityDiscriminates
          ? ''
          : ' — same answer it gave the bare control page, so this line is not evidence'),
    );
    if (installabilityDiscriminates) {
      check(
        'Chrome reports zero installability errors',
        installability !== null && installability.length === 0,
        installability === null ? 'unavailable' : JSON.stringify(installability),
      );
    }

    const prompted = await page.evaluate(
      () => (window as unknown as { __installable: boolean }).__installable,
    );
    log(
      `INFO  beforeinstallprompt fired: ${prompted}` +
        (prompted ? '' : " — Chrome gates it behind a user-engagement heuristic that automation does not satisfy, so a miss here is expected and is not counted either way"),
    );

    // ---- 5. what is actually in the cache ------------------------------
    // Not "a cache exists": the entries are compared against the list the
    // build injected into dist/sw.js, so a precache that silently shrank
    // fails here.
    const cached = await page.evaluate(async () => {
      const names = await caches.keys();
      const entries = await Promise.all(
        names.map(async (name) => {
          const keys = await (await caches.open(name)).keys();
          return [name, keys.map((request) => new URL(request.url).pathname)] as const;
        }),
      );
      return entries.map(([name, paths]) => ({ name, paths }));
    });
    const expected = precacheList.map((path) => path.replace(/^\./, ''));
    const cachedPaths = cached.flatMap((entry) => entry.paths);
    const missing = expected.filter((path) => !cachedPaths.includes(path));
    check(
      `all ${expected.length} precached assets are in the cache`,
      cached.length === 1 && missing.length === 0 && cachedPaths.length === expected.length,
      missing.length > 0
        ? `missing: ${missing.join(', ')}`
        : `${cached.map((entry) => entry.name).join(', ')} — ${cachedPaths.length} entries, matching dist/sw.js exactly`,
    );

    // The check above compares the runtime cache to the list the build
    // injected. Both sides come from the same derivation, so it catches a
    // worker that failed to store what it was told to — and cannot catch the
    // build deciding to precache less. Widen `PRECACHE_EXCLUDE` in
    // plugins/pwa.ts to drop the icons and every line above still passes: the
    // app installs, the shell boots offline, and the icons 504 on a plane.
    //
    // So the shipped tree is the second, independent source of truth. The
    // exclusions are restated in this file (MAY_BE_UNPRECACHED) rather than
    // imported, because a check that asks the plugin what the plugin should
    // have done agrees with it by construction.
    const shipped = await listShipped(resolve(ROOT, 'dist'));
    const shouldPrecache = shipped.filter(
      (path) => !MAY_BE_UNPRECACHED.some((pattern) => pattern.test(path)),
    );
    const unprecached = shouldPrecache.filter((path) => !expected.includes(`/${path}`));
    const excluded = shipped.filter((path) => !shouldPrecache.includes(path));
    check(
      'every file that shipped is precached, bar source maps and the worker',
      shipped.length > 0 && unprecached.length === 0,
      shipped.length === 0
        ? 'dist/ is empty — nothing was compared'
        : unprecached.length > 0
          ? `SHIPPED BUT NOT PRECACHED: ${unprecached.join(', ')} — these 404 or 504 offline`
          : `${shipped.length} files in dist/, ${shouldPrecache.length} of them precached;` +
            ` deliberately excluded: ${excluded.join(', ') || 'none'}`,
    );

    // ---- 5b. what install() itself precached ---------------------------
    // The check above reads the cache *after the app has loaded*, and the
    // worker's runtime handler stores every same-origin response the page
    // fetches on its way past. So it cannot tell precaching from incidental
    // caching: a worker whose install step silently dropped a file still
    // passed it, because the page then requested that file and the response
    // was cached anyway. `npm run mutation:check` found that by deliberately
    // precaching one file fewer and watching every line stay green.
    //
    // This isolates the install step. A new context, a minimal in-scope
    // page that loads none of the app's assets, and the worker registered by
    // hand: whatever is in the cache when it activates was put there by
    // install() and by nothing else.
    const installContext = await browser.newContext(phone);
    try {
      const probe = await installContext.newPage();
      const PROBE_URL = `${ORIGIN}/__precache-probe.html`;
      // Fulfilled locally rather than fetched: the preview server answers
      // unknown paths with index.html, which would load the whole app and
      // reintroduce exactly the runtime caching this is trying to exclude.
      await probe.route(PROBE_URL, (route) =>
        route.fulfill({
          status: 200,
          contentType: 'text/html; charset=utf-8',
          body: '<!doctype html><html><head><meta charset="utf-8"><title>precache probe</title>' +
            '</head><body>no app assets on this page, deliberately</body></html>',
        }),
      );
      await probe.goto(PROBE_URL, { waitUntil: 'load' });

      const installed = await probe.evaluate(async () => {
        const timeout = <T,>(promise: Promise<T>, ms: number): Promise<T | null> =>
          Promise.race([promise, new Promise<null>((done) => setTimeout(() => done(null), ms))]);
        try {
          await navigator.serviceWorker.register('./sw.js');
        } catch (error) {
          return { error: String(error), paths: [] as string[] };
        }
        const registration = await timeout(navigator.serviceWorker.ready, 15_000);
        if (registration === null) return { error: 'the worker never became ready', paths: [] };
        const names = await caches.keys();
        const paths: string[] = [];
        for (const name of names) {
          for (const request of await (await caches.open(name)).keys()) {
            paths.push(new URL(request.url).pathname);
          }
        }
        return { error: null as string | null, paths };
      });

      const notInstalled = expected.filter((path) => !installed.paths.includes(path));
      const extra = installed.paths.filter((path) => !expected.includes(path));
      check(
        `install() precaches all ${expected.length} files on its own, before the app is opened`,
        installed.error === null && notInstalled.length === 0 && extra.length === 0,
        installed.error !== null
          ? `the worker did not install on a bare page: ${installed.error}`
          : notInstalled.length > 0 || extra.length > 0
            ? `install() left ${notInstalled.length} file(s) uncached: ${notInstalled.join(', ')}` +
              (extra.length > 0 ? `; and cached ${extra.length} unexpected: ${extra.join(', ')}` : '')
            : `${installed.paths.length} entries, cached by the install handler alone —` +
              ' this page loaded none of the app, so nothing here arrived incidentally',
      );
    } finally {
      await installContext.close();
    }

    // ---- 6. offline, with a control that proves the network is cut -----
    await context.setOffline(true);
    log('');
    log('--- network offline from here ---');

    const probe = await page.evaluate(async (path: string) => {
      try {
        const response = await fetch(path, { cache: 'no-store' });
        return `status ${response.status}`;
      } catch (error) {
        return `threw: ${String(error).slice(0, 60)}`;
      }
    }, NOT_PRECACHED);
    check(
      'control: a URL that is not precached fails with the network off',
      probe !== 'status 200',
      `GET ${NOT_PRECACHED} → ${probe} (504 is the worker's own offline response).` +
        ' Without this the offline checks below could all pass against a live server.',
    );

    await page.reload({ waitUntil: 'load' });
    const bootedOffline = await page
      .waitForSelector('.transcript li', { timeout: 10_000 })
      .then(() => true)
      .catch(() => false);
    check(
      'reloads and boots with the network off',
      bootedOffline,
      bootedOffline ? await page.title() : 'no transcript rendered',
    );

    // ---- 7. a complete intake, offline ---------------------------------
    for (const text of OFFLINE_INTAKE) await answer(page, text);
    await page.waitForSelector('#summary:not([hidden])', { timeout: 10_000 });
    const completed = await page.evaluate(() => ({
      messages: document.querySelectorAll('.transcript li').length,
      answered: document.querySelectorAll('#summary dl dd:not(.not-reached)').length,
      notReached: document.querySelectorAll('#summary dl dd.not-reached').length,
      escalated: document.querySelectorAll('.msg-escalation').length,
    }));
    check(
      `a complete ${OFFLINE_INTAKE.length}-question intake finishes offline`,
      completed.escalated === 0 &&
        completed.notReached === 0 &&
        completed.answered === OFFLINE_INTAKE.length,
      `${completed.messages} messages; summary carries all ${completed.answered} answers with` +
        ` ${completed.notReached} steps marked "not reached" and no escalation` +
        ' — the whole intake ran with the network off',
    );

    // ---- 8. and an escalation, offline ---------------------------------
    await page.locator('.summary-actions button', { hasText: 'ابدأ من جديد' }).click();
    await page.waitForSelector('#composer:not([hidden])');
    await answer(page, ESCALATING_COMPLAINT);
    await page.waitForSelector('#summary:not([hidden])', { timeout: 10_000 });
    const escalated = await page.evaluate(() => {
      const composer = document.querySelector('#composer');
      const input = document.querySelector<HTMLTextAreaElement>('#composer-input');
      return {
        banners: document.querySelectorAll('.msg-escalation').length,
        composerPresent: composer !== null,
        composerHidden: composer instanceof HTMLElement ? composer.hidden : false,
        inputDisabled: input?.disabled ?? false,
        announced: document.querySelector('#escalation-announcer')?.textContent ?? '',
      };
    });
    check(
      'red-flag escalation fires offline and closes the intake',
      escalated.banners > 0 &&
        escalated.composerPresent &&
        escalated.composerHidden &&
        escalated.inputDisabled &&
        escalated.announced.length > 0,
      `escalation banners=${escalated.banners}, composer present=${escalated.composerPresent}` +
        ` hidden=${escalated.composerHidden} input disabled=${escalated.inputDisabled},` +
        ` announced ${escalated.announced.length} chars to the assertive region`,
    );
    const summaryText = (await page.locator('#summary').innerText()).replace(/\s+/g, ' ');
    log(`        summary opens: "${summaryText.slice(0, 90)}…"`);

    // ---- 9. cold start offline in a fresh tab --------------------------
    const cold = await context.newPage();
    const coldBooted = await cold
      .goto(`${ORIGIN}/`, { waitUntil: 'load' })
      .then(() => cold.waitForSelector('.transcript li', { timeout: 10_000 }))
      .then(() => true)
      .catch(() => false);
    check(
      'cold start in a new tab works offline',
      coldBooted,
      coldBooted ? await cold.title() : 'navigation failed with no network',
    );
  } catch (error) {
    failures += 1;
    log('');
    log(`FAIL  the run itself threw — everything after this point is unmeasured`);
    log(`        ${String(error).split('\n').slice(0, 3).join(' ')}`);
  } finally {
    log('');
    log(failures === 0 ? 'ALL CHECKS PASSED' : `${failures} CHECK(S) FAILED`);
    await browser.close();
    await server.httpServer.close();
    await new Promise<void>((done) => controlServer.close(() => done()));
    await writeFile(OUT_FILE, `${lines.join('\n')}\n`, 'utf8');
    console.log(`\nTranscript written to ${OUT_FILE}`);
  }

  if (failures > 0) process.exitCode = 1;
}

await main();
