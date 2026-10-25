/**
 * Do the checks have teeth? — `npm run mutation:check`.
 *
 * `pwa:check`, `phone:check` and `lighthouse` are the evidence behind every
 * claim this repo makes about being a phone app. An independent review found that the one
 * they leant on hardest could not fail: Chromium 151 returns `[]` from
 * `Page.getInstallabilityErrors` for a blank page with no manifest, no service
 * worker and no icons, so `PASS Chrome reports zero installability errors` was
 * printed identically for the app and for an empty document. Two more passed
 * on an empty set, because `[].every(...)` is `true`.
 *
 * Those were found by reading. Reading is how they got written in the first
 * place. This script is the version that does not depend on my judgement:
 *
 *   for each way of deliberately breaking the app,
 *     build and run the real check script against the broken app,
 *     and require that a *named* check goes from PASS to FAIL.
 *
 * A mutation whose check stays green is a check that was not measuring what
 * its label says. That is the whole test — and it is why the receipt lists
 * the mutation, the exact edit, and the label it was required to turn red,
 * rather than a count of passes.
 *
 * Three things this deliberately does NOT claim:
 *
 *   · It is not a proof that the checks catch *every* breakage — only that
 *     each listed probe discriminates against at least one concrete break.
 *     A check can have teeth and still miss a case; see the coverage note at
 *     the bottom of the receipt for what is not exercised here.
 *   · Collateral failures are reported but not required. Cutting the service
 *     worker's shell cache also breaks the offline intake, and pretending
 *     each mutation isolates one line would be false.
 *   · It says nothing about `walkthrough.ts`, whose output is a video; that
 *     script's checks read the live DOM and are listed as unexercised.
 *
 * Every source file is restored from an in-memory snapshot in a `finally`,
 * and the run ends by re-reading each one and asserting the bytes match — a
 * mutation harness that leaves the tree mutated would be the worst possible
 * bug to have here. Every receipt a mutant run could overwrite is snapshotted
 * and restored too (PROTECTED_RECEIPTS), so no committed receipt in this repo
 * was written by a deliberately broken build.
 *
 * Takes 3–20 minutes (2 m 23 s on a warm machine, 19 min on a cold one): every run builds and drives a real browser, and the
 * lighthouse mutation fetches Lighthouse over the network.
 */

import { spawn } from 'node:child_process';
import { deflateSync } from 'node:zlib';
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT_FILE = resolve(ROOT, 'docs/mutation-check.txt');

/** Receipts a mutant run would otherwise overwrite with failing output. */
const PROTECTED_RECEIPTS = [
  'docs/pwa-check.txt',
  'docs/phone-check.txt',
  'docs/lighthouse.txt',
  'docs/lighthouse-report.json',
];

/** A run that hangs must fail visibly rather than stall the harness. */
const RUN_TIMEOUT_MS = 8 * 60 * 1000;

type CheckScript = 'pwa:check' | 'phone:check' | 'lighthouse';

interface Mutation {
  /** What is broken, in the terms a reader cares about. */
  what: string;
  file: string;
  /** Exact substring, required to occur exactly once. */
  find?: string;
  replace?: string;
  /** Replace the file wholesale with a fully transparent PNG of this size. */
  transparentPng?: number;
  script: CheckScript;
  /** Substring of the check label that must flip PASS → FAIL. */
  expect: string;
}

/*
 * The battery. Each entry breaks exactly one property the app claims, and
 * names the check that is supposed to notice. Where a mutation is the literal
 * historical bug, the comment says so — those are the ones worth most.
 */
