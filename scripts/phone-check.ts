/**
 * Phone-layout verification — `npm run phone:check`.
 *
 * The companion to `pwa:check`. That one proves the app *installs* and runs
 * offline; this one proves the thing you install was built for a thumb. Every
 * number below is measured in a real Chromium against the real built app at
 * real phone viewports — nothing is asserted from the stylesheet.
 *
 * What it gates, and why each one is here rather than being taken on trust:
 *
 *   · no horizontal overflow at 320–430px, and no single element wider than
 *     the viewport;
 *   · the document does not scroll — the shell is fixed-height and exactly
 *     one region inside it scrolls. A page that scrolls as a whole cannot
 *     keep a composer docked;
 *   · every visible control is at least 44×44 CSS px (WCAG 2.2 target size).
 *     The theme toggle was 39px tall before this pass;
 *   · the composer's font is at least 16px — below that iOS Safari zooms the
 *     page on focus and does not zoom back out;
 *   · the composer stays fully inside the visible viewport when the keyboard
 *     opens. This is the bug that motivated the layout: with the old sticky
 *     composer its bottom edge sat at 443px in a 420px viewport;
 *   · the same, driven through the visual-viewport path instead, because
 *     that is the code that runs on iOS where `interactive-widget` is
 *     ignored;
 *   · a full intake to a red-flag escalation at 390px with the geometry
 *     re-checked at every turn.
 *
 * Exits non-zero on any failure and writes docs/phone-check.txt.
 *
 * Set SANAD_CHROMIUM to a Chromium/Chrome binary if Playwright's own
 * download is not present.
 */

import { execFile } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { chromium, type Browser, type Page } from 'playwright';
import { preview } from 'vite';

const execFileAsync = promisify(execFile);

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT_FILE = resolve(ROOT, 'docs/phone-check.txt');
const PORT = 5195;
const ORIGIN = `http://localhost:${PORT}`;

/** WCAG 2.2 SC 2.5.8 minimum target size. */
const MIN_TARGET = 44;
/** Below this iOS Safari zooms the page when the field takes focus. */
const MIN_INPUT_FONT_PX = 16;

/** Narrowest phone still in real use, through to a large modern handset. */
const WIDTHS = [320, 360, 390, 430];
const PORTRAIT_HEIGHT = 844;
/** Roughly what is left of a 844px screen with an Arabic keyboard open. */
const KEYBOARD_OPEN_HEIGHT = 420;

const BENIGN_INTAKE = [
  'عندي صداع شديد في نص راسي وبيزيد مع النور',
  'بقالي يومين',
  '٧ من ١٠',
];
const ESCALATING_COMPLAINT = 'حاسس بألم جامد في صدري وضيق في النفس من ساعة';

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

/**
 * Everything the page can tell us about its own geometry, in one round trip.
 * Runs inside the browser — `page.evaluate` serialises the return value.
 *
 * `expectedWidth` is the viewport this context was created with, and every
 * width comparison below is made against it rather than against
 * `window.innerWidth`. That is not a stylistic choice, it is the fix for a
 * check that could not fail: when content overflows horizontally, Chrome's
 * mobile emulation *widens the layout viewport to fit it*. Giving the
 * composer `min-inline-size: 900px` and re-measuring produced
 * `innerWidth = 985` — so `scrollWidth <= innerWidth` compared two numbers
 * that had grown together and passed, and "no element wider than the
 * viewport" compared a 900px textarea against 985 and found nothing. Both
 * read PASS at all four widths while the app was 2.5 screens wide. Found by
 * `npm run mutation:check`, not by reading.
 */
