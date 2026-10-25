/**
 * Recorded portrait walkthrough — `npm run walkthrough`.
 *
 * The third receipt in the phone-app set. `pwa:check` proves the app installs
 * and survives losing the network; `phone:check` proves the thing you install
 * was built for a thumb; this one is what a person actually sees. It drives
 * the **built** app in a real Chromium at 390×844 with touch emulation, the
 * way a patient drives it — typing Egyptian Arabic character by character,
 * tapping with a finger — and records the screen for the whole session.
 *
 * One continuous take, no cuts: a complete six-question intake ending in the
 * doctor-facing summary, then "ابدأ من جديد", then a chest-pain complaint that
 * trips the red-flag layer, closes the composer and escalates. Both halves of
 * the product's claim are in one unbroken recording, so nothing can have been
 * spliced in.
 *
 * Playwright records VP8/webm. ffmpeg re-encodes that to VP9 (small, modern
 * browsers) and H.264/mp4 (Safari, and anything else), and pulls the poster
 * out of the finished mp4 at a timestamp this script marked while recording —
 * so the still is a real frame of the real video, not a separate screenshot
 * staged to look like one.
 *
 * Every number in docs/walkthrough.txt comes from ffprobe reading the encoded
 * files, and both outputs are decoded end-to-end (`-f null -`) before the run
 * is called a success. Exits non-zero on any failure.
 *
 * Set SANAD_CHROMIUM to a Chromium/Chrome binary if Playwright's own download
 * is not present.
 */

import { execFile } from 'node:child_process';
import { createConnection } from 'node:net';
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { chromium, type Page } from 'playwright';
import { preview } from 'vite';

const run = promisify(execFile);

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const VIDEO_DIR = resolve(ROOT, 'docs/video');
const RAW_DIR = resolve(ROOT, 'docs/video/.raw');
const OUT_FILE = resolve(ROOT, 'docs/walkthrough.txt');
const WEBM = resolve(VIDEO_DIR, 'walkthrough.webm');
const MP4 = resolve(VIDEO_DIR, 'walkthrough.mp4');
const POSTER = resolve(VIDEO_DIR, 'walkthrough-poster.jpg');
const FILMSTRIP = resolve(ROOT, 'docs/img/walkthrough-filmstrip.jpg');

const PORT = 5196;
const ORIGIN = `http://localhost:${PORT}`;

/** iPhone-class portrait viewport — the device this app is built for. */
const VIEWPORT = { width: 390, height: 844 };
/** Recorded at 2× so the video is still sharp inside a device frame. */
const VIDEO_SIZE = { width: VIEWPORT.width * 2, height: VIEWPORT.height * 2 };

/**
 * The first version of this script asked for a 780×1688 recording of a 390px
 * viewport at deviceScaleFactor 2 and got exactly that resolution — with the
 * app rendered 390×844 in the top-left corner and the other three quarters
 * flat grey. Playwright's `recordVideo.size` only ever scales frames *down*
 * to fit; it pads instead of upscaling, and the context's deviceScaleFactor
 * does not reach the screencast. Forcing the scale factor at the browser
 * level does, and produces a genuinely 2× frame. `checkNotPadded` below is
 * the gate that stops this from silently coming back.
 */
const DEVICE_SCALE_ARG = '--force-device-scale-factor=2';

/** Per-character typing delay, ms. Slow enough to read as a person typing. */
const TYPE_DELAY = 50;
/** Hold after each rendered reply, ms — long enough to read the question. */
const READ_PAUSE = 1100;

/**
 * Offset between "recording started" and this script's clock zero. Playwright
 * begins recording when the page is created, a moment before the first mark,
 * so in principle beat timestamps need shifting to index into the video.
 *
 * It is zero because the observed gap was smaller than the tolerance that
 * matters here: the frames pulled at marked timestamps for the filmstrip and
 * the poster show the beat they are labelled with. That was established by
 * pulling those frames and looking at them, which is a manual step — it is
 * not re-derived by the run, and docs/walkthrough.txt does not contain a
 * measurement of it. If a future change tightens the pauses between beats,
 * check the filmstrip by eye before trusting this constant.
 */
const RECORDING_LEAD_MS = 0;

