# sanad — سند

An Arabic-first clinical symptom-intake demo. A patient describes their complaint in Arabic (Modern Standard or Egyptian dialect), the app runs a structured intake conversation, and produces a clinical summary a doctor could actually read. A safety layer screens every message for red-flag symptoms and escalates them to emergency guidance instead of continuing the conversation.

> **هذا التطبيق ليس نصيحة طبية.**
> **This is not medical advice.** sanad is a technology demo. It does not diagnose, treat, or replace a clinician. If you have an urgent symptom, contact emergency services.

I'm Adham Momen — a fourth-year medical student and founder of Ordium, where I work on Arabic medical AI evaluation. I previously led a student team project under this name; this repository is a fresh, original build from scratch, not a continuation of that codebase.

## Status

Complete as scoped: this is deliberately a small, finished demo rather than a growing product. What exists and is tested:

- **Arabic text normalization** (`src/core/normalize.ts`) — diacritics, hamza seats, taa marbuta, tatweel, Arabic-Indic digits, so matching doesn't break on orthographic variation.
- **Red-flag safety engine** (`src/core/redflags.ts`) — a hand-written MSA + Egyptian-dialect phrase lexicon for 13 emergency/urgent presentations (chest pain, stroke signs, suicidal ideation, anaphylaxis, …). Its recall is measured against a 158-phrasing corpus (`npm run recall:sweep`), not assumed; see Limitations for what that number does and does not show. Matching has clitic tolerance and clause-scoped negation: "مفيش ألم في الصدر" is recorded as a pertinent negative, while "لا، عندي ألم في الصدر" (No, I have chest pain) escalates. The design rule is that only an explicit negator that governs the phrase inside the same clause suppresses it, and anything ambiguous escalates. Every phrasing that has broken that rule is pinned in an adversarial corpus (`src/core/negation-sweep.data.ts`, 877 cases). Limitations says what the corpus does not prove.
- **Answer parsers** (`src/core/parse.ts`) — extract onset duration ("بقالي يومين" → 2 days) and a 1–10 severity score ("٧ من ١٠", "جامد أوي") from free-text answers; the raw wording is always kept alongside the parsed value.
- **Intake state machine** (`src/core/intake.ts`) — a deterministic, pure-function conversation engine: chief complaint → onset → severity → associated symptoms → history → medications. Every answer is red-flag-screened first; an escalating hit ends the intake immediately with emergency guidance (with a dedicated, gentler message for self-harm), and denied symptoms accumulate as pertinent negatives.
- **Clinical summary** (`src/core/summary.ts`) — builds the doctor-facing summary from a session in any state: bilingual (Arabic + English) section labels, the patient's own words quoted verbatim, parsed onset/severity shown alongside the raw answer, a red-flag block for escalated intakes, and pertinent negatives. Each pertinent negative is printed with the patient's own words that denied it, quoted exactly as typed (an answer over 120 characters is cut only between clauses, marked with an ellipsis, and always keeps the denial), and a denial with no such quote is not printed at all. A plain-text renderer produces a copy-pasteable version for a chart note.
- **Pluggable model providers** (`src/core/provider.ts`, `src/providers/`) — a provider's only job is to phrase conversational replies; the deterministic engine keeps ownership of the intake flow and of escalation. Escalation and closing messages always use the engine's own text — a provider is never even called for them — so a misbehaving or prompt-injected LLM backend cannot rewrite or suppress an emergency message. The default provider is fully offline and deterministic, which is why the demo needs no API keys.
- **Conversation controller** (`src/core/conversation.ts`) — the layer a UI talks to: owns the session and transcript, routes replies through the provider, and degrades any provider failure to the offline canned text rather than a stuck or unsafe conversation.
- **Terminal demo** (`scripts/demo.ts`) — two scripted patients through the real stack; captured output in [`docs/img/demo-terminal.txt`](docs/img/demo-terminal.txt).
- **Installable phone app** (`src/pwa/`, `plugins/pwa.ts`) — web app manifest, generated icon set including maskable variants, and a hand-written service worker that precaches the built app and serves it shell-first, so the app opens and completes a whole six-question intake with no network. Every installability requirement is checked by value against the manifest Chrome fetched, and the offline behaviour is driven rather than described — see [It installs as a phone app](#it-installs-as-a-phone-app).
- **RTL chat UI** (`src/ui/`) — the live demo: an Arabic, right-to-left chat surface over the conversation controller, in light and dark themes. The UI holds no clinical logic; it renders what the controller returns. An escalation is mirrored into a dedicated assertive live region — outside the transcript's polite log, so it is not queued behind it — and it closes the composer. When the intake ends, the doctor-facing summary is rendered as structured markup with a copy-as-text button. `?provider=<id>` selects a registered provider at load time; the registry currently holds exactly one (the offline engine), so the switch is wiring for a real backend rather than something to try out.
- **Recorded portrait walkthrough** (`scripts/walkthrough.ts`) — the app driven and screen-recorded at a phone viewport in one continuous take, encoded to VP9 and H.264 with a poster frame cut from the video itself. See [Watch it being used](#watch-it-being-used).
- **Phone-first app shell** (`src/ui/styles.css`, `src/ui/viewport.ts`) — a fixed-height column of header, disclaimer, one scrolling transcript and a docked composer, rather than a document that scrolls as a whole. Touch targets are ≥44px, the composer stays above the on-screen keyboard on both the `interactive-widget` and `visualViewport` paths, and the geometry is measured in a real browser rather than asserted — see [Built for a phone, measured on one](#built-for-a-phone-measured-on-one).

## It installs as a phone app

sanad is a progressive web app: it declares a standalone, portrait manifest, and once opened it runs with the network off. `npm run pwa:check` builds the app, serves the build, and interrogates a real Chromium — and it starts by measuring a page that is deliberately *not* an app, so you can see which of its checks have teeth:

```
--- negative control: http://localhost:5199, a bare page with no manifest, no
    service worker and no icons. A probe that passes here proves nothing. ---
PASS  control: Chrome finds no manifest (the manifest probe discriminates)
        Page.getAppManifest url="" errors=0
INFO  control: Page.getInstallabilityErrors → []
        it reports NOTHING WRONG with a page that is plainly not installable, so in this
        Chromium it cannot distinguish an installable app from a blank document. …

--- the app ---
PASS  service worker activates
PASS  Chrome fetched and parsed a manifest
PASS  the manifest meets every installability requirement, field by field
        name ✓; start_url ✓; display=standalone ✓; orientation=portrait ✓;
        an icon ≥192px ✓; an icon ≥512px ✓; a maskable icon ✓; theme+background colour ✓
PASS  every declared icon downloads and decodes to a non-blank image
        icon-192.png 192×192 81% opaque; icon-512.png 512×512 82% opaque; …
PASS  all 9 precached assets are in the cache
PASS  every file that shipped is precached, bar source maps and the worker
PASS  install() precaches all 9 files on its own, before the app is opened

--- network offline from here ---
PASS  control: a URL that is not precached fails with the network off
        GET /__offline-probe.txt → status 504
PASS  reloads and boots with the network off
PASS  a complete 6-question intake finishes offline
PASS  red-flag escalation fires offline and closes the intake
PASS  cold start in a new tab works offline
```

That is an excerpt; the full transcript, including the detail line under every check, is [`docs/pwa-check.txt`](docs/pwa-check.txt).

**The negative control is there because the previous version of this check was empty.** It reported `PASS Chrome reports zero installability errors` from CDP `Page.getInstallabilityErrors`, described in this README as Chrome's own verdict. Chromium 151 returns `[]` from that method for a blank HTML page with no manifest, no service worker and no icons — I served exactly that and measured it. The audit the method used to back has been retired upstream, and the method has been hollowed out with it. So the line was emitted identically for an app and for a blank document, and the README's central claim rested on it.

It is still reported, now as an `INFO` line next to the control's identical answer, and it counts for nothing. What carries the claim instead: the manifest's installability fields asserted **by value** out of the copy Chrome fetched, the icons **decoded and checked for actual pixels** (a fully transparent PNG of the right size used to satisfy everything here), and the offline behaviour — which is the consequence anyone actually cares about, and which is gated on a control proving the network really is severed.

The precache is checked three ways, because the obvious way is the weakest. Comparing the cache to the list the build injected only shows the worker stored what it was told to — and since the worker caches every same-origin response the page fetches, a worker that precached *nothing* would still pass it once the app had loaded. So the shipped `dist/` tree is compared against that list independently (a build that quietly stopped precaching the icons would otherwise be invisible), and the install step is measured in isolation: a fresh browser context, a bare in-scope page that loads none of the app, and the worker registered by hand, so whatever is in the cache came from `install()` and nothing else. The second check exists because reading found that the first compares the build's output against the build's own derivation and so agrees with it by construction; the third exists because a mutation then found the first still green while the worker deliberately skipped a file.

What is *not* verified: nothing here observes a home-screen launch. `display: standalone` and `orientation: portrait` are asserted as manifest fields, which is what Chrome consults, but no test in this repo has watched the app open without browser chrome. That needs a physical device. See Limitations.

**On Lighthouse:** Lighthouse 13 has no PWA category and no installability audit — the category was retired upstream, which is the root cause of the hollow CDP method above. Lighthouse is still run for what it does still measure, by `npm run lighthouse` ([`scripts/lighthouse.ts`](scripts/lighthouse.ts)): **100 performance / 100 accessibility / 100 best-practices / 91 SEO / 67 agentic-browsing** on mobile emulation, from the committed run; performance is a timing sample and has reproduced at both 99 and 100, which is why it is gated on a floor of 90 rather than quoted as a fixed figure. Those numbers are now *gated* rather than merely printed — each category has a committed regression floor (accessibility is pinned at 100), a category the report contains and the floor table does not is itself a failure, and the run exits non-zero on a breach. An earlier version of this script asserted nothing at all: accessibility could have fallen to 40 and it would have written the number down and exited 0, while this README quoted the old score beside it. The receipt ([`docs/lighthouse.txt`](docs/lighthouse.txt)) and a trimmed machine-readable report ([`docs/lighthouse-report.json`](docs/lighthouse-report.json)) are both generated by that script, and both name the two failing audits (`robots-txt`, `llms-txt`) with why neither is fixed. The low agentic-browsing score is reported rather than buried: it is mostly `llms.txt` and machine-affordance checks aimed at sites that want agents to transact with them.

The service worker ([`src/pwa/sw.js`](src/pwa/sw.js)) is 157 hand-written lines rather than a generated Workbox bundle, for the same reason the clinical logic is plain functions: it is meant to be read. The build ([`plugins/pwa.ts`](plugins/pwa.ts)) injects only the precache list and a content-hash version.

## Built for a phone, measured on one

Installable is not the same as usable with a thumb. The layout is an app shell — header, disclaimer, one scrolling transcript, docked composer, all inside one viewport — and `npm run phone:check` builds the app and measures it in a real Chromium at 320, 360, 390 and 430px rather than reading it off the stylesheet. An excerpt:

```
PASS  390px · no horizontal overflow
        scrollWidth=390 against the 390px viewport this context asked for
        (window.innerWidth reports 390)
PASS  390px · the document itself does not scroll
        document scrollHeight=844, .app height=844, viewport=844
PASS  390px · every visible control is at least 44×44
        a.skip-link 168.3×44; button.theme-toggle 44×44;
        button.disclaimer-toggle 326.8×44; textarea.composer-input 270.8×44; button.btn 79.2×48.4
PASS  390px · composer font is at least 16px (no iOS focus-zoom)
PASS  layout-viewport path: composer stays above the keyboard
        composer bottom=420 .app height=420 visible viewport=420
PASS  visual-viewport path (iOS): shell follows the visible height
        --app-block-size=420px .app height=420 (layout viewport still 844px, as on iOS)
PASS  visual-viewport path: pinch-zoom releases the override
PASS  the summary lands in view, with the red flag on the first screen
```

Full transcript: [`docs/phone-check.txt`](docs/phone-check.txt).

Several of these checks were rewritten after an independent review found them vacuous — "every visible control is at least 44×44" passed when the selector matched *no* controls, and "the composer font is at least 16px" passed when there was no text field on the page, because `[].every(...)` is `true`. They now fail when they measure nothing, and the width-level scroller check no longer claims "exactly one scroller" while observing zero; that assertion lives in the multi-turn check, after the transcript is actually longer than the screen.

Three things that pass here were real defects measured on the previous layout, not hypotheticals:

- **The composer left the screen when the keyboard opened.** It was `position: sticky` at the bottom of a scrolling document — and being the last thing in that document, it had nothing to stick to. Measured bottom edge: 443px inside a 420px visible viewport. It is now a fixed row of a fixed-height shell.
- **The shell was not actually fixed-height.** `block-size: 100%` was resolving to `auto` because the mount point between `<body>` and the app had no height of its own, so the "fixed" shell measured 897px inside a 420px viewport. One missing link in the height chain silently undid the whole layout, and only measuring it in a browser showed that.
- **The chrome ate a third of the screen.** Measured across 320–390px, the header was 100–125px and the disclaimer 287–313px of an 844px phone — the conversation started below the halfway line. The header is now 44px, and the disclaimer is split by *function*: what is safety-critical (this is not a diagnosis; what to do in an emergency) stays visible in both languages at every size, and only the elaboration and provenance sit behind a disclosure.

Lighthouse's own `target-size` audit and the accessibility category both still pass at 100 after the redesign ([`docs/lighthouse.txt`](docs/lighthouse.txt)).

What this does **not** cover: a real notch and a real on-screen keyboard cannot be emulated headlessly. The safe-area insets and the viewport declarations are checked as *declarations* and reported as such, and the iOS `visualViewport` path is exercised by substituting the viewport object — the code runs, on a real phone it is untested. See Limitations.


## Do the checks have teeth?

Every claim above rests on a script printing `PASS`. The obvious question is whether those scripts can print anything else — and the honest answer, twice now, has been "not all of them". The first round of vacuous checks was found by reading. Reading is also how they came to be written that way, so it is not a method I am willing to rest the argument on.

`npm run mutation:check` ([`scripts/mutation-check.ts`](scripts/mutation-check.ts)) is the version that does not depend on my judgement. For each of 17 ways of deliberately breaking the app, it rebuilds, runs the real check script against the broken build, and requires a **named** check to go from `PASS` to `FAIL`:

```
--- mutation 3/17: the 512px icon is a fully transparent PNG of the correct size ---
    public/icons/icon-512.png · pwa:check · must turn red: "every declared icon
    downloads and decodes to a non-blank image"
    edit: replaced with a 512×512 RGBA PNG, every pixel alpha 0 (1096 bytes)
PASS  the 512px icon is a fully transparent PNG of the correct size
        "every declared icon downloads and decodes to a non-blank image" went
        PASS → FAIL, run exited 1; no other check was affected
```

The mutations are the real failure modes: the manifest loses `orientation: portrait` or asks for a browser tab; an icon becomes a valid, correctly-sized, entirely transparent PNG; the worker precaches one file fewer than it was told to, or answers 200 instead of 504 with the network gone; the theme toggle drops under 44px; the height chain breaks at `#app` exactly as it did before the phone redesign; the iOS visual-viewport sizer stops publishing a height; the document loses its `lang` attribute, which drops Lighthouse's accessibility category under its floor. Every source file is restored from an in-memory snapshot and then **re-read and compared byte for byte**, and the two receipts a mutant run would otherwise overwrite are snapshotted too. Full output: [`docs/mutation-check.txt`](docs/mutation-check.txt).

**It found three checks that survived a break they were supposed to catch.** The worst was `no horizontal overflow`, and it was measuring nothing at any of the four widths:

> When content overflows horizontally, Chrome's mobile emulation **widens the layout viewport to fit it**. Giving the composer a `min-inline-size` of 900px inside a 390px phone produced `window.innerWidth === 985`. So `scrollWidth <= innerWidth` compared two numbers that had grown together and passed, and "no element is wider than the viewport" compared a 900px textarea against 985 and found nothing. Four green lines, on an app two and a half screens wide.

Every width comparison is now made against the viewport the test context actually asked for, and the stretch itself is reported as its own failure. The other two survivors were a precache check that could not distinguish precaching from incidental caching (fixed by isolating `install()`, described above) and a mutation whose named owner was simply wrong — a broken height chain is invisible at full height, where the content fits either way, and is caught by six checks the moment the viewport shrinks.

What this does **not** establish: that the checks catch *every* breakage. Each listed probe discriminates against at least one concrete break, which is a much smaller claim, and the receipt ends with an explicit list of what the battery does not exercise — `walkthrough.ts` entirely, and several individual checks that no mutation isolates.

## Watch it being used

[![The intake in progress on a 390×844 phone viewport — press play for the full walkthrough](docs/video/walkthrough-poster.jpg)](docs/video/walkthrough.mp4)

**[▶ walkthrough.mp4](docs/video/walkthrough.mp4)** · 44.7s · 780×1688 portrait · also as [VP9/webm](docs/video/walkthrough.webm) · poster: [`walkthrough-poster.jpg`](docs/video/walkthrough-poster.jpg)

One continuous take, no cuts: a complete six-question intake ending in the doctor-facing summary, then a restart, then a chest-pain complaint that trips the red-flag layer and closes the intake. Both halves of the claim in one unbroken recording. It is produced by `npm run walkthrough` ([`scripts/walkthrough.ts`](scripts/walkthrough.ts)), which drives the **built** app in a real Chromium at a 390×844 portrait viewport with touch emulation and types the Arabic answers character by character, the way a patient would.

![Six frames of the walkthrough: the app on open, the safety disclosure expanded, a mid-intake conversation, the doctor-facing summary, the red-flag emergency message, and the escalated summary](docs/img/walkthrough-filmstrip.jpg)

The receipt ([`docs/walkthrough.txt`](docs/walkthrough.txt)) is ffprobe reading the delivered files, plus the timeline the script marked while recording:

```
VP9 / webm   vp9 780×1688 yuv420p 44.7s 1118 frames 2412 kB  docs/video/walkthrough.webm
H.264 / mp4  h264 780×1688 yuv420p 44.7s 1118 frames 2299 kB  docs/video/walkthrough.mp4
poster       mjpeg 780×1688 108 kB  cut from the mp4 at 0:11.8
PASS  the app really escalated while it was being recorded
        live DOM at the escalation beat: composer hidden=true disabled=true; red flags in the
        summary: ألم أو ضغط في الصدر · Chest pain or pressure [emergency]
PASS  a complete intake ran to its summary first, in the same take
        14 messages in the first conversation (6 answers), then 4 in the escalated one
PASS  the frame is not a 390px app padded into a 780px box
        bottom fifth of the frame: luma 7–255 (flat padding would be a single value)
```

Read those labels literally, because they were tightened after an independent review: the first two read the **live DOM** at the moment the camera is on it. They prove the app genuinely escalated and genuinely completed an intake while being recorded — they do not inspect the video's pixels. What links the two is that the take is continuous and unedited, which is a property of how the script runs rather than something an assertion can establish. The poster's provenance is now stated rather than dressed up as a check, because it is cut from the delivered mp4 by seeking into it, so comparing its dimensions to the video's could never have failed. Both encodings are decoded end to end (`ffmpeg -v error -f null -`) before the run reports success, and a broken file now produces a FAIL line instead of aborting the run and leaving the previous receipt in place.

That last check exists because the first version of this script produced a 780×1688 video with the app rendered 390×844 in one corner and the rest flat grey: Playwright's `recordVideo.size` only ever scales frames *down*, so asking for a larger size pads instead of upscaling. Nothing failed — the file had the right dimensions, the right duration and the right content. Reading the output back is what caught it, which is the same lesson as the browser-only bugs in Limitations. The fix is a browser-level device scale factor; the luma check is there so it cannot come back quietly. It rules out that padding regression and nothing more — an upscaled 390px frame would pass it too, which is why the label no longer says "the whole app at 2×".

## Quick start

```bash
git clone https://github.com/adhammomen/sanad.git && cd sanad
npm install
npx playwright install chromium   # one-time, ~150 MB — needed by every script below that drives a browser
npm run dev          # the live demo — open the printed localhost URL
npm test             # 1467 tests
npm run negation:sweep  # the adversarial negation corpus; exits non-zero on any false negation
npm run recall:sweep    # the recall corpus: per-rule recall and every miss; exits non-zero on any miss
npm run demo         # scripted intake + escalation in the terminal
npm run build        # emits dist/ including the service worker
npm run pwa:check    # installability + offline, verified in Chromium
npm run phone:check  # phone geometry at 320–430px, measured in Chromium
npm run lighthouse   # regenerate the Lighthouse receipt (fetches lighthouse via npx)
npm run mutation:check  # break the app 17 ways; require each check to notice (3–20 min)
npm run icons        # regenerate the app icons from src/pwa/icon.html
npm run walkthrough  # re-record the portrait walkthrough (needs ffmpeg on PATH)
```

No API keys are needed for the app itself: the default provider is the offline deterministic engine. `npm install`, `npm test`, `npm run demo`, `npm run build` and `npm run dev` need nothing else. `pwa:check`, `phone:check`, `shots`, `walkthrough`, `lighthouse` and `mutation:check` drive a real Chromium through Playwright, so they need the `npx playwright install chromium` step above; without it they stop at launch with Playwright's "Executable doesn't exist" error. `npm run lighthouse` and `npm run mutation:check` (which runs Lighthouse as one of its checks) reach the network to fetch a pinned Lighthouse.

Every script that measures or photographs "the built app" now runs `vite build` itself first, and every receipt opens with that build's content-hash fingerprint. `dist/` is gitignored, so a receipt that merely served whatever build happened to be sitting on disk was indistinguishable from a fresh one. That is not hypothetical tidiness: calling vite's `build()` *in-process* from these scripts silently tree-shook the service-worker registration out of the bundle, because `vite-node` runs with `NODE_ENV=development` and `if (import.meta.env.PROD)` therefore compiled to nothing. The app never registered a worker, and the check that should have caught it hung instead of failing. They shell out to the real CLI now, and every wait in `pwa:check` is bounded so it fails visibly rather than hanging.

## Screenshots

Generated by `npm run shots`, which builds the app, serves the build, and drives it in Chromium at a 390×844 phone viewport with touch emulation on — see [`scripts/shots.ts`](scripts/shots.ts). They are viewport captures, not full-page ones: the shell is exactly one screen tall and scrolls internally, so a full-page capture would show a screen no phone ever displays.

| Intake in progress (light) | Doctor-facing summary (dark) |
| --- | --- |
| ![Arabic RTL intake conversation in the light theme](docs/img/ui-intake-light.png) | ![Completed intake and structured clinical summary in the dark theme](docs/img/ui-summary-dark.png) |

![A chest-pain complaint escalating to emergency guidance, with the remaining intake steps marked as not reached](docs/img/ui-escalation-light.png)

## Defect record

The negation defects found in review, and the failing run that proved each, are in [`docs/NEGATION.md`](docs/NEGATION.md). The recall measurements are in [`docs/recall-sweep.txt`](docs/recall-sweep.txt).

## Provenance

The red-flag lexicon in `src/core/redflags.data.ts` was written fresh for this repository, from general clinical knowledge. It shares no entries with, and was not derived from, Ordium's production dialect lexicon or any other proprietary dataset.

## Related

This repo is the constructive half of a pair. Its critical counterpart is my [LLM Clinical Failure Gallery](https://github.com/adhammomen/failure-gallery): a curated, cited collection of ways LLMs fail on clinical questions, Arabic prompts foremost. The under-triage and over-reassurance failures documented there are exactly what sanad's red-flag layer is built to refuse: the gallery shows the failure mode, this repo shows a defensive design against it.

## Limitations

- The red-flag lexicon is a demo instrument, not a validated clinical triage tool. It is deliberately biased toward false positives.
- **Negation was wrong in the dangerous direction, many times.** Early versions recorded real emergencies as *denied*, among them "لا، عندي ألم في الصدر" (No, I have chest pain), a denial hedged with "ويمكن" (and maybe), a denial of *severe* chest pain, and "رجعت طبيعي، ومفيش اعوجاج في الوش" (back to normal, no facial droop, a textbook TIA). Each defect was reproduced red and closed, and every sentence is in the sweep. A red flag now counts as denied only when every clause of the message is built from closed word lists: the denial clause itself, every clause before it, and every clause after it. That deliberately over-escalates many genuine denials. The history, the red runs and every accepted over-escalation are in [`docs/NEGATION.md`](docs/NEGATION.md).
- **No list of phrasings can prove the rule holds.** Independent testers who were given only the design law and the engine each wrote 30 sentences meant to break it. Against successive versions they found 25, 30, 30 and then 34 (in 76 tries) false negations. Each batch was fixed red-then-green and added to the sweep, and each exposed a class the previous fix had missed: symptom-adjacent words in a statement, anything in an earlier clause, qualifiers hidden inside the closed lists themselves, and finally negators with a second reading ("لم" is also لِمَ, why; "ليس ألم" is "it is not pain"), emoji of doubt, and question marks the engine did not know. Those last fixes only remove ways to reach "denied", so they cannot add a false negation, but no fresh attack has been run against the final engine. The count has not fallen from round to round, so the next tester should be expected to find more. Three constructions the last tester flagged are still read as denials, verbatim: "بلا وجع في صدري" (read as "no ache in my chest", but Egyptian can also mean "never mind my chest pain"); "مفيش ألم في الصدر، لا" (a trailing "لا", which can retract the denial); and "لا يوجد ألم في الصدر", which differs from "لا، يوجد ألم" (no, there is pain) only by a comma. The sweep's "0 false negations" means zero on phrasings someone has already thought of. It is not a measured false-negation rate.
- Constructions the denial grammar does not cover, all of which escalate rather than deny: MSA/Levantine "ما عندي", "لا أشعر", "لم أشعر" and "ليس عندي"; any emoji; "من غير"; negation after the phrase; a denial in a question; any hedge, condition or time frame anywhere in the message; any clause before the denial that is not a plain statement of listed complaints (cough, fever, cold, phlegm, diarrhoea, itch, nausea…) or another denial; and any phrase that carries a qualifier, even when the qualifier is the rule's own threshold ("مفيش نزيف شديد"). The negation rules are hand-written by the author, a fourth-year medical student, and tested against phrasings by the author and by independent AI testers. No physician has reviewed the lexicon or the rules, and no native-speaker panel or real patient text has checked them.
- **Recall is measured on a corpus, and the corpus is small.** `npm run recall:sweep` runs 158 ordinary phrasings across all 13 rules ([`src/core/recall-corpus.data.ts`](src/core/recall-corpus.data.ts), receipt in [`docs/recall-sweep.txt`](docs/recall-sweep.txt)) and currently reports **158/158 (100.0%)**. That figure is 100% by construction, because every miss was added to the lexicon. The number that estimates recall on unseen text came earlier. Before any of this work, the lexicon matched 20 of the 158 (12.7%) ([`docs/recall-red.txt`](docs/recall-red.txt)). After it had been extended from the review and tuning phrasings, it matched 14 of 64 held-out phrasings (21.9%) that had not informed it ([`docs/recall-heldout.txt`](docs/recall-heldout.txt)). `recall:sweep` re-measures this from the tree on every run, by removing the phrases later added from those 64 (`HELD_OUT_PHRASES`), and with the current matcher it reports **17 of 64 held-out phrasings (26.6%)**; a test pins the figure quoted here to that computation. The three extra matches come from one matcher change made for a reviewer's phrasings, not the held-out set: a phrase that ends in an intensifier now accepts any other listed intensifier in that slot ("بنزف جامد" matches "بنزف كتير"). An independent reviewer's own 66 fresh phrasings, outside every set here, scored 24 of 66 (36.4%) against an earlier version of the lexicon; that sample is theirs and is not regenerated by any script in this repo. The held-out phrasings were written by the same author as the lexicon, so a stranger's phrasing is likely to do worse.
- A phrasing outside the corpus that the lexicon does not contain is a silent miss: no rule matches, so nothing escalates and nothing is recorded. Negation handling cannot compensate for a missing phrase. The held-out result says such misses are the common case, not the exception.
- Phrase matching tolerates intensifiers inside a phrase ("ألم جامد في صدري") only for a closed word list, and a phrase that ends in an intensifier accepts any other listed one ("خفقان جامد" matches "خفقان شديد"). Everything else is enumeration: one morphological step from a listed phrase is a silent miss. "برازي لونه أسود" (my stool is black in colour; "برازي أسود" is listed), "بستفرغ دم" (I'm vomiting blood; "استفرغت دم" is listed), "فقدت وعيي" (I lost my consciousness; "فقدت الوعي" is listed) and "رقبتي متصلبة" (my neck is stiff; "تصلب الرقبة" is listed) all match no rule.
- Dialect coverage is MSA + Egyptian only.
- The answer parsers are conservative pattern matchers, not NLU: unusual phrasings simply stay unparsed (the raw text is preserved for the summary rather than guessed at).
- The escalation message hardcodes Egypt's ambulance number (123); it is not localized for other countries.
- The interface is Arabic-first, not bilingual, and there is no language switcher. English appears in exactly three places: the always-visible not-medical-advice line, the elaboration behind the safety disclosure, and the secondary labels in the clinical summary for the clinician reading it. Everything a patient is asked, and everything they are told about their own symptoms, is Arabic only.
- Accessibility is built to spec (labelled polite log region, a separate assertive region for escalations, focus moved to the summary, skip link, reduced-motion support) and Lighthouse's accessibility category scores 100, but it has **not** been tested with an actual screen reader (NVDA/VoiceOver) or by a user who relies on one. Announcement *order and interruption* in particular — the whole point of the escalation region — is exactly what an automated audit cannot check.
- Contrast is AA in both themes by calculation, but only the light theme has been through a real browser audit: `index.html` ships `data-theme="light"`, so Lighthouse's `color-contrast` pass covers that theme alone. The dark palette is unverified by any committed receipt.
- No clinical data is persisted: a refresh starts a new intake, and nothing about a patient is written anywhere. The one thing that is stored is the theme preference (`localStorage`, `sanad:theme`). There is no export beyond copy-to-clipboard and no print stylesheet — the plain-text summary renderer produces a string for the clipboard, not a printable document. Offline capability means the *app* loads without a network; it does not mean an intake survives a reload.
- "Phone app" means an installable PWA, not a native build. There is no APK, no App Store binary, and no Capacitor wrapper — packaging one needs signing keys I do not have.
- Installability, offline and the phone layout were all verified in Chromium 151 on Linux at emulated phone viewports, **not on physical hardware**. iOS is the known gap: Safari has no install prompt at all (the user must pick "Add to Home Screen" by hand), it ignores `interactive-widget`, and it applies its own service-worker eviction policy. None of that has been tested on a real device.
- **No test in this repo has watched the app launch from a home screen.** `display: standalone` and `orientation: portrait` are asserted as manifest fields — which is what a browser consults when it installs — but the standalone launch itself, the absence of browser chrome, and the portrait lock are not observed anywhere. Chrome's CDP installability verdict cannot stand in for that either: in Chromium 151 it returns "no errors" for a blank page with no manifest, which `pwa:check` demonstrates with a negative control and then declines to count.
- The walkthrough video is a recording of **emulated** Chromium at a 390×844 viewport, not a screen capture of a physical handset. There is no on-screen keyboard in it, because headless Chromium has none to show — the keyboard behaviour is covered by `phone:check` instead. It has no audio and no captions; the Arabic on screen is the only narration.
- The safe-area insets (notch, home indicator) are verified only as *declarations* — that the app asks for `viewport-fit=cover` and consumes `env(safe-area-inset-*)` on all four edges. Headless Chromium has no cutout to emulate, so how it actually looks on a notched phone is unverified.
- The iOS keyboard path (`src/ui/viewport.ts`) is exercised by substituting a fake `visualViewport` into a real browser, which proves the code path and the resulting layout. It does not prove Safari's actual behaviour, which is known to be idiosyncratic when the keyboard opens.
- Landscape is functional but not designed for: below 520px of height the layout drops the subtitle and tightens the banner, and the transcript is left roughly 130px tall with the keyboard open. That is usable, not comfortable.
- `beforeinstallprompt` does not fire under automation — Chrome gates it behind a user-engagement heuristic — so the install *prompt* is unverified even though Chrome's installability verdict is clean. No custom in-app install button is offered, only the browser's own.
- The UI tests run in jsdom, which does not apply the stylesheet, the bidi algorithm, or an accessibility tree. At least nine real bugs have now passed a green suite and been caught only by running the built app in a browser and reading the output back: a composer that stayed live after an escalation; mis-ordered bilingual labels; `role="log"` on the transcript `<ol>` silently stripping its list semantics and orphaning every message (found by Lighthouse); every precached asset failing to match offline because the host answered `Vary: Origin` (found by cutting the network); a broken CSS height chain that left the "fixed-height" shell 897px tall in a 420px viewport; a composer whose bottom edge sat at 443px inside a 420px visible viewport once the keyboard opened; a disclosure chevron that pointed left instead of down because it was drawn with logical borders under `dir="rtl"`; a summary that opened two clipped lines into the bottom of the screen; and a recording that was the app padded into one corner of an otherwise flat grey frame. Treat the jsdom tests as logic coverage, not visual, semantic, or network coverage. That list is what has been found, not what exists.
- **The checking scripts have had defects of their own, found twice over.** Reading found the hollow installability probe and three assertions that passed on an empty set; `npm run mutation:check` then found three more that survived a break they were supposed to catch, including a horizontal-overflow check that was measuring nothing at all four widths. Both sets are described above rather than quietly fixed. The mutation battery is a floor, not a proof: it shows each listed check discriminates against **at least one** concrete break, and its receipt names what it does not exercise. A check with teeth can still miss a case, and `walkthrough.ts` is not covered by it at all.
- The verification scripts have themselves been wrong. An independent review of this repo found that the check the README leaned on hardest — Chrome's CDP installability verdict — could not fail, and that several geometry checks passed when they measured nothing at all. Both classes are fixed and are described where they are quoted above, but the general point stands: a receipt is only as good as its ability to come back red, and nothing here proves every remaining check can.

## License

MIT — see [LICENSE](LICENSE).