function readGeometry({ minTarget, expectedWidth }: { minTarget: number; expectedWidth: number }) {
  const doc = document.documentElement;
  const visible = (node: Element): boolean => {
    const rect = node.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return false;
    const style = getComputedStyle(node);
    return style.display !== 'none' && style.visibility !== 'hidden';
  };

  const tooWide = Array.from(document.querySelectorAll<HTMLElement>('body *'))
    .filter((node) => node.getBoundingClientRect().width > expectedWidth + 0.5)
    .map(
      (node) =>
        `${node.tagName.toLowerCase()}.${node.className || '-'}` +
        ` (${Math.round(node.getBoundingClientRect().width)}px)`,
    );

  const controls = Array.from(
    document.querySelectorAll<HTMLElement>(
      'a[href], button, textarea, input, select, [tabindex]:not([tabindex="-1"])',
    ),
  )
    .filter(visible)
    .map((node) => {
      const rect = node.getBoundingClientRect();
      return {
        what: `${node.tagName.toLowerCase()}.${node.className || node.id || '-'}`,
        width: Math.round(rect.width * 10) / 10,
        height: Math.round(rect.height * 10) / 10,
        fontSize: Number.parseFloat(getComputedStyle(node).fontSize),
      };
    });

  const scrollers = Array.from(document.querySelectorAll<HTMLElement>('body *'))
    .filter((node) => {
      const style = getComputedStyle(node);
      const scrollable = /(auto|scroll)/.test(`${style.overflowY}${style.overflowX}`);
      return scrollable && node.scrollHeight > node.clientHeight + 1;
    })
    .map((node) => `${node.tagName.toLowerCase()}.${node.className || '-'}`);

  const composerNode = document.querySelector('.composer');
  const composer = composerNode?.checkVisibility?.() === false ? null : composerNode;
  const composerRect = composer?.getBoundingClientRect() ?? null;

  return {
    expectedWidth,
    innerWidth: window.innerWidth,
    // The tell for the emulation quirk above: if this is false the layout
    // viewport has been stretched by overflowing content, and any check that
    // compares against innerWidth is measuring nothing.
    layoutViewportIntact: Math.abs(window.innerWidth - expectedWidth) <= 0.5,
    innerHeight: window.innerHeight,
    scrollWidth: doc.scrollWidth,
    scrollHeight: doc.scrollHeight,
    documentScrollTop: doc.scrollTop,
    // -1 rather than a non-null assertion: if the shell is missing entirely
    // that must surface as a failed height check, not a thrown script.
    appHeight: Math.round(document.querySelector('.app')?.getBoundingClientRect().height ?? -1),
    tooWide,
    controls,
    undersized: controls.filter((c) => c.width < minTarget || c.height < minTarget),
    // Every text field, not only the small ones — the check below reads
    // "all of these are ≥16px", so an empty list must not be a pass.
    textFields: controls.filter((c) => c.what.startsWith('textarea') || c.what.startsWith('input')),
    scrollers,
    composer:
      composerRect === null
        ? null
        : {
            top: Math.round(composerRect.top),
            bottom: Math.round(composerRect.bottom),
            withinViewport: composerRect.top >= -0.5 && composerRect.bottom <= window.innerHeight + 0.5,
          },
  };
}

type Geometry = ReturnType<typeof readGeometry>;

async function measure(page: Page, expectedWidth: number): Promise<Geometry> {
  return page.evaluate(readGeometry, { minTarget: MIN_TARGET, expectedWidth });
}

async function answer(page: Page, text: string): Promise<void> {
  const before = await page.locator('.transcript li').count();
  await page.fill('#composer-input', text);
  await page.press('#composer-input', 'Enter');
  await page.waitForFunction(
    (n) => document.querySelectorAll('.transcript li').length >= n + 2,
    before,
  );
}