const MUTATIONS: Mutation[] = [
  {
    what: 'the manifest no longer asks for portrait',
    file: 'public/manifest.webmanifest',
    find: '"orientation": "portrait"',
    replace: '"orientation": "any"',
    script: 'pwa:check',
    expect: 'the manifest meets every installability requirement',
  },
  {
    what: 'the manifest asks to open in a browser tab, not standalone',
    file: 'public/manifest.webmanifest',
    find: '"display": "standalone"',
    replace: '"display": "browser"',
    script: 'pwa:check',
    expect: 'the manifest meets every installability requirement',
  },
  {
    // The exact artifact that satisfied every icon check this repo had in an
    // earlier version: right filename, right dimensions, no image in it.
    what: 'the 512px icon is a fully transparent PNG of the correct size',
    file: 'public/icons/icon-512.png',
    transparentPng: 512,
    script: 'pwa:check',
    expect: 'every declared icon downloads and decodes to a non-blank image',
  },
  {
    what: 'the worker silently precaches one file fewer than it was told to',
    file: 'src/pwa/sw.js',
    find: 'await cache.addAll(PRECACHE.map((path) => new Request(path, { cache: \'reload\' })));',
    replace:
      'await cache.addAll(PRECACHE.slice(0, -1).map((path) => new Request(path, { cache: \'reload\' })));',
    script: 'pwa:check',
    // Deliberately NOT "all N precached assets are in the cache". That check
    // reads the cache after the app has loaded, and the worker's runtime
    // handler stores whatever the page fetched on its way past — so it stayed
    // green under this exact mutation. The isolated install-time check added
    // in response is the one that owns this property.
    expect: 'install() precaches all',
  },
  {
    what: 'the build stops precaching the icons at all',
    file: 'plugins/pwa.ts',
    find: 'const PRECACHE_EXCLUDE = [/\\.map$/, /^sw\\.js$/];',
    replace: 'const PRECACHE_EXCLUDE = [/\\.map$/, /^sw\\.js$/, /^icons\\//];',
    script: 'pwa:check',
    expect: 'every file that shipped is precached',
  },
  {
    what: 'the shell is never served from cache, so a reload needs the network',
    file: 'src/pwa/sw.js',
    find: '  if (cached !== undefined) {\n    // Fire-and-forget',
    replace: '  if (cached !== undefined && false) {\n    // Fire-and-forget',
    script: 'pwa:check',
    expect: 'reloads and boots with the network off',
  },
  {
    // Aimed at the control rather than at a claim: if this stays green, every
    // offline PASS below it could have been measured against a live server.
    what: "the worker answers 200 instead of 504 when it cannot reach the network",
    file: 'src/pwa/sw.js',
    find: "return new Response('', { status: 504, statusText: 'Offline' });",
    replace: "return new Response('', { status: 200, statusText: 'Offline' });",
    script: 'pwa:check',
    expect: 'control: a URL that is not precached fails with the network off',
  },
  {
    what: 'the app never registers a service worker',
    file: 'src/main.ts',
    find: 'if (import.meta.env.PROD) void registerServiceWorker();',
    replace: 'if (false as boolean) void registerServiceWorker();',
    script: 'pwa:check',
    expect: 'service worker activates',
  },
  {
    // The measured size of this control before the phone redesign was 151×39.
    what: 'the theme toggle drops below the 44px tap minimum',
    file: 'src/ui/styles.css',
    find: '  inline-size: var(--tap);\n  block-size: var(--tap);\n  padding: 0;',
    replace: '  inline-size: 30px;\n  block-size: 30px;\n  padding: 0;',
    script: 'phone:check',
    expect: 'every visible control is at least 44',
  },
  {
    what: 'the composer font drops below 16px, so iOS zooms on focus',
    file: 'src/ui/styles.css',
    find: '  font-family: var(--font-ar);\n  font-size: 1rem;\n  line-height: 1.4;',
    replace: '  font-family: var(--font-ar);\n  font-size: 0.75rem;\n  line-height: 1.4;',
    script: 'phone:check',
    expect: 'composer font is at least 16px',
  },
  {
    what: 'the composer is given a desktop minimum width',
    file: 'src/ui/styles.css',
    find: '.composer textarea {\n  flex: 1;',
    replace: '.composer textarea {\n  flex: 1;\n  min-inline-size: 900px;',
    script: 'phone:check',
    expect: 'no horizontal overflow',
  },
  {
    // The literal bug the phone redesign fixed: one missing link and `block-size: 100%` degrades
    // to `auto` all the way down, so the "fixed-height" shell is 897px tall.
    what: 'the height chain is broken at #app, as it was before the phone redesign',
    file: 'src/ui/styles.css',
    find: '#app {\n  block-size: 100%;\n}',
    replace: '#app {\n  block-size: auto;\n}',
    script: 'phone:check',
    // Not "the document itself does not scroll": that is measured at 844px,
    // where the content fits whether or not the height chain is intact, so it
    // stayed green here. The broken chain shows when the viewport shrinks —
    // which is the case the layout exists for, and which six checks caught.
    expect: 'layout-viewport path: composer stays above the keyboard',
  },
  {
    what: 'the English summary heading labels are allowed to wrap again',
    file: 'src/ui/styles.css',
    find: ':is(h2, h3) > .en-label {\n  display: inline-block;\n}',
    replace: ':is(h2, h3) > .en-label {\n}',
    script: 'phone:check',
    expect: 'English summary heading labels are never split',
  },
  {
    what: 'the viewport meta stops opting into keyboard-aware layout',
    file: 'index.html',
    find: ', interactive-widget=resizes-content',
    replace: '',
    script: 'phone:check',
    expect: 'viewport opts into the notch and keyboard-aware layout',
  },
  {
    what: 'the left safe-area inset is dropped',
    file: 'src/ui/styles.css',
    find: '  padding-left: env(safe-area-inset-left);',
    replace: '  padding-left: 0;',
    script: 'phone:check',
    expect: 'safe-area insets are declared on all four edges',
  },
  {
    // Aimed at scripts/lighthouse.ts, which in an earlier version asserted nothing at
    // all: it printed whatever Lighthouse returned and exited 0. Removing the
    // lang attribute fails the html-has-lang audit, which drops accessibility
    // below its committed floor of 100 — so this mutation is the proof that
    // the floors are load-bearing rather than decorative.
    what: 'the document loses its lang attribute, failing an accessibility audit',
    file: 'index.html',
    find: '<html lang="ar" dir="rtl" data-theme="light">',
    replace: '<html dir="rtl" data-theme="light">',
    script: 'lighthouse',
    expect: 'no category scored below its floor',
  },
  {
    // src/ui/viewport.ts is the only thing standing between an iOS patient
    // and a composer under the keyboard, and it cannot be tested on hardware
    // here — so it had better be the case that breaking it is noticed.
    what: 'the visual-viewport sizer never publishes a height (iOS keyboard path)',
    file: 'src/ui/viewport.ts',
    find: 'const zoomed = (viewport.scale ?? 1) > MAX_UNZOOMED_SCALE;',
    replace: 'const zoomed = true;',
    script: 'phone:check',
    expect: 'visual-viewport path (iOS): shell follows the visible height',
  },
];

