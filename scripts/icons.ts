/**
 * App-icon capture — `npm run icons`.
 *
 * Renders `src/pwa/icon.html` in Chromium at each size the manifest declares
 * and writes the PNGs into `public/icons/`. The HTML is the source of truth;
 * these PNGs are build output that happens to be committed (they have to be,
 * because `public/` ships verbatim and the repo is deployed as static files).
 *
 * Deterministic: same input HTML, same Chromium, same bytes. Set
 * SANAD_CHROMIUM to a Chromium/Chrome binary if Playwright's own download is
 * not present.
 */

import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = pathToFileURL(resolve(ROOT, 'src/pwa/icon.html')).href;
const OUT_DIR = resolve(ROOT, 'public/icons');

interface IconSpec {
  file: string;
  size: number;
  variant: 'any' | 'maskable';
}

/**
 * 192 and 512 in `any` are what Chrome requires for installability; the
 * maskable pair is what Android actually draws on the home screen; 180 is
 * iOS's apple-touch-icon, which ignores the manifest entirely.
 */
export const ICONS: readonly IconSpec[] = [
  { file: 'icon-192.png', size: 192, variant: 'any' },
  { file: 'icon-512.png', size: 512, variant: 'any' },
  { file: 'icon-maskable-192.png', size: 192, variant: 'maskable' },
  { file: 'icon-maskable-512.png', size: 512, variant: 'maskable' },
  { file: 'apple-touch-icon.png', size: 180, variant: 'maskable' },
];

async function main(): Promise<void> {
  await mkdir(OUT_DIR, { recursive: true });

  const browser = await chromium.launch({
    ...(process.env['SANAD_CHROMIUM'] !== undefined
      ? { executablePath: process.env['SANAD_CHROMIUM'] }
      : {}),
  });

  try {
    for (const { file, size, variant } of ICONS) {
      const page = await browser.newPage({
        viewport: { width: size, height: size },
        deviceScaleFactor: 1,
      });
      await page.goto(`${SOURCE}?variant=${variant}`);
      // The `any` tile is inset, so the PNG must keep its transparent margin.
      const png = await page.screenshot({ omitBackground: variant === 'any' });
      await writeFile(resolve(OUT_DIR, file), png);
      await page.close();
      console.log(`${file}  ${size}×${size}  ${variant}  ${png.length} bytes`);
    }
  } finally {
    await browser.close();
  }
}

await main();