/** One phone width: static geometry of the freshly loaded app. */
async function checkWidth(browser: Browser, width: number): Promise<void> {
  const context = await browser.newContext({
    viewport: { width, height: PORTRAIT_HEIGHT },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
    locale: 'ar-EG',
  });
  try {
    const page = await context.newPage();
    await page.goto(`${ORIGIN}/`, { waitUntil: 'load' });
    await page.waitForSelector('.transcript li');
    const g = await measure(page, width);

    log('');
    log(`--- ${width}×${PORTRAIT_HEIGHT} ---`);
    check(
      `${width}px · no horizontal overflow`,
      g.layoutViewportIntact && g.scrollWidth <= width && g.tooWide.length === 0,
      `scrollWidth=${g.scrollWidth} against the ${width}px viewport this context asked for` +
        ` (window.innerWidth reports ${g.innerWidth})` +
        (g.layoutViewportIntact
          ? ''
          : ' — THE LAYOUT VIEWPORT STRETCHED TO FIT OVERFLOWING CONTENT, which is what' +
            ' Chrome does on a phone; comparing against innerWidth here would compare two' +
            ' numbers that grew together and pass') +
        (g.tooWide.length > 0 ? ` over-wide: ${g.tooWide.join(', ')}` : ''),
    );
    check(
      `${width}px · the document itself does not scroll`,
      g.scrollHeight <= g.innerHeight + 1 && g.appHeight <= g.innerHeight + 1,
      `document scrollHeight=${g.scrollHeight}, .app height=${g.appHeight}, viewport=${g.innerHeight}` +
        ' — measured at full height, where the content fits either way; the keyboard cases' +
        ' below are where a broken height chain actually shows',
    );
    // Deliberately NOT phrased as "exactly one scroller": on a freshly loaded
    // app nothing has overflowed yet, and a check that reads as "one scroller,
    // the transcript" while observing zero scrollers is a pass carrying no
    // information. The one-and-only-one case is asserted in checkIntake, after
    // the transcript is longer than the screen.
    check(
      `${width}px · nothing scrolls except the transcript`,
      g.scrollers.every((what) => what.includes('stream')),
      g.scrollers.length === 0
        ? 'no region overflows at this width yet — see the multi-turn check below for the loaded case'
        : g.scrollers.join(', '),
    );
    check(
      `${width}px · every visible control is at least ${MIN_TARGET}×${MIN_TARGET}`,
      g.controls.length > 0 && g.undersized.length === 0,
      g.controls.length === 0
        ? 'no controls found at all — the selector matched nothing, so this proves nothing'
        : g.undersized.length === 0
          ? g.controls.map((c) => `${c.what} ${c.width}×${c.height}`).join('; ')
          : g.undersized.map((c) => `${c.what} ${c.width}×${c.height}`).join('; '),
    );
    check(
      `${width}px · composer font is at least ${MIN_INPUT_FONT_PX}px (no iOS focus-zoom)`,
      g.textFields.length > 0 && g.textFields.every((c) => c.fontSize >= MIN_INPUT_FONT_PX),
      g.textFields.length === 0
        ? 'no text fields found — nothing was measured'
        : g.textFields.map((c) => `${c.what} ${c.fontSize}px`).join('; '),
    );
    check(
      `${width}px · composer is fully on screen`,
      g.composer?.withinViewport === true,
      g.composer === null
        ? 'composer missing'
        : `top=${g.composer.top} bottom=${g.composer.bottom} viewport=${g.innerHeight}`,
    );
  } finally {
    await context.close();
  }
}

