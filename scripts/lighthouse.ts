/**
 * Lighthouse receipt — `npm run lighthouse`.
 *
 * This file exists because `docs/lighthouse.txt` used to be prose: scores
 * typed into a text file by hand, with no script that produced them and no
 * report anywhere in the repo to check them against. In a repo whose argument
 * is that receipts are generated, that was the one receipt that was not.
 *
 * It then spent three runs being a *log* rather than a check. It printed
 * whatever Lighthouse returned and exited 0: accessibility could have gone
 * 100 → 40 and this script would have written the number down, said nothing,
 * and succeeded, while the README quoted "100 / 100 / 100 / 91" next to it.
 * That is the same defect as the hollow installability probe (see pwa-check.ts) in a
 * different costume — a receipt that cannot come back red. So every number
 * here is now gated on a committed floor (SCORE_FLOORS), every category in
 * the report must have one, and the run exits non-zero when one is breached.
 *
 * The floors are regression gates, not aspirations: they sit at or just below
 * what the app measures today, and the receipt prints measured-vs-floor so the
 * headroom is visible rather than implied.
 *
 * Lighthouse is deliberately NOT a devDependency — it is a very large tree for
 * one occasional check — so it is fetched by `npx` at a pinned version, and
 * whatever version actually ran is read back out of the report rather than
 * assumed.
 *
 * The hermetic-run discipline here is not ceremony. An earlier hand-run of
 * this check silently reported another project's numbers: the port was already
 * taken, Chrome never launched, and a stale report left in /tmp by an
 * unrelated run was read instead. So this script asserts the port is free
 * before binding, asserts the preview server is serving *this* app, writes the
 * report inside the repo, and checks `requestedUrl` in the finished report is
 * the URL it asked for. Any of those failing exits non-zero.
 *
 * Outputs:
 *   docs/lighthouse.txt          — the human-readable receipt
 *   docs/lighthouse-report.json  — scores plus every audit's id/title/score,
 *                                  trimmed out of the full report (which is
 *                                  megabytes of screenshots and traces)
 */

import { execFile } from 'node:child_process';
import { createConnection } from 'node:net';
import { readFile, writeFile, rm } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { preview } from 'vite';

const execFileAsync = promisify(execFile);

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT_FILE = resolve(ROOT, 'docs/lighthouse.txt');
const REPORT_FILE = resolve(ROOT, 'docs/lighthouse-report.json');
const RAW_REPORT = resolve(ROOT, 'docs/.lighthouse-raw.json');
const PORT = 5197;
const ORIGIN = `http://localhost:${PORT}`;
const LIGHTHOUSE = 'lighthouse@13.4.1';

/**
 * Regression floors, one per category Lighthouse reports. A category the
 * report contains and this map does not is a FAIL, not a silent pass — an
 * unasserted score is exactly how this script came to have no teeth.
 *
 * Set at or just under today's measurements (100/100/100/91/67), so a breach
 * means something changed rather than that the bar was set optimistically.
 * accessibility is pinned at 100 deliberately: it is the category that has
 * caught real defects here twice (orphaned `listitem`s in the transcript, and
 * undersized tap targets), and this app has no excuse for less.
 */
const SCORE_FLOORS: Record<string, number> = {
  performance: 90,
  accessibility: 100,
  'best-practices': 100,
  seo: 90,
  'agentic-browsing': 60,
};

/**
 * Binary audits this app scores 0 on for a reason that is not an app defect,
 * each with the reason. Anything else scoring 0 fails the run — previously
 * the receipt appended a paragraph explaining robots-txt and llms-txt away
 * *unconditionally*, so a genuine new failure would have been printed under a
 * sentence calling it benign.
 */