/** Checks whose discriminating power this harness does NOT establish. */
const NOT_EXERCISED = [
  'walkthrough.ts entirely — its subjects are a video file and the live DOM at',
  '  the moment of recording; nothing here drives it.',
  'lighthouse.ts — it reports upstream scores rather than asserting thresholds.',
  'pwa:check "cold start in a new tab works offline" — no mutation isolates it',
  '  from the reload check above it; both flip together under mutation 6.',
  'phone:check "the transcript stays pinned to the newest message" and',
  '  "the summary lands in view, with the red flag on the first screen".',
  'The negative-control lines inside pwa:check that are *expected* to pass',
  '  (a bare page has no manifest, no worker) — those assert an absence, and',
  '  a mutation to this app cannot make a third-party blank page installable.',
];

const lines: string[] = [];
let failures = 0;

function log(message = ''): void {
  lines.push(message);
  console.log(message);
}

function check(label: string, ok: boolean, detail: string): void {
  if (!ok) failures += 1;
  log(`${ok ? 'PASS' : 'FAIL'}  ${label}\n        ${detail}`);
}

// ---------------------------------------------------------------------------

/** CRC-32, for PNG chunks. */
function crc32(buffer: Buffer): number {
  let crc = ~0;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (0xed_b8_83_20 & -(crc & 1));
  }
  return ~crc >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

/**
 * A valid, fully transparent RGBA PNG. Written by hand rather than shelled
 * out to a converter so the mutation is exactly reproducible: correct
 * signature, correct IHDR, every pixel alpha 0.
 */
function transparentPng(size: number): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // colour type: RGBA
  // 10..12: deflate / adaptive filtering / no interlace, all zero already.

  // One filter byte (0 = None) per row, then size*4 zero bytes of RGBA.
  const raw = Buffer.alloc(size * (1 + size * 4));

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

// ---------------------------------------------------------------------------

interface RunResult {
  code: number | null;
  output: string;
  verdicts: Map<string, 'PASS' | 'FAIL'>;
}

/** Runs a check script to completion and parses its PASS/FAIL lines. */
function runCheck(script: CheckScript): Promise<RunResult> {
  return new Promise((done) => {
    const child = spawn('npm', ['run', '--silent', script], {
      cwd: ROOT,
      env: { ...process.env, FORCE_COLOR: '0' },
    });
    let output = '';
    child.stdout.on('data', (chunk: Buffer) => (output += chunk.toString()));
    child.stderr.on('data', (chunk: Buffer) => (output += chunk.toString()));

    const timer = setTimeout(() => {
      output += `\n[mutation-check] killed after ${RUN_TIMEOUT_MS / 1000}s — the run hung\n`;
      child.kill('SIGKILL');
    }, RUN_TIMEOUT_MS);

    child.on('close', (code) => {
      clearTimeout(timer);
      const verdicts = new Map<string, 'PASS' | 'FAIL'>();
      for (const match of output.matchAll(/^(PASS|FAIL) {2}(.+)$/gm)) {
        verdicts.set(match[2]!.trim(), match[1] as 'PASS' | 'FAIL');
      }
      done({ code, output, verdicts });
    });
  });
}