/** The keyboard cases — the reason this layout exists. */
async function checkKeyboard(browser: Browser): Promise<void> {
  log('');
  log('--- on-screen keyboard, 390px wide ---');

  // Path 1: interactive-widget=resizes-content. The browser shrinks the
  // layout viewport, so this is what Chrome/Android actually does.
  const context = await browser.newContext({
    viewport: { width: 390, height: PORTRAIT_HEIGHT },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
    locale: 'ar-EG',
  });
  try {
    const page = await context.newPage();
    await page.goto(`${ORIGIN}/`, { waitUntil: 'load' });
    await page.waitForSelector('.transcript li');
    for (const text of BENIGN_INTAKE) await answer(page, text);

    await page.setViewportSize({ width: 390, height: KEYBOARD_OPEN_HEIGHT });
    await page.locator('#composer-input').focus();
    await page.waitForFunction(
      (h) => Math.abs(document.body.getBoundingClientRect().height - h) < 2,
      KEYBOARD_OPEN_HEIGHT,
    );
    const g = await measure(page, 390);
    check(
      'layout-viewport path: composer stays above the keyboard',
      g.composer?.withinViewport === true && g.appHeight <= KEYBOARD_OPEN_HEIGHT + 1,
      `composer bottom=${g.composer?.bottom} .app height=${g.appHeight} visible viewport=${g.innerHeight}`,
    );
    const stream = await page.evaluate(() => {
      const node = document.querySelector('#stream')!;
      return {
        height: Math.round(node.getBoundingClientRect().height),
        fromBottom: Math.round(node.scrollHeight - node.scrollTop - node.clientHeight),
      };
    });
    check(
      'layout-viewport path: the transcript keeps a usable height',
      stream.height > 80,
      `stream height=${stream.height}px of a ${KEYBOARD_OPEN_HEIGHT}px viewport`,
    );
    // Halving the screen must not leave the question being answered scrolled
    // off the top — the shell re-pins the transcript when the viewport moves.
    check(
      'layout-viewport path: the newest message is still in view after the resize',
      stream.fromBottom <= 2,
      `${stream.fromBottom}px from the bottom of the stream after the viewport halved`,
    );
  } finally {
    await context.close();
  }

  // Path 2: window.visualViewport. iOS Safari ignores interactive-widget and
  // never shrinks the layout viewport, so src/ui/viewport.ts is the only
  // thing standing between the patient and a composer under the keyboard.
  // A real notch-and-keyboard iPhone cannot be emulated headlessly, so the
  // *code path* is driven directly with a substituted visual viewport.
  const vvContext = await browser.newContext({
    viewport: { width: 390, height: PORTRAIT_HEIGHT },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
    locale: 'ar-EG',
  });
  try {
    const page = await vvContext.newPage();
    await page.addInitScript(() => {
      const listeners: Array<() => void> = [];
      const fake = {
        height: window.innerHeight,
        scale: 1,
        addEventListener: (_type: string, listener: () => void) => listeners.push(listener),
        removeEventListener: () => undefined,
        fire: () => listeners.forEach((listener) => listener()),
      };
      Object.defineProperty(window, 'visualViewport', { value: fake, configurable: true });
      (window as unknown as { __fakeViewport: typeof fake }).__fakeViewport = fake;
    });
    await page.goto(`${ORIGIN}/`, { waitUntil: 'load' });
    await page.waitForSelector('.transcript li');

    const applied = await page.evaluate((height) => {
      const fake = (window as unknown as { __fakeViewport: { height: number; fire(): void } })
        .__fakeViewport;
      fake.height = height;
      fake.fire();
      return getComputedStyle(document.documentElement).getPropertyValue('--app-block-size').trim();
    }, KEYBOARD_OPEN_HEIGHT);

    const g = await measure(page, 390);
    check(
      'visual-viewport path (iOS): shell follows the visible height',
      applied === `${KEYBOARD_OPEN_HEIGHT}px` && g.appHeight <= KEYBOARD_OPEN_HEIGHT + 1,
      `--app-block-size=${applied || '(unset)'} .app height=${g.appHeight}` +
        ` (layout viewport still ${g.innerHeight}px, as on iOS)`,
    );
    check(
      'visual-viewport path (iOS): composer stays above the keyboard',
      g.composer !== null && g.composer.bottom <= KEYBOARD_OPEN_HEIGHT + 1,
      `composer bottom=${g.composer?.bottom} of a ${KEYBOARD_OPEN_HEIGHT}px visible area`,
    );

    // Pinch-zoom must not be mistaken for a keyboard.
    const released = await page.evaluate(() => {
      const fake = (
        window as unknown as { __fakeViewport: { height: number; scale: number; fire(): void } }
      ).__fakeViewport;
      fake.height = 300;
      fake.scale = 2.5;
      fake.fire();
      return getComputedStyle(document.documentElement).getPropertyValue('--app-block-size').trim();
    });
    check(
      'visual-viewport path: pinch-zoom releases the override',
      released === '',
      released === '' ? 'zoomed in → back to 100dvh' : `still forcing ${released}`,
    );
  } finally {
    await vvContext.close();
  }
}