const ACCEPTED_ZEROS: Record<string, string> = {
  'robots-txt':
    'there is no robots.txt, and vite preview answers unknown paths with index.html ' +
    'rather than 404, so Lighthouse parses "<!doctype html>" as a robots directive. ' +
    'A static host returning a real 404 passes. Adding a file purely to move the ' +
    'number would be scoring the metric, not the app.',
  'llms-txt':
    'there is no llms.txt. It is a machine-readable-affordance convention for sites ' +
    'that want agents to transact with them; a single-screen offline clinical intake ' +
    'demo is not that.',
};

/** Audits worth naming in the receipt, whatever they score. */
const AUDITS_OF_INTEREST = [
  'target-size',
  'color-contrast',
  'button-name',
  'list',
  'listitem',
  'aria-allowed-role',
  'html-has-lang',
  'meta-viewport',
];

interface Report {
  lighthouseVersion: string;
  requestedUrl: string;
  finalDisplayedUrl: string;
  environment: { hostUserAgent: string };
  configSettings: { formFactor: string; screenEmulation: Record<string, unknown> };
  categories: Record<string, { title: string; score: number | null }>;
  audits: Record<string, { id: string; title: string; score: number | null; scoreDisplayMode: string }>;
}

/** Refuses to bind a port something else already answers on. */
async function assertPortFree(port: number): Promise<void> {
  await new Promise<void>((done, fail) => {
    const socket = createConnection({ port, host: 'localhost' })
      .on('connect', () => {
        socket.destroy();
        fail(new Error(`port ${port} is already served by something else — refusing to run`));
      })
      .on('error', () => done());
    socket.setTimeout(2000, () => {
      socket.destroy();
      done();
    });
  });
}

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

