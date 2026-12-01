/**
 * Screenshot capture — `npm run shots`.
 *
 * Builds the app, serves the build, and drives the real UI in Chromium the
 * same way a patient does (type into the composer, press Enter, wait for
 * the next question). The images in docs/img are produced by this script,
 * so they cannot drift from the app: regenerate rather than edit.
 *
 * It shoots the *built* app rather than the dev server, like every other
 * script here. It used to use `createServer`, which made these the only
 * evidence artifacts in the repo produced from unbundled dev output with no
 * service worker — a small gap, but the kind that is invisible until someone
 * asks which app the picture is of.
 *
 * Captured at 390×844 — an iPhone-class portrait viewport, with touch and
 * mobile emulation on — because that is the device this app is built for.
 * A desktop screenshot of a phone app is a misleading picture of it.
 *
 * `fullPage` is deliberately not used: the shell is exactly one viewport
 * tall and scrolls internally, so a full-page capture would be identical to
 * a viewport one for the intake shots and would silently unroll the internal
 * scroller for the summary, showing a screen no phone ever displays.
 *
 * Set SANAD_CHROMIUM to a Chromium/Chrome binary if Playwright's own
 * download is not present (that is how it was run here).
 */

import { execFile } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { chromium, type Page } from 'playwright';
import { preview } from 'vite';

const execFileAsync = promisify(execFile);

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = resolve(ROOT, 'docs/img');
const PORT = 5194;

const BENIGN_INTAKE = [
  'عندي صداع شديد في نص راسي وبيزيد مع النور',
  'بقالي يومين',
  '٧ من ١٠',
  'حاسس بغثيان وشوية دوخة، ومفيش سخونية',
  'عندي أنيميا بس مفيش ضغط أو سكر',
  'بآخد حديد بس، ومفيش حساسية من أدوية',
];

/**
 * An intake whose summary carries pertinent negatives: one flag denied in
 * two different answers (so it carries two quotes), one more in a third.
 */
const DENYING_INTAKE = [
  'عندي كحة ناشفة ومزعجة',
  'بقالي يومين',
  '٤ من ١٠',
  'عندي رشح، ومفيش ألم في الصدر ولا ضيق في النفس',
  'لا، مفيش ألم في الصدر',
  'مش باخد أدوية',
];

const ESCALATING_COMPLAINT ='حاسس بألم جامد في صدري وضيق في النفس من ساعة';

async function answer(page: Page, text: string): Promise<void> {
  const before = await page.locator('.transcript li').count();
  await page.fill('#composer-input', text);
  await page.press('#composer-input', 'Enter');
  await page.waitForFunction(
    (n) => document.querySelectorAll('.transcript li').length >= n + 2,
    before,
  );
}

async function open(page: Page, theme: 'light' | 'dark'): Promise<void> {
  await page.addInitScript(
    (value) => window.localStorage.setItem('sanad:theme', value),
    theme,
  );
  await page.goto(`http://localhost:${PORT}/`);
  await page.waitForSelector('.transcript li');
  await page.waitForFunction(
    (t) => document.documentElement.dataset['theme'] === t,
    theme,
  );
}

async function main(): Promise<void> {
  await mkdir(OUT_DIR, { recursive: true });

  // A child process running the real CLI: vite's `build()` API called from
  // vite-node inherits NODE_ENV=development and tree-shakes the
  // `import.meta.env.PROD` branches out. See the note in pwa-check.ts.
  await execFileAsync(process.execPath, [resolve(ROOT, 'node_modules/vite/bin/vite.js'), 'build'], {
    cwd: ROOT,
    env: { ...process.env, NODE_ENV: 'production' },
  });
  const server = await preview({ root: ROOT, preview: { port: PORT, strictPort: true } });

  const browser = await chromium.launch({
    ...(process.env['SANAD_CHROMIUM'] !== undefined
      ? { executablePath: process.env['SANAD_CHROMIUM'] }
      : {}),
  });

  try {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 3,
      isMobile: true,
      hasTouch: true,
      locale: 'ar-EG',
      reducedMotion: 'reduce',
    });

    // 1. Mid-conversation, light theme.
    const light = await context.newPage();
    await open(light, 'light');
    for (const text of BENIGN_INTAKE.slice(0, 3)) await answer(light, text);
    await light.screenshot({ path: resolve(OUT_DIR, 'ui-intake-light.png') });

    // 2. Completed intake and the doctor-facing summary, dark theme.
    const dark = await context.newPage();
    await open(dark, 'dark');
    for (const text of BENIGN_INTAKE) await answer(dark, text);
    await dark.waitForSelector('#summary:not([hidden])');
    await dark.screenshot({ path: resolve(OUT_DIR, 'ui-summary-dark.png') });

    // 3. Red-flag escalation: the intake stops, the summary says why.
    const alarm = await context.newPage();
    await open(alarm, 'light');
    await answer(alarm, ESCALATING_COMPLAINT);
    await alarm.waitForSelector('#summary:not([hidden])');
    await alarm.screenshot({ path: resolve(OUT_DIR, 'ui-escalation-light.png') });

    // 4. The pertinent negatives, each with the patient's words under it.
    // The summary scrolls inside the shell, so bring the block into view
    // the way a reader scrolling down would, rather than unrolling the page.
    const denied = await context.newPage();
    await open(denied, 'light');
    for (const text of DENYING_INTAKE) await answer(denied, text);
    await denied.waitForSelector('#summary:not([hidden]) .summary-negatives .denial-quote');
    await denied.evaluate(() =>
      document.querySelector('.summary-negatives')?.scrollIntoView({ block: 'center' }),
    );
    await denied.screenshot({ path: resolve(OUT_DIR, 'ui-summary-negatives-light.png') });

    console.log(`Wrote 4 screenshots to ${OUT_DIR}`);
  } finally {
    await browser.close();
    await server.httpServer.close();
  }
}

await main();