/** A whole intake at 390px, re-measuring after every turn. */
async function checkIntake(browser: Browser): Promise<void> {
  log('');
  log('--- a real intake at 390×844, geometry re-checked every turn ---');
  const context = await browser.newContext({
    viewport: { width: 390, height: PORTRAIT_HEIGHT },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
    locale: 'ar-EG',
  });
  try {
    const page = await context.newPage();
    await page.goto(`${ORIGIN}/`, { waitUntil: 'load' });
    await page.waitForSelector('.transcript li');

    let worstOverflow = 0;
    let layoutIntact = true;
    let composerAlwaysVisible = true;
    let scrollers: string[] = [];
    for (const text of BENIGN_INTAKE) {
      await answer(page, text);
      const g = await measure(page, 390);
      worstOverflow = Math.max(worstOverflow, g.scrollWidth - 390, g.scrollHeight - g.innerHeight);
      layoutIntact &&= g.layoutViewportIntact;
      composerAlwaysVisible &&= g.composer?.withinViewport === true;
      scrollers = g.scrollers;
    }
    check(
      'the shell holds through a multi-turn intake',
      worstOverflow <= 1 && composerAlwaysVisible && layoutIntact,
      `worst document overflow across ${BENIGN_INTAKE.length} turns = ${worstOverflow}px` +
        ` (measured against the 390px viewport asked for, not window.innerWidth);` +
        ` layout viewport stayed 390px every turn = ${layoutIntact};` +
        ` composer on screen every turn = ${composerAlwaysVisible}`,
    );
    // By now the transcript is longer than the screen, so this is the case
    // the empty-transcript version of this check could not actually observe.
    check(
      'with a transcript that overflows, the stream is still the only scroller',
      scrollers.length === 1 && scrollers[0]!.includes('stream'),
      scrollers.length === 0 ? 'nothing scrolls — transcript did not overflow' : scrollers.join(', '),
    );
    const pinned = await page.evaluate(() => {
      const stream = document.querySelector('#stream')!;
      return stream.scrollHeight - stream.scrollTop - stream.clientHeight;
    });
    check(
      'the transcript stays pinned to the newest message',
      pinned <= 2,
      `${pinned}px from the bottom of the stream after the last answer`,
    );

    // Escalation: the composer closes and the summary must fit the phone.
    const alarm = await context.newPage();
    await alarm.goto(`${ORIGIN}/`, { waitUntil: 'load' });
    await alarm.waitForSelector('.transcript li');
    await answer(alarm, ESCALATING_COMPLAINT);
    await alarm.waitForSelector('#summary:not([hidden])');
    const g = await measure(alarm, 390);
    check(
      'escalated summary fits the phone with no overflow',
      g.layoutViewportIntact &&
        g.scrollWidth <= 390 &&
        g.tooWide.length === 0 &&
        g.scrollHeight <= g.innerHeight + 1,
      `scrollWidth=${g.scrollWidth}/${g.innerWidth}, document scrollHeight=${g.scrollHeight}/${g.innerHeight}` +
        (g.tooWide.length > 0 ? ` over-wide: ${g.tooWide.join(', ')}` : ''),
    );
    check(
      'summary actions are still thumb-sized after the composer closes',
      g.controls.length > 0 && g.undersized.length === 0,
      g.controls.length === 0
        ? 'no controls found at all — nothing was measured'
        : g.controls.map((c) => `${c.what} ${c.width}×${c.height}`).join('; '),
    );
    // The summary is the whole point of the intake; ending up with it two
    // clipped lines into the bottom of the screen would be a silent failure.
    const summaryView = await alarm.evaluate(() => {
      const heading = document.querySelector('#summary-heading')!.getBoundingClientRect();
      const flags = document.querySelector('.summary-flags')?.getBoundingClientRect() ?? null;
      return {
        headingTop: Math.round(heading.top),
        headingVisible: heading.top >= 0 && heading.bottom <= window.innerHeight,
        flagsVisible: flags !== null && flags.top >= 0 && flags.bottom <= window.innerHeight,
        viewport: window.innerHeight,
      };
    });
    // A heading's English label is one unit ("Red flags", "Symptom intake
    // summary"). Wrapped, the heading ends on a stranded word — the filmstrip
    // showed "… · Red" / "flags". And no label, heading or list item, may
    // spill out of its own box: forcing every label onto one line pushed
    // "Severe difficulty breathing [emergency]" off the screen, and the
    // page-level overflow check above did not see it.
    const labelGeometry = async (): Promise<{ lines: string[]; spills: string[] }> =>
      alarm.evaluate(() => {
        const lines: string[] = [];
        const spills: string[] = [];
        for (const label of document.querySelectorAll<HTMLElement>('#summary .en-label')) {
          const box = label.parentElement!.getBoundingClientRect();
          const rects = [...label.getClientRects()];
          if (label.parentElement!.matches('h2, h3')) {
            // Lines of the text itself: an inline-block reports one client
            // rect however many lines it holds, so count the text's own.
            const range = document.createRange();
            range.selectNodeContents(label);
            const tops = new Set([...range.getClientRects()].map((rect) => Math.round(rect.top)));
            lines.push(`${label.textContent}=${tops.size}`);
          }
          if (rects.some((rect) => rect.left < box.left - 0.5 || rect.right > box.right + 0.5)) {
            spills.push(label.textContent ?? '');
          }
        }
        return { lines, spills };
      });
    const at390 = await labelGeometry();
    await alarm.setViewportSize({ width: 320, height: PORTRAIT_HEIGHT });
    const at320 = await labelGeometry();
    await alarm.setViewportSize({ width: 390, height: PORTRAIT_HEIGHT });
    check(
      'English summary heading labels are never split (390px and 320px)',
      at390.lines.length === 2 && [...at390.lines, ...at320.lines].every((entry) => entry.endsWith('=1')),
      at390.lines.length !== 2
        ? `found ${at390.lines.length} heading labels — expected the summary and red-flag headings`
        : `lines per label · 390px: ${at390.lines.join(', ')} · 320px: ${at320.lines.join(', ')}`,
    );
    check(
      'no English summary label spills out of its own box (390px and 320px)',
      at390.spills.length === 0 && at320.spills.length === 0,
      at390.spills.length + at320.spills.length === 0
        ? 'every label inside its heading or list item at both widths'
        : `390px: ${at390.spills.join(' | ') || 'none'} · 320px: ${at320.spills.join(' | ') || 'none'}`,
    );
    check(
      'the summary lands in view, with the red flag on the first screen',
      summaryView.headingVisible && summaryView.flagsVisible,
      `heading top=${summaryView.headingTop} of ${summaryView.viewport}px;` +
        ` red-flag block fully visible = ${summaryView.flagsVisible}`,
    );
  } finally {
    await context.close();
  }
}