async function main(): Promise<void> {
  console.log('--- build ---');
  await execFileAsync(process.execPath, [resolve(ROOT, 'node_modules/vite/bin/vite.js'), 'build'], {
    cwd: ROOT,
    env: { ...process.env, NODE_ENV: 'production' },
    timeout: 5 * 60 * 1000,
  });
  const swVersion =
    /const VERSION = ['"]([^'"]+)['"]/.exec(await readFile(resolve(ROOT, 'dist/sw.js'), 'utf8'))?.[1] ??
    '(unknown)';

  await assertPortFree(PORT);
  const server = await preview({ root: ROOT, preview: { port: PORT, strictPort: true } });

  try {
    // Assert we are about to measure this app, not whatever else is up.
    // Bounded: a server that accepts the connection and never answers used to
    // hang here forever rather than fail.
    const probe = await fetch(`${ORIGIN}/`, { signal: AbortSignal.timeout(15_000) });
    const html = await probe.text();
    if (!probe.ok || !html.includes('سند')) {
      throw new Error(`preview at ${ORIGIN} did not serve the built app (${probe.status})`);
    }

    // The fingerprint was read off the filesystem, which shows a file with
    // that string exists — not that the server about to be measured is
    // serving it. Read it back over HTTP from the origin Lighthouse will use.
    const servedSw = await (
      await fetch(`${ORIGIN}/sw.js`, { signal: AbortSignal.timeout(15_000) })
    ).text();
    log('sanad — Lighthouse receipt');
    log('');
    log('--- provenance, established before anything was measured ---');
    check(
      'the origin about to be measured is serving this run’s build',
      swVersion !== '(unknown)' && servedSw.includes(swVersion),
      swVersion === '(unknown)'
        ? 'could not parse VERSION out of dist/sw.js — the fingerprint below would have' +
          ' been printed as "(unknown)" and the run would still have passed'
        : `${ORIGIN}/sw.js carries fingerprint ${swVersion}, matching the dist/ just built`,
    );

    // CHROME_PATH pinned rather than left to chrome-launcher's search: part of
    // the same lesson as the port check. The browser that measures the app is
    // the same one every other check in this repo drives.
    const chromePath = process.env['SANAD_CHROMIUM'] ?? chromium.executablePath();

    console.log(`--- lighthouse (${LIGHTHOUSE}) against ${ORIGIN} ---`);
    console.log(`    CHROME_PATH=${chromePath}`);
    await rm(RAW_REPORT, { force: true });
    // The receipt's `command:` line is derived from this array rather than
    // retyped next to it, so a reader copy-pasting it gets the environment
    // that was actually measured — flags included.
    const lighthouseArgs = [
      '--yes',
      LIGHTHOUSE,
      `${ORIGIN}/`,
      '--form-factor=mobile',
      '--output=json',
      `--output-path=${RAW_REPORT}`,
      '--chrome-flags=--headless=new --no-sandbox',
      '--quiet',
    ];
    const { stderr } = await execFileAsync(
      'npx',
      lighthouseArgs,
      {
        cwd: ROOT,
        maxBuffer: 64 * 1024 * 1024,
        env: { ...process.env, CHROME_PATH: chromePath },
        // Bounded, so a Lighthouse run that wedges fails the job instead of
        // hanging it while a stale green receipt sits on disk.
        timeout: 10 * 60 * 1000,
      },
    );
    if (stderr.trim() !== '') console.log(stderr.trim().split('\n').slice(-5).join('\n'));

    const report = JSON.parse(await readFile(RAW_REPORT, 'utf8')) as Report;

    const scores = Object.entries(report.categories).map(
      ([id, category]) => [id, category.score === null ? null : Math.round(category.score * 100)] as const,
    );
    const zeros = Object.values(report.audits)
      .filter((audit) => audit.scoreDisplayMode === 'binary' && audit.score === 0)
      .map((audit) => audit.id);

    log('');
    log('--- the run ---');
    log('generated by: npm run lighthouse (scripts/lighthouse.ts). Every measurement below');
    log('              comes from the report this run produced; the notes at the bottom are');
    log('              authored prose and are labelled as such.');
    log(
      `command:      npx ${lighthouseArgs
        .map((argument) => argument.replace(ROOT, '.'))
        .join(' ')}`,
    );
    // Last two segments only: which Chromium build measured the app is the
    // useful fact; the absolute path is a local filesystem detail that has no
    // business in a published artifact.
    log(`chrome:       …/${chromePath.split('/').slice(-3).join('/')}`);
    log(`lighthouse:   ${report.lighthouseVersion}   ua: ${report.environment.hostUserAgent}`);
    log(
      `emulated:     ${JSON.stringify(report.configSettings.screenEmulation)} formFactor=${report.configSettings.formFactor}`,
    );
    log(`app build:    fingerprint ${swVersion} (the precache content hash from this run's build)`);
    log(`requestedUrl: ${report.requestedUrl}  →  finalDisplayedUrl: ${report.finalDisplayedUrl}`);

    log('');
    log('--- scores, against the committed floors ---');
    for (const [id, score] of scores) {
      const floor = SCORE_FLOORS[id];
      log(
        `  ${`${id}:`.padEnd(20)}${String(score ?? 'n/a').padStart(4)}` +
          `   floor ${floor === undefined ? '(none set)' : String(floor).padStart(3)}`,
      );
    }

    log('');
    // ---- provenance: is this report about the app we just built? ----------
    check(
      'the report is about the URL this run asked for',
      report.requestedUrl === `${ORIGIN}/`,
      `requestedUrl=${report.requestedUrl} (expected ${ORIGIN}/).` +
        ' This is the check that would have caught the run that published another project’s numbers.',
    );
    check(
      'Lighthouse ended up on that URL rather than being redirected',
      report.finalDisplayedUrl === report.requestedUrl,
      `finalDisplayedUrl=${report.finalDisplayedUrl} — a run that landed on a Chrome` +
        ' error page would score whatever that page scores',
    );
    check(
      'the Lighthouse that ran is the pinned version',
      report.lighthouseVersion === LIGHTHOUSE.split('@')[1],
      `report says ${report.lighthouseVersion}, pin is ${LIGHTHOUSE} — npx resolves from a` +
        ' cache, so "the version we asked for" and "the version that ran" are different facts',
    );

    // ---- the scores themselves -------------------------------------------
    const unfloored = scores.filter(([id]) => SCORE_FLOORS[id] === undefined).map(([id]) => id);
    check(
      'every category Lighthouse reported has a committed floor',
      unfloored.length === 0,
      unfloored.length === 0
        ? `${scores.length} categories, all floored: ${Object.entries(SCORE_FLOORS)
            .map(([id, floor]) => `${id}≥${floor}`)
            .join(', ')}`
        : `NO FLOOR FOR: ${unfloored.join(', ')} — an unasserted score is how this script` +
          ' came to have no teeth in the first place. Add it to SCORE_FLOORS.',
    );
    const breached = scores.filter(
      ([id, score]) => score === null || score < (SCORE_FLOORS[id] ?? Number.POSITIVE_INFINITY),
    );
    check(
      'no category scored below its floor',
      breached.length === 0,
      breached.length === 0
        ? scores.map(([id, score]) => `${id} ${score}≥${SCORE_FLOORS[id]}`).join(', ')
        : breached
            .map(
              ([id, score]) =>
                `${id} scored ${score ?? 'null (the category failed to compute)'}, floor is ${SCORE_FLOORS[id]}`,
            )
            .join('; '),
    );

    // ---- audits ----------------------------------------------------------
    const missingAudits = AUDITS_OF_INTEREST.filter((id) => report.audits[id] === undefined);
    check(
      'every audit this receipt names still exists upstream',
      missingAudits.length === 0,
      missingAudits.length === 0
        ? `${AUDITS_OF_INTEREST.length} named audits all present`
        : `GONE: ${missingAudits.join(', ')} — these were silently skipped before, so an` +
          ' audit disappearing looked identical to an audit passing',
    );
    const unexpectedZeros = zeros.filter((id) => ACCEPTED_ZEROS[id] === undefined);
    check(
      'nothing scores 0 except the known-benign audits',
      unexpectedZeros.length === 0,
      unexpectedZeros.length === 0
        ? `${zeros.length} binary audit(s) at 0, all accounted for: ${zeros.join(', ') || 'none'}`
        : `UNEXPECTED: ${unexpectedZeros
            .map((id) => `${id} (${report.audits[id]?.title ?? ''})`)
            .join('; ')} — previously the receipt appended a paragraph explaining` +
          ' robots-txt and llms-txt away regardless of what had actually failed',
    );

    // ---- no PWA category: asserted rather than narrated ------------------
    // The claim "Lighthouse has no PWA category any more" was prose in an earlier
    // version of this receipt. It is checkable against the report in memory,
    // and if a future Lighthouse restores the category this must say so
    // rather than keep printing a sentence that has become false.
    check(
      'Lighthouse still has no PWA category and no installability audit',
      report.categories['pwa'] === undefined && report.audits['installable-manifest'] === undefined,
      report.categories['pwa'] === undefined && report.audits['installable-manifest'] === undefined
        ? 'neither categories.pwa nor audits.installable-manifest exists in this report,' +
          ' which is why installability is verified in docs/pwa-check.txt instead'
        : 'THE CATEGORY IS BACK — Lighthouse now reports PWA/installability. Run it and' +
          ' quote it directly; the CDP installability check is no longer the honest route.',
    );

    log('');
    log('audits worth naming, whatever they scored:');
    for (const id of AUDITS_OF_INTEREST) {
      const audit = report.audits[id];
      if (audit === undefined) {
        log(`  ${id.padEnd(18)}${'ABSENT'.padEnd(14)}(not in this report — see the check above)`);
        continue;
      }
      // A null score prints its display mode: `notApplicable` means Lighthouse
      // did not evaluate this, which is not a result and must not read as one.
      const score = audit.score === null ? `${audit.scoreDisplayMode} (not a score)` : String(audit.score);
      log(`  ${id.padEnd(18)}${score.padEnd(28)}${audit.title}`);
    }

    log('');
    log(`binary audits scoring 0 (${zeros.length}):`);
    for (const id of zeros) {
      log(`  ${id.padEnd(18)}${report.audits[id]?.title ?? ''}`);
      // Printed per-audit and only for audits that actually failed, so the
      // explanation cannot outlive the thing it explains.
      const reason = ACCEPTED_ZEROS[id];
      log(`        ${reason === undefined ? 'NOT AN ACCEPTED FAILURE — see above' : `accepted: ${reason}`}`);
    }

    log('');
    log('--- authored notes (prose, not measurements) ---');
    log('');
    log('PWA AUDITS. The absence of a PWA category is asserted above rather than asserted');
    log('here: Lighthouse 13 retired it upstream, so installability is verified directly');
    log('against Chrome in docs/pwa-check.txt (npm run pwa:check). Read that file before');
    log('quoting it — Chrome\'s own CDP installability verdict returns "no errors" for a');
    log('blank page with no manifest in Chromium 151, so pwa:check runs a negative control');
    log('and reports that verdict as non-evidence. The claim rests on the manifest fields,');
    log('the decoded icons and the offline drive instead.');
    log('');
    log('WHY THIS SCRIPT ASSERTS SO MUCH BEFORE MEASURING. An earlier hand-run silently');
    log('produced another project\'s numbers: the chosen port was already served by');
    log('something else, Chrome never launched, and a stale report left in /tmp by an');
    log('unrelated run was read instead. Those scores were plausible and entirely');
    log('fictional. (That is history, not a measurement from this run.) Hence the port');
    log('check, the served-build check, the report written inside the repo, and the');
    log('requestedUrl assertion above.');
    log('');
    log(`Trimmed report: docs/${REPORT_FILE.split('/').pop()} — scores plus every audit's id,`);
    log('title and score. The full Lighthouse report is megabytes of screenshots and traces');
    log('and is not committed; re-run `npm run lighthouse` to regenerate it.');

    // Only published when the report is about the right URL — a report about
    // something else is not this app's receipt at any confidence level.
    if (report.requestedUrl === `${ORIGIN}/`) {
      await writeFile(
        REPORT_FILE,
        `${JSON.stringify(
          {
            lighthouseVersion: report.lighthouseVersion,
            requestedUrl: report.requestedUrl,
            finalDisplayedUrl: report.finalDisplayedUrl,
            hostUserAgent: report.environment.hostUserAgent,
            formFactor: report.configSettings.formFactor,
            screenEmulation: report.configSettings.screenEmulation,
            appBuildFingerprint: swVersion,
            scoreFloors: SCORE_FLOORS,
            categories: Object.fromEntries(scores),
            audits: Object.values(report.audits)
              .map((audit) => ({ id: audit.id, title: audit.title, score: audit.score, mode: audit.scoreDisplayMode }))
              .sort((a, b) => a.id.localeCompare(b.id)),
          },
          null,
          2,
        )}\n`,
        'utf8',
      );
    }
    await rm(RAW_REPORT, { force: true });
  } catch (error) {
    // Without this, a throw left the previous run's green receipt on disk,
    // indistinguishable from a receipt that had just been regenerated.
    failures += 1;
    log('');
    log('FAIL  the run itself threw — everything after this point is unmeasured');
    log(`        ${String(error).split('\n').slice(0, 3).join(' ')}`);
  } finally {
    log('');
    log(failures === 0 ? 'ALL CHECKS PASSED' : `${failures} CHECK(S) FAILED`);
    await server.httpServer.close();
    await writeFile(OUT_FILE, `${lines.join('\n')}\n`, 'utf8');
    console.log(`\nReceipt written to ${OUT_FILE}`);
  }

  if (failures > 0) process.exitCode = 1;
}

await main();