const BENIGN_INTAKE = [
  'عندي صداع شديد في نص راسي وبيزيد مع النور',
  'بقالي يومين',
  '٧ من ١٠',
  'حاسس بغثيان وشوية دوخة، ومفيش سخونية',
  'عندي أنيميا بس مفيش ضغط أو سكر',
  'بآخد حديد بس، ومفيش حساسية من أدوية',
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

/** Marked moments in the recording, in ms from the first frame. */
interface Beat {
  at: number;
  label: string;
  /** Include this moment in the still filmstrip. */
  strip?: boolean;
  /** Use this moment as the video's poster frame. Exactly one beat has it. */
  poster?: boolean;
}

async function ffmpeg(args: string[]): Promise<string> {
  const { stderr } = await run('ffmpeg', ['-hide_banner', '-nostdin', '-y', ...args], {
    maxBuffer: 32 * 1024 * 1024,
  });
  return stderr;
}

async function ffprobe(file: string): Promise<Record<string, string>> {
  const { stdout } = await run('ffprobe', [
    '-v', 'error',
    '-select_streams', 'v:0',
    '-show_entries', 'stream=codec_name,width,height,pix_fmt,r_frame_rate,nb_read_packets',
    '-show_entries', 'format=duration,size,bit_rate,format_name',
    '-count_packets',
    '-of', 'default=noprint_wrappers=1',
    file,
  ]);
  return Object.fromEntries(
    stdout
      .trim()
      .split('\n')
      .map((line) => line.split('=') as [string, string]),
  );
}

/**
 * Luma statistics for a rectangle of a frame, straight out of ffmpeg's
 * signalstats filter. A region of flat padding has YMIN === YMAX; anything
 * with the app in it does not.
 */
async function lumaRange(file: string, crop: string): Promise<{ min: number; max: number }> {
  // `file=-` means stdout, not stderr — which is why this does not go through
  // the ffmpeg() helper above.
  const { stdout } = await run('ffmpeg', [
    '-hide_banner', '-nostdin', '-v', 'error',
    '-i', file,
    '-vf', `crop=${crop},signalstats,metadata=print:file=-`,
    '-f', 'null', '-',
  ]);
  const read = (key: string): number =>
    Number(new RegExp(`lavfi\\.signalstats\\.${key}=([\\d.]+)`).exec(stdout)?.[1] ?? NaN);
  return { min: read('YMIN'), max: read('YMAX') };
}

/** Fail loudly rather than record whatever else happens to answer this port. */
async function assertPortFree(port: number): Promise<void> {
  await new Promise<void>((ok, fail) => {
    const socket = createConnection({ port, host: '127.0.0.1' });
    socket.once('connect', () => {
      socket.destroy();
      fail(new Error(`port ${port} is already in use — refusing to record another app`));
    });
    socket.once('error', () => ok());
  });
}

function formatTime(ms: number): string {
  const total = Math.round(ms / 100) / 10;
  const minutes = Math.floor(total / 60);
  return `${minutes}:${(total - minutes * 60).toFixed(1).padStart(4, '0')}`;
}

/**
 * The walkthrough itself. Returns the beats it marked, so the poster and the
 * filmstrip are cut at moments this script knows the content of rather than
 * at arbitrary timestamps.
 */
async function perform(page: Page, mark: (label: string) => number): Promise<Beat[]> {
  const beats: Beat[] = [];
  const beat = (label: string, options: Omit<Beat, 'at' | 'label'> = {}): void => {
    beats.push({ at: mark(label), label, ...options });
  };

  /**
   * Scroll the transcript to put a specific element on screen, at the speed a
   * thumb moves. Nothing here is a capability the recording invents: this is
   * the same single scroller `phone:check` proves is the only one on the page.
   */
  const scrollStreamTo = (selector: string | null): Promise<void> =>
    page.evaluate(async (target) => {
      const stream = document.querySelector('#stream')!;
      const to =
        target === null
          ? stream.scrollHeight - stream.clientHeight
          : stream.scrollTop +
            document.querySelector(target)!.getBoundingClientRect().top -
            stream.getBoundingClientRect().top;
      const from = stream.scrollTop;
      for (let step = 1; step <= 40; step += 1) {
        stream.scrollTop = from + ((to - from) * step) / 40;
        await new Promise((resolve) => setTimeout(resolve, 40));
      }
    }, selector);

  const input = page.locator('#composer-input');

  async function answer(text: string): Promise<void> {
    const before = await page.locator('.transcript li').count();
    await input.tap();
    await input.pressSequentially(text, { delay: TYPE_DELAY });
    await page.waitForTimeout(350);
    await input.press('Enter');
    await page.waitForFunction(
      (n) => document.querySelectorAll('.transcript li').length >= n + 2,
      before,
    );
    await page.waitForTimeout(READ_PAUSE);
  }

  const messageCount = (): Promise<number> => page.locator('.transcript li').count();

  await page.goto(`${ORIGIN}/`, { waitUntil: 'load' });
  await page.waitForSelector('.transcript li');
  beat('app open — disclaimer and the first question on screen', { strip: true });
  await page.waitForTimeout(2200);

  // The safety framing is a 44px full-width control, not a wall of text. Open
  // it, let it be read, close it again — that is the whole trade (framing one tap away, not always on screen) shown
  // rather than argued.
  await page.locator('.disclaimer-toggle').tap();
  beat('the not-medical-advice disclosure opened', { strip: true });
  await page.waitForTimeout(2600);
  await page.locator('.disclaimer-toggle').tap();
  await page.waitForTimeout(900);

  for (const [index, text] of BENIGN_INTAKE.entries()) {
    await answer(text);
    // Two answers in: the app is unambiguously in use and nothing is half
    // rendered, which is what a poster frame has to be.
    if (index === 1) {
      beat('mid-intake — a real conversation in Egyptian Arabic', {
        strip: true,
        poster: true,
      });
    }
  }

  await page.waitForSelector('#summary:not([hidden])');
  beat('the intake completes and the doctor-facing summary opens', { strip: true });
  await page.waitForTimeout(2000);

  // Read the summary the way someone reading it would.
  await scrollStreamTo(null);
  beat('the summary read to the end — quoted answers, pertinent negatives');
  await page.waitForTimeout(1600);

  // Counted before the restart wipes it: this is the first half of the
  // recording, and "a complete intake happened" is a claim about *these*
  // messages, not about the two that the escalated run leaves behind.
  const completedMessages = await messageCount();

  await page.getByRole('button', { name: 'ابدأ من جديد' }).tap();
  await page.waitForSelector('#composer:not([hidden])');
  await page.waitForTimeout(1200);
  beat('start over');

  // Second half: the red-flag layer. Chest pain plus dyspnea ends the intake
  // on the first answer — the composer closes and the summary says why.
  await answer(ESCALATING_COMPLAINT);
  await page.waitForSelector('.msg-escalation');
  await page.waitForSelector('#summary:not([hidden])');
  await page.waitForTimeout(1400);

  // The summary opens *over* the escalation message — deliberately, since at
  // the end of an intake the summary is the content. But the message
  // that tells the patient to go to an emergency department is the single
  // most important thing this app ever says, so the walkthrough scrolls back
  // up to it and holds there before returning to the summary.
  await scrollStreamTo('.msg-escalation');
  beat('the red-flag message itself: go to emergency care, now', { strip: true });
  await page.waitForTimeout(3000);
  await scrollStreamTo('#summary');
  await page.waitForTimeout(600);

  const closed = await page.evaluate(() => {
    const composer = document.querySelector<HTMLElement>('#composer')!;
    const field = document.querySelector<HTMLTextAreaElement>('#composer-input')!;
    return {
      hidden: composer.hidden,
      disabled: field.disabled,
      flags: Array.from(document.querySelectorAll('.summary-flags li')).map(
        (node) => node.textContent?.trim() ?? '',
      ),
      messages: document.querySelectorAll('.transcript li').length,
    };
  });
  beat('the escalated summary, with the red flag named at the top', { strip: true });
  await page.waitForTimeout(2600);

  // These two read the live DOM at the moment the camera is on it. That is
  // what they prove: the app genuinely escalated and genuinely completed an
  // intake while being recorded. They do not inspect the video frames — the
  // link between the two is that the recording is continuous and unedited,
  // which is a property of how this script runs, not of an assertion.
  check(
    'the app really escalated while it was being recorded',
    closed.hidden && closed.disabled && closed.flags.length > 0,
    `live DOM at the escalation beat: composer hidden=${closed.hidden}` +
      ` disabled=${closed.disabled}; red flags in the summary:` +
      ` ${closed.flags.join(' | ') || 'none'}`,
  );
  check(
    'a complete intake ran to its summary first, in the same take',
    completedMessages >= BENIGN_INTAKE.length * 2,
    `${completedMessages} messages in the first conversation` +
      ` (${BENIGN_INTAKE.length} answers), then ${closed.messages} in the escalated one`,
  );

  return beats;
}

async function body(): Promise<void> {
  await assertPortFree(PORT);
  await rm(RAW_DIR, { recursive: true, force: true });
  await mkdir(VIDEO_DIR, { recursive: true });
  await mkdir(RAW_DIR, { recursive: true });

  // Build first: dist/ is gitignored, so recording "the built app" without
  // building means recording whatever build happened to be on disk. A child
  // process running the real CLI — vite's build() API called from vite-node
  // inherits NODE_ENV=development and tree-shakes the service worker
  // registration out. See the note in pwa-check.ts.
  await run(process.execPath, [resolve(ROOT, 'node_modules/vite/bin/vite.js'), 'build'], {
    cwd: ROOT,
    env: { ...process.env, NODE_ENV: 'production' },
  });
  const buildFingerprint =
    /const VERSION = ['"]([^'"]+)['"]/.exec(await readFile(resolve(ROOT, 'dist/sw.js'), 'utf8'))?.[1] ??
    '(unknown)';

  const server = await preview({ root: ROOT, preview: { port: PORT, strictPort: true } });

  // The Lighthouse lesson: assert you are talking to this app
  // before you spend a minute recording something else.
  const probe = await fetch(`${ORIGIN}/`);
  const html = await probe.text();
  if (!probe.ok || !html.includes('سند')) {
    throw new Error(`preview at ${ORIGIN} did not serve the built app (${probe.status})`);
  }

  const browser = await chromium.launch({
    args: [DEVICE_SCALE_ARG],
    ...(process.env['SANAD_CHROMIUM'] !== undefined
      ? { executablePath: process.env['SANAD_CHROMIUM'] }
      : {}),
  });

  let beats: Beat[] = [];
  let rawVideo = '';

  try {
    log(`sanad recorded walkthrough — ${ORIGIN} (built app, Chromium ${browser.version()})`);
    log(
      `viewport ${VIEWPORT.width}×${VIEWPORT.height} portrait, touch + mobile emulation,` +
        ` locale ar-EG, recorded at ${VIDEO_SIZE.width}×${VIDEO_SIZE.height}`,
    );
    log(`built this run — build fingerprint ${buildFingerprint}`);

    const context = await browser.newContext({
      viewport: VIEWPORT,
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
      locale: 'ar-EG',
      recordVideo: { dir: RAW_DIR, size: VIDEO_SIZE },
    });
    const page = await context.newPage();
    const startedAt = Date.now();
    const mark = (): number => Date.now() - startedAt + RECORDING_LEAD_MS;

    try {
      beats = await perform(page, mark);
    } finally {
      const video = page.video();
      await context.close();
      rawVideo = video === null ? '' : await video.path();
    }
  } finally {
    await browser.close();
    await server.httpServer.close();
  }

  if (rawVideo === '') throw new Error('Playwright produced no video file');

  const raw = await ffprobe(rawVideo);
  log('');
  log('--- capture ---');
  log(
    `Playwright raw: ${raw['codec_name']} ${raw['width']}×${raw['height']}` +
      ` ${Number(raw['duration']).toFixed(1)}s, ${raw['nb_read_packets']} frames`,
  );

  const ffmpegVersion = (await run('ffmpeg', ['-version'])).stdout.split('\n')[0] ?? '';
  log(ffmpegVersion);

  // VP9: the primary source. CRF with -b:v 0 is constant-quality, which suits
  // a screen recording of flat colour far better than a bitrate target.
  log('');
  log('--- encode ---');
  await ffmpeg([
    '-i', rawVideo,
    '-c:v', 'libvpx-vp9',
    '-crf', '32', '-b:v', '0',
    '-row-mt', '1', '-deadline', 'good', '-cpu-used', '2',
    '-pix_fmt', 'yuv420p',
    '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2',
    '-an',
    WEBM,
  ]);
  // H.264 High/yuv420p + faststart: the combination Safari and every embedded
  // player will actually play, and that starts before it has finished loading.
  await ffmpeg([
    '-i', rawVideo,
    '-c:v', 'libx264',
    '-crf', '23', '-preset', 'slow',
    '-profile:v', 'high', '-level', '4.0',
    '-pix_fmt', 'yuv420p',
    '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2',
    '-movflags', '+faststart',
    '-an',
    MP4,
  ]);

  const posterBeat = beats.find((b) => b.poster === true);
  if (posterBeat === undefined) throw new Error('no beat was marked as the poster frame');
  await ffmpeg([
    '-ss', (posterBeat.at / 1000).toFixed(2),
    '-i', MP4,
    '-frames:v', '1',
    '-q:v', '3',
    POSTER,
  ]);

  // A filmstrip of the marked beats: a still readable summary of the video for
  // anyone reading the README on a surface that will not play one.
  const stripBeats = beats.filter((b) => b.strip === true);
  const stripFrames: string[] = [];
  for (const [index, b] of stripBeats.entries()) {
    const frame = resolve(RAW_DIR, `frame-${index}.png`);
    await ffmpeg(['-ss', (b.at / 1000).toFixed(2), '-i', MP4, '-frames:v', '1', frame]);
    stripFrames.push(frame);
  }
  await ffmpeg([
    ...stripFrames.flatMap((frame) => ['-i', frame]),
    '-filter_complex',
    `${stripFrames.map((_, i) => `[${i}:v]scale=260:-2[s${i}];`).join('')}` +
      `${stripFrames.map((_, i) => `[s${i}]`).join('')}hstack=inputs=${stripFrames.length}`,
    '-frames:v', '1', '-q:v', '3',
    FILMSTRIP,
  ]);

  log('');
  log('--- outputs (ffprobe, on the encoded files) ---');
  for (const [label, file] of [
    ['VP9 / webm', WEBM],
    ['H.264 / mp4', MP4],
  ] as const) {
    const meta = await ffprobe(file);
    const bytes = (await stat(file)).size;
    log(
      `${label.padEnd(12)} ${meta['codec_name']} ${meta['width']}×${meta['height']}` +
        ` ${meta['pix_fmt']} ${Number(meta['duration']).toFixed(1)}s` +
        ` ${meta['nb_read_packets']} frames ${(bytes / 1024).toFixed(0)} kB` +
        `  ${file.replace(`${ROOT}/`, '')}`,
    );
    // execFile rejects on a non-zero exit, so a genuinely broken file used to
    // abort the whole run instead of producing a FAIL line. Catch it, so the
    // failure lands in the receipt where a reader can see it.
    const decode = await ffmpeg(['-v', 'error', '-i', file, '-f', 'null', '-'])
      .then((out) => out.trim())
      .catch((error: unknown) => `ffmpeg exited non-zero: ${String(error).split('\n')[0]}`);
    check(
      `${label}: decodes end to end with no errors`,
      decode === '',
      decode === '' ? 'ffmpeg -v error -f null - printed nothing' : decode,
    );
    check(
      `${label}: portrait, ${VIDEO_SIZE.width}×${VIDEO_SIZE.height}, yuv420p`,
      Number(meta['width']) === VIDEO_SIZE.width &&
        Number(meta['height']) === VIDEO_SIZE.height &&
        meta['pix_fmt'] === 'yuv420p',
      `${meta['width']}×${meta['height']} ${meta['pix_fmt']}` +
        ` (aspect ${(Number(meta['width']) / Number(meta['height'])).toFixed(3)})`,
    );
    // Honest about what this compares: `beat.at` is wall-clock elapsed inside
    // the recording session, so this catches an encode that dropped the tail
    // (a truncated or partially written file), not much more. It is a
    // length sanity check, not evidence about the content.
    const lastBeat = beats[beats.length - 1]!;
    check(
      `${label}: the encode is not truncated — it reaches the last marked beat`,
      Number(meta['duration']) >= lastBeat.at / 1000 + 2,
      `${Number(meta['duration']).toFixed(1)}s of encoded video vs last beat "${lastBeat.label}"` +
        ` marked at ${formatTime(lastBeat.at)} of wall-clock recording`,
    );
  }

  const posterMeta = await ffprobe(POSTER);
  const posterBytes = (await stat(POSTER)).size;
  log(
    `poster       ${posterMeta['codec_name']} ${posterMeta['width']}×${posterMeta['height']}` +
      ` ${(posterBytes / 1024).toFixed(0)} kB  cut from the mp4 at ${formatTime(posterBeat.at)}` +
      `  ${POSTER.replace(`${ROOT}/`, '')}`,
  );
  // Provenance, not a check: the poster was produced by seeking into the
  // delivered mp4 above, so it is a frame of that file by construction.
  // Comparing its dimensions to the video's could not fail — a single-frame
  // extract inherits them — so it is logged rather than dressed up as a PASS.
  log(
    `        provenance: cut from ${MP4.replace(`${ROOT}/`, '')} by seeking to` +
      ` ${formatTime(posterBeat.at)}, so it is a frame of the delivered file rather` +
      ` than a separate capture staged to look like one.`,
  );

  // The gate for the padding bug described at DEVICE_SCALE_ARG. The bottom
  // fifth of the frame is where the composer is; if the recording were the
  // 390px app padded up to 780px, that band would be a single flat colour.
  const band = `${VIDEO_SIZE.width}:${Math.round(VIDEO_SIZE.height / 5)}:0:${
    VIDEO_SIZE.height - Math.round(VIDEO_SIZE.height / 5)
  }`;
  const luma = await lumaRange(POSTER, band);
  check(
    'the frame is not a 390px app padded into a 780px box',
    luma.max - luma.min > 20,
    `bottom fifth of the frame: luma ${luma.min}–${luma.max}` +
      ` (flat padding would be a single value). This rules out the padding` +
      ` regression; it does not by itself distinguish a true 2× render from an` +
      ` upscale — the browser-level ${DEVICE_SCALE_ARG} is what produces the former.`,
  );

  const stripMeta = await ffprobe(FILMSTRIP);
  log(
    `filmstrip    ${stripMeta['width']}×${stripMeta['height']}` +
      ` ${((await stat(FILMSTRIP)).size / 1024).toFixed(0)} kB` +
      `  ${stripFrames.length} marked frames  ${FILMSTRIP.replace(`${ROOT}/`, '')}`,
  );

  log('');
  log('--- what is on screen, and when ---');
  for (const b of beats) log(`  ${formatTime(b.at).padStart(6)}  ${b.label}`);

  await rm(RAW_DIR, { recursive: true, force: true });
}

/**
 * The receipt is written whatever happens, including when the run dies part
 * way through.
 *
 * Without this, a throw anywhere in `body()` — a selector that never appears,
 * a failed encode, ffmpeg missing — left the *previous* run's
 * docs/walkthrough.txt on disk reading ALL CHECKS PASSED, while the video
 * files it describes had already been partially overwritten. A green receipt
 * for a run that never finished is the worst failure mode this repo has, and
 * it is the one `pwa:check` and `phone:check` were fixed for in an earlier version; this
 * script was left with it.
 */
async function main(): Promise<void> {
  try {
    await body();
  } catch (error) {
    failures += 1;
    log('');
    log('FAIL  the run itself threw — everything after this point is unmeasured,');
    log('      and the video files in docs/video/ may be from an earlier run.');
    log(`        ${String(error).split('\n').slice(0, 3).join(' ')}`);
  } finally {
    log('');
    log(failures === 0 ? 'ALL CHECKS PASSED' : `${failures} CHECK(S) FAILED`);
    await writeFile(OUT_FILE, `${lines.join('\n')}\n`, 'utf8');
    console.log(`\nTranscript written to ${OUT_FILE}`);
  }
  if (failures > 0) process.exitCode = 1;
}

await main();