/**
 * Declaration-level checks. A notch cannot be emulated in headless Chromium,
 * so these verify that the app *asks* for the right behaviour rather than
 * claiming the behaviour was observed. Stated as such in the output.
 */
async function checkDeclarations(): Promise<void> {
  log('');
  log('--- declarations (not observable headlessly — reported, not claimed as tested) ---');
  const html = await readFile(resolve(ROOT, 'dist/index.html'), 'utf8');
  const viewport = /<meta[^>]*name="viewport"[^>]*content="([^"]+)"/.exec(html)?.[1] ?? '';
  check(
    'viewport opts into the notch and keyboard-aware layout',
    viewport.includes('viewport-fit=cover') && viewport.includes('interactive-widget=resizes-content'),
    viewport || '(no viewport meta found)',
  );
  // The absence of a viewport meta must not pass this: '' contains no
  // maximum-scale either, and "does not block pinch-zoom" would then be true
  // of a page that is not responsive at all.
  const blocksZoom = /maximum-scale|user-scalable\s*=\s*no/.exec(viewport);
  check(
    'viewport does not block pinch-zoom',
    viewport !== '' && blocksZoom === null,
    viewport === ''
      ? '(no viewport meta found — nothing was measured)'
      : `no maximum-scale / user-scalable=no in: ${viewport}`,
  );

  // Every emitted stylesheet, not just the first: a multi-chunk build would
  // otherwise be judged on whichever file the regex happened to hit.
  const cssNames = [...new Set([...html.matchAll(/assets\/[\w-]+\.css/g)].map((match) => match[0]))];
  const css = (
    await Promise.all(cssNames.map((name) => readFile(resolve(ROOT, 'dist', name), 'utf8')))
  ).join('\n');
  const insets = [...css.matchAll(/env\(safe-area-inset-(\w+)\)/g)].map((match) => match[1]);
  // "declares", not "consumes": this reads the shipped CSS for the four
  // env() references. It cannot show they take effect — that needs a cutout,
  // which headless Chromium does not have.
  check(
    'safe-area insets are declared on all four edges',
    cssNames.length > 0 && ['top', 'bottom', 'left', 'right'].every((edge) => insets.includes(edge)),
    cssNames.length === 0
      ? '(no stylesheet found in dist/index.html — nothing was read)'
      : `env(safe-area-inset-…) referenced for: ${[...new Set(insets)].sort().join(', ') || 'none'}` +
        ` across ${cssNames.length} stylesheet(s)`,
  );
}