/** The single verdict whose label contains `needle`, or a diagnosis of why not. */
function verdictFor(
  result: RunResult,
  needle: string,
): { label: string; verdict: 'PASS' | 'FAIL' } | { label: null; why: string } {
  const hits = [...result.verdicts.entries()].filter(([label]) => label.includes(needle));
  if (hits.length === 0) return { label: null, why: `no check label contains ${JSON.stringify(needle)}` };
  // Several widths emit the same check; they must agree for it to be one fact.
  const verdicts = new Set(hits.map(([, verdict]) => verdict));
  if (verdicts.size > 1) {
    return {
      label: hits[0]![0],
      verdict: 'FAIL',
    };
  }
  return { label: hits.length === 1 ? hits[0]![0] : `${hits[0]![0]} (×${hits.length})`, verdict: hits[0]![1] };
}

// ---------------------------------------------------------------------------

async function main(): Promise<void> {
  // `npm run mutation:check -- <substring>` runs the matching mutations only.
  // Diagnosing one survived mutation otherwise costs a full 15-minute battery.
  // The filtered receipt says so at the top, so a partial run cannot be
  // mistaken for the full one.
  const filters = process.argv.slice(2).filter((argument) => !argument.startsWith('-'));
  const selected =
    filters.length === 0
      ? MUTATIONS
      : MUTATIONS.filter((mutation) => filters.some((filter) => mutation.what.includes(filter)));

  const snapshots = new Map<string, Buffer>();
  const targets = [...new Set(selected.map((mutation) => mutation.file))];

  for (const file of [...targets, ...PROTECTED_RECEIPTS]) {
    snapshots.set(file, await readFile(resolve(ROOT, file)));
  }

  const restore = async (): Promise<void> => {
    for (const [file, bytes] of snapshots) await writeFile(resolve(ROOT, file), bytes);
  };

  log('sanad mutation check — do the check scripts actually discriminate?');
  if (selected.length !== MUTATIONS.length) {
    log('');
    log(`PARTIAL RUN — ${selected.length} of ${MUTATIONS.length} mutations, selected by` +
      ` ${JSON.stringify(filters)}. This is a diagnostic pass, not the battery.`);
  }
  log('');
  log('Method: break the app in one specific way, run the real check script');
  log('against the broken build, and require a *named* check to go PASS → FAIL.');
  log('A mutation that leaves every check green is a check that was measuring');
  log('nothing. Every source file is restored afterwards and verified byte for');
  log('byte; docs/pwa-check.txt and docs/phone-check.txt are restored too, so');
  log('no receipt here was written by a deliberately broken build.');

  try {
    // ---- baselines --------------------------------------------------------
    // Everything below is a claim about a *change* in verdict, so the
    // unmutated verdict has to be established first rather than assumed.
    log('');
    log('--- baseline: the unmutated app ---');
    const baseline = new Map<CheckScript, RunResult>();
    const needed = [...new Set(selected.map((mutation) => mutation.script))];
    for (const script of needed) {
      const result = await runCheck(script);
      baseline.set(script, result);
      const failed = [...result.verdicts.values()].filter((v) => v === 'FAIL').length;
      check(
        `${script} is green before any mutation`,
        result.code === 0 && failed === 0 && result.verdicts.size > 0,
        `exit=${result.code}, ${result.verdicts.size} checks parsed, ${failed} failing`,
      );
    }

    // ---- the battery ------------------------------------------------------
    for (const [index, mutation] of selected.entries()) {
      const number = `${index + 1}/${selected.length}`;
      const original = snapshots.get(mutation.file)!;

      log('');
      log(`--- mutation ${number}: ${mutation.what} ---`);
      log(`    ${mutation.file} · ${mutation.script} · must turn red: "${mutation.expect}"`);

      // The baseline verdict for this exact label. A mutation "turning a check
      // red" means nothing if the check was already red, or absent.
      const before = verdictFor(baseline.get(mutation.script)!, mutation.expect);
      if (before.label === null || before.verdict !== 'PASS') {
        check(
          `${mutation.what}`,
          false,
          before.label === null
            ? `cannot test: ${before.why} — the label may have been renamed`
            : `cannot test: "${before.label}" was already ${before.verdict} in the baseline`,
        );
        continue;
      }

      // Apply.
      let applied: Buffer;
      if (mutation.transparentPng !== undefined) {
        applied = transparentPng(mutation.transparentPng);
        log(
          `    edit: replaced with a ${mutation.transparentPng}×${mutation.transparentPng}` +
            ` RGBA PNG, every pixel alpha 0 (${applied.length} bytes)`,
        );
      } else {
        const text = original.toString('utf8');
        const occurrences = text.split(mutation.find!).length - 1;
        if (occurrences !== 1) {
          check(
            `${mutation.what}`,
            false,
            `cannot test: the anchor occurs ${occurrences} times in ${mutation.file}` +
              ' — it must occur exactly once, or the mutation is not the one described',
          );
          continue;
        }
        applied = Buffer.from(text.replace(mutation.find!, mutation.replace!), 'utf8');
        log(`    edit: ${JSON.stringify(mutation.find)} → ${JSON.stringify(mutation.replace)}`);
      }

      let result: RunResult;
      try {
        await writeFile(resolve(ROOT, mutation.file), applied);
        result = await runCheck(mutation.script);
      } finally {
        await writeFile(resolve(ROOT, mutation.file), original);
      }

      const after = verdictFor(result, mutation.expect);
      const caught = after.label !== null && after.verdict === 'FAIL';
      const collateral = [...result.verdicts.entries()].filter(
        ([label, verdict]) => verdict === 'FAIL' && !label.includes(mutation.expect),
      );

      check(
        mutation.what,
        caught && result.code !== 0,
        caught
          ? `"${after.label}" went PASS → FAIL, run exited ${result.code}` +
            (collateral.length > 0
              ? `; ${collateral.length} other check(s) also failed: ${collateral
                  .map(([label]) => label)
                  .join(' / ')}`
              : '; no other check was affected')
          : after.label === null
            ? `the check did not run at all under this mutation (${after.why}); exit=${result.code}` +
              ' — an absent check is not a passing one, but it is not evidence either'
            : `"${after.label}" STAYED GREEN under a break it is supposed to catch` +
              ` (exit=${result.code}). This check does not measure what its label says.`,
      );

      // A survived mutation is the finding this harness exists to produce, so
      // it comes with the evidence rather than requiring the run be repeated
      // by hand: what the mutant build actually reported, in full.
      if (!caught) {
        log('        what the mutant run reported:');
        for (const [label, verdict] of result.verdicts) log(`          ${verdict}  ${label}`);
        const detail = result.output
          .split('\n')
          .filter((line) => line.includes(mutation.expect))
          .slice(0, 4);
        for (const line of detail) log(`          > ${line.trim()}`);
      }
    }
  } catch (error) {
    failures += 1;
    log('');
    log('FAIL  the harness itself threw — everything after this point is unmeasured');
    log(`        ${String(error).split('\n').slice(0, 3).join(' ')}`);
  } finally {
    await restore();
  }

  // ---- the tree is exactly as it was -------------------------------------
  // Non-negotiable: a harness that edits source and leaves it edited would be
  // strictly worse than no harness. Verified by re-reading, not by assuming
  // the writes above succeeded.
  log('');
  log('--- the working tree afterwards ---');
  const dirty: string[] = [];
  for (const [file, bytes] of snapshots) {
    if (!(await readFile(resolve(ROOT, file))).equals(bytes)) dirty.push(file);
  }
  check(
    'every file this harness touched is byte-identical to how it started',
    dirty.length === 0,
    dirty.length === 0
      ? `${snapshots.size} files re-read and compared: ${targets.length} mutated and restored,` +
        ` ${PROTECTED_RECEIPTS.length} receipts protected from mutant output`
      : `STILL MODIFIED: ${dirty.join(', ')} — restore these by hand before committing`,
  );

  log('');
  log('--- what this run does NOT establish ---');
  for (const note of NOT_EXERCISED) log(`  · ${note}`);
  log('  A probe with teeth can still miss a case this battery does not contain.');
  log('  "Each of these checks can come back red" is the whole claim.');

  log('');
  log(failures === 0 ? 'ALL CHECKS PASSED' : `${failures} CHECK(S) FAILED`);
  await writeFile(OUT_FILE, `${lines.join('\n')}\n`, 'utf8');
  console.log(`\nTranscript written to ${OUT_FILE}`);
  if (failures > 0) process.exitCode = 1;
}

await main();
