/**
 * The manifest is data, not code, so nothing else in the suite would catch a
 * typo in it — and a typo in it is the difference between an installable app
 * and a bookmark. These tests assert the exact conditions Chrome checks for
 * installability, plus that every icon it points at is really on disk at
 * really that size (decoded from the PNG header, not trusted from the JSON).
 */

import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const PUBLIC_DIR = resolve(ROOT, 'public');

const manifest = JSON.parse(
  readFileSync(resolve(PUBLIC_DIR, 'manifest.webmanifest'), 'utf8'),
) as {
  name: string;
  short_name: string;
  start_url: string;
  scope: string;
  display: string;
  orientation: string;
  theme_color: string;
  background_color: string;
  lang: string;
  dir: string;
  icons: Array<{ src: string; sizes: string; type: string; purpose: string }>;
};

/** Width and height straight out of the PNG IHDR chunk. */
function pngSize(file: string): { width: number; height: number } {
  const bytes = readFileSync(file);
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  expect(bytes.subarray(0, 8).equals(signature), `${file} is not a PNG`).toBe(true);
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

describe('web app manifest', () => {
  it('names the app in both the long and the home-screen form', () => {
    expect(manifest.name).toContain('سند');
    expect(manifest.short_name).toBe('سند');
    // Android truncates the home-screen label past ~12 characters.
    expect(manifest.short_name.length).toBeLessThanOrEqual(12);
  });

  it('launches standalone and portrait, as a phone app', () => {
    expect(manifest.display).toBe('standalone');
    expect(manifest.orientation).toBe('portrait');
  });

  it('declares an Arabic right-to-left UI', () => {
    expect(manifest.lang).toBe('ar');
    expect(manifest.dir).toBe('rtl');
  });

  it('keeps start_url inside scope and both relative to the deploy root', () => {
    // Absolute paths break a GitHub Pages subpath deployment; a start_url
    // outside scope makes the app un-installable outright.
    expect(manifest.start_url.startsWith('/')).toBe(false);
    expect(manifest.scope.startsWith('/')).toBe(false);
    const base = 'https://example.test/sanad/';
    const scope = new URL(manifest.scope, base).href;
    const start = new URL(manifest.start_url, base).href;
    expect(start.startsWith(scope)).toBe(true);
  });

  it('uses the same theme and background colours as the stylesheet', () => {
    const css = readFileSync(resolve(ROOT, 'src/ui/styles.css'), 'utf8');
    expect(css).toContain(`--accent: ${manifest.theme_color}`);
    expect(css).toContain(`--bg: ${manifest.background_color}`);
  });

  it('ships the 192 and 512 "any" icons Chrome requires to install', () => {
    for (const size of [192, 512]) {
      const icon = manifest.icons.find(
        (candidate) => candidate.purpose === 'any' && candidate.sizes === `${size}x${size}`,
      );
      expect(icon, `no ${size}px "any" icon`).toBeDefined();
      expect(icon?.type).toBe('image/png');
    }
  });

  it('ships maskable icons so Android does not letterbox the mark', () => {
    const maskable = manifest.icons.filter((icon) => icon.purpose === 'maskable');
    expect(maskable.map((icon) => icon.sizes).sort()).toEqual(['192x192', '512x512']);
  });

  it('points every icon at a real file of exactly the declared size', () => {
    for (const icon of manifest.icons) {
      const file = resolve(PUBLIC_DIR, icon.src);
      const [width, height] = icon.sizes.split('x').map(Number);
      expect(pngSize(file)).toEqual({ width, height });
    }
  });

  it('ships the apple-touch-icon iOS uses instead of the manifest', () => {
    // Safari on iOS ignores manifest icons for the home screen entirely.
    expect(pngSize(resolve(PUBLIC_DIR, 'icons/apple-touch-icon.png'))).toEqual({
      width: 180,
      height: 180,
    });
  });

  it('repeats the not-medical-advice framing in the install description', () => {
    const description = (manifest as { description?: string }).description ?? '';
    expect(description).toContain('مش نصيحة طبية');
    expect(description).toContain('Not medical advice');
  });
});

describe('index.html PWA wiring', () => {
  const html = readFileSync(resolve(ROOT, 'index.html'), 'utf8');

  it('links the manifest relatively', () => {
    expect(html).toMatch(/<link rel="manifest" href="\.\/manifest\.webmanifest"/);
  });

  it('declares a theme colour for each theme', () => {
    expect(html).toContain('media="(prefers-color-scheme: light)"');
    expect(html).toContain('media="(prefers-color-scheme: dark)"');
  });

  it('opts into the safe-area insets a notched phone needs', () => {
    expect(html).toContain('viewport-fit=cover');
  });

  it('points iOS at the apple-touch-icon', () => {
    expect(html).toContain('rel="apple-touch-icon"');
  });
});