async function main(): Promise<void> {
  // Built here rather than assumed on disk: dist/ is gitignored, so otherwise
  // "the built app" means whatever build happened to be sitting there, and a
  // stale receipt would be indistinguishable from a fresh one.
  // A child process running the real CLI, not vite's `build()` API: called
  // in-process from vite-node it inherits NODE_ENV=development and silently
  // tree-shakes `if (import.meta.env.PROD)` branches out of the bundle. See
  // the note in pwa-check.ts.
  log('--- build ---');
  await execFileAsync(process.execPath, [resolve(ROOT, 'node_modules/vite/bin/vite.js'), 'build'], {
    cwd: ROOT,
    env: { ...process.env, NODE_ENV: 'production' },
  });
  const swVersion =
    /const VERSION = ['"]([^'"]+)['"]/.exec(await readFile(resolve(ROOT, 'dist/sw.js'), 'utf8'))?.[1] ??
    '(unknown)';
  log(`built this run — build fingerprint ${swVersion}`);

  const server = await preview({ root: ROOT, preview: { port: PORT, strictPort: true } });
  const browser = await chromium.launch({
    ...(process.env['SANAD_CHROMIUM'] !== undefined
      ? { executablePath: process.env['SANAD_CHROMIUM'] }
      : {}),
  });

  try {
    log('');
    log(`sanad phone-layout check — ${ORIGIN} (built app, Chromium ${browser.version()})`);
    log(`targets ≥ ${MIN_TARGET}px · input font ≥ ${MIN_INPUT_FONT_PX}px · widths ${WIDTHS.join(', ')}`);

    for (const width of WIDTHS) await checkWidth(browser, width);
    await checkKeyboard(browser);
    await checkIntake(browser);
    await checkDeclarations();
  } catch (error) {
    // Without this the receipt was overwritten from `finally` with a
    // truncated all-PASS transcript and no verdict line at all.
    failures += 1;
    log('');
    log('FAIL  the run itself threw — everything after this point is unmeasured');
    log(`        ${String(error).split('\n').slice(0, 3).join(' ')}`);
  } finally {
    log('');
    log(failures === 0 ? 'ALL CHECKS PASSED' : `${failures} CHECK(S) FAILED`);
    await browser.close();
    await server.httpServer.close();
    await writeFile(OUT_FILE, `${lines.join('\n')}\n`, 'utf8');
    console.log(`\nTranscript written to ${OUT_FILE}`);
  }

  if (failures > 0) process.exitCode = 1;
}

await main();
