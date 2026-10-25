/**
 * Chat surface over the conversation controller.
 *
 * The UI holds no clinical logic of its own: it renders whatever messages
 * `Conversation` returns and asks it whether the intake is over. Escalation
 * text in particular is never composed here — it arrives already decided by
 * the engine, and this module only gives it an assertive live region and a
 * banner treatment so a screen-reader user hears it immediately.
 *
 * The shell is phone-first: a fixed-height column of header, disclaimer,
 * *one* scrolling region and a docked composer, rather than a document that
 * scrolls as a whole. That is the difference between an app and a page — on a
 * scrolling document the composer walks off the bottom of the screen the
 * moment the keyboard opens, which was measurably true here before this
 * layout (composer bottom 443px in a 420px visible viewport).
 *
 * Everything is built in JS from a single root element so the whole surface
 * can be mounted in a test and driven the way a patient drives it. The
 * standing not-medical-advice framing lives in the static header built here
 * *and* in a <noscript> block in index.html, so it is on screen even if this
 * script never runs.
 */

import { Conversation, type ConversationMessage } from '../core/conversation';
import { renderSummaryText } from '../core/summary';
import type { ModelProvider } from '../core/provider';
import { el } from './dom';
import { renderSummary } from './summary-view';
import {
  createThemeController,
  PREFERENCE_LABEL_AR,
  type DarkModeQuery,
  type ThemeController,
} from './theme';
import {
  createViewportSizer,
  systemVisualViewport,
  type VisualViewportLike,
  type ViewportSizer,
} from './viewport';

const SUMMARY_HEADING_ID = 'summary-heading';
const DISCLAIMER_MORE_ID = 'disclaimer-more';

/** Composer growth ceiling, in px — past this the textarea scrolls itself. */
const COMPOSER_MAX_BLOCK_SIZE = 132;

const ROLE_LABEL_AR: Record<ConversationMessage['role'], string> = {
  assistant: 'سند',
  patient: 'أنت',
};

/** Shown on the escalation message and read out by the assertive announcer. */
const ESCALATION_HEAD = '⚠ تنبيه — توجه للطوارئ';
const STATUS_THINKING = 'سند بيجهز السؤال الجاي…';
const STATUS_ENDED_ESCALATED = 'اتقفلت المحادثة. الملخص تحت.';
const STATUS_ENDED_COMPLETE = 'خلصت الأسئلة. الملخص تحت.';

/** Theme-button glyphs. Inline SVG, because an emoji is a font lottery. */
const THEME_ICON_PATH: Record<'system' | 'light' | 'dark', string> = {
  // A phone outline: "follow the device".
  system: 'M7 2h10a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Zm3 17h4',
  // A sun: disc plus eight rays.
  light:
    'M12 7a5 5 0 1 1 0 10 5 5 0 0 1 0-10ZM12 1v3m0 16v3M1 12h3m16 0h3' +
    'M4.2 4.2l2.1 2.1m11.4 11.4l2.1 2.1M19.8 4.2l-2.1 2.1M6.3 17.7l-2.1 2.1',
  // A crescent.
  dark: 'M21 13.2A9 9 0 1 1 10.8 3a7.2 7.2 0 0 0 10.2 10.2Z',
};

export interface MountOptions {
  provider: ModelProvider;
  /** Element that carries data-theme; defaults to <html>. */
  themeRoot?: HTMLElement;
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null;
  darkModeQuery?: DarkModeQuery | null;
  /**
   * Visible-viewport source for keyboard-aware sizing. Defaults to
   * `window.visualViewport`; pass a fake to drive it in a test.
   */
  visualViewport?: VisualViewportLike | null;
  /** Injected so tests can assert the copy path without a real clipboard. */
  writeClipboard?(text: string): Promise<void>;
}

export interface MountedApp {
  theme: ThemeController;
  viewport: ViewportSizer;
  /** Resolves once the opening turn has rendered. */
  ready: Promise<void>;
  /** Drive the composer exactly as a patient does; resolves when rendered. */
  send(text: string): Promise<void>;
  restart(): Promise<void>;
}

export function mountApp(root: HTMLElement, options: MountOptions): MountedApp {
  const { provider } = options;

  // ---- static shell -------------------------------------------------
  // 44×44 icon button, not a labelled pill: at 320px the old text button was
  // 151px of a 288px content row, and 39px tall — under the 44px touch
  // minimum. The label it used to show is now the accessible name.
  const themeIcon = svgIcon(THEME_ICON_PATH.system);
  const themeButton = el(
    'button',
    { type: 'button', class: 'theme-toggle', id: 'theme-toggle' },
    [themeIcon],
  );

  // The live region and the list are deliberately two elements. Putting
  // role="log" on the <ol> itself overrides its implicit list role, which
  // orphans every <li> — the messages stop being announced as "item 3 of 7"
  // and Lighthouse flags them as list items with no list. Wrapping keeps
  // both semantics.
  const transcript = el('ol', { class: 'transcript', id: 'transcript' });

  const transcriptRegion = el(
    'div',
    {
      class: 'transcript-region',
      role: 'log',
      'aria-live': 'polite',
      'aria-relevant': 'additions text',
      'aria-label': 'نص المحادثة',
    },
    [transcript],
  );

  // The scrolling region. Exactly one thing on the screen scrolls, and this
  // is it — the header, disclaimer and composer are fixed rows of the shell.
  // The inner block exists so a short conversation can be pushed to the
  // bottom with an auto margin; see .stream-inner in the stylesheet.
  const streamInner = el('div', { class: 'stream-inner' }, [transcriptRegion]);
  const stream = el('div', { class: 'stream', id: 'stream' }, [streamInner]);

  // The escalation announcer. An emergency instruction must interrupt, but the
  // two obvious ways to do that are both wrong:
  //   · role="alert" on the message <li> overrides its implicit listitem role
  //     and orphans it from the <ol> — the same defect fixed just above, and
  //     it would land on the one message that matters most;
  //   · an alert nested inside the polite role="log" above is announced
  //     unreliably, because assistive tech is already queueing that region.
  // So the escalation text is mirrored into a dedicated assertive region that
  // lives outside the log and holds nothing else. Off-screen, never focusable.
  const announcer = el('div', {
    class: 'visually-hidden',
    id: 'escalation-announcer',
    role: 'alert',
    'aria-live': 'assertive',
    'aria-atomic': 'true',
  });

  const input = el('textarea', {
    id: 'composer-input',
    name: 'message',
    rows: 1,
    placeholder: 'اكتب إجابتك هنا…',
    dir: 'auto',
    'aria-describedby': 'composer-hint',
    // Phone keyboard affordances: the return key reads "send" (which is what
    // it does here), sentence case for prose, and no autocomplete dropdown
    // over a symptom description.
    enterkeyhint: 'send',
    autocapitalize: 'sentences',
    autocomplete: 'off',
    spellcheck: 'false',
  });

  const sendButton = el('button', { type: 'submit', class: 'btn', text: 'إرسال' });

  const composer = el('form', { class: 'composer', id: 'composer', novalidate: true }, [
    el('label', { for: 'composer-input', text: 'إجابتك' }),
    input,
    sendButton,
  ]);

  const status = el('p', { class: 'status', id: 'status', role: 'status' });
  const composerHint = el('p', {
    class: 'visually-hidden',
    id: 'composer-hint',
    text: 'اضغط Enter للإرسال، وShift+Enter لسطر جديد.',
  });

  const summarySection = el('section', {
    class: 'summary',
    id: 'summary',
    'aria-labelledby': SUMMARY_HEADING_ID,
    hidden: true,
  });

  const copyButton = el('button', {
    type: 'button',
    class: 'btn btn-secondary',
    text: 'انسخ الملخص كنص',
  });
  const restartButton = el('button', {
    type: 'button',
    class: 'btn btn-secondary',
    text: 'ابدأ من جديد',
  });
  const summaryActions = el('div', { class: 'summary-actions' }, [copyButton, restartButton]);

  // The disclaimer is the one piece of chrome that must never be a tap away
  // from being read, and it used to cost 287px of an 844px phone screen — a
  // third of the app, permanently, before the patient saw a single question.
  // The split is by function, not by length: what is *safety-critical* (this
  // is not a diagnosis; here is what to do in an emergency) stays on screen
  // in both languages at every viewport size, and only the elaboration is
  // behind the disclosure.
  //
  // It also absorbs the provenance that used to sit in a page footer. On a
  // fixed-height shell every permanent row is height taken from the
  // conversation, and "which engine is running" is the least urgent thing on
  // the screen — but it is exactly what someone tapping "more" wants to know.
  const disclaimerMore = el('div', { class: 'disclaimer-more', id: DISCLAIMER_MORE_ID }, [
    el('p', {
      text: 'سند بينظم شكواك في ملخص تقدر توريه للدكتور — مش بيشخّص ومش بيوصف علاج.',
    }),
    el('p', {
      class: 'en',
      lang: 'en',
      text:
        'Sanad is a demo that structures a patient-reported complaint for a ' +
        'clinician to read. It does not diagnose or treat. In an emergency, go to ' +
        'the nearest emergency department.',
    }),
    el('p', { class: 'disclaimer-provenance' }, [
      'المحرك الحالي: ',
      el('span', { lang: 'en', dir: 'ltr', text: provider.labelEn }),
      provider.offline ? ' — يشتغل أوفلاين من غير مفاتيح API.' : ' — يحتاج اتصال بالشبكة.',
    ]),
    el('p', {
      class: 'disclaimer-provenance',
      text: 'عرض تقني (demo). مفيش أي بيانات بتتبعت لسيرفر — كل حاجة بتفضل في المتصفح.',
    }),
  ]);

  const disclaimerToggle = el(
    'button',
    {
      type: 'button',
      class: 'disclaimer-toggle',
      'aria-expanded': 'false',
      'aria-controls': DISCLAIMER_MORE_ID,
    },
    [
      el('strong', { text: 'ده مش تشخيص ومش نصيحة طبية.' }),
      el('span', { class: 'chevron', 'aria-hidden': 'true' }),
    ],
  );

  root.replaceChildren(
    el('a', { class: 'skip-link', href: '#composer-input', text: 'تخطَّ إلى كتابة الإجابة' }),
    el('div', { class: 'app' }, [
      el('header', { class: 'app-header' }, [
        el('div', { class: 'brand' }, [
          el('h1', { text: 'سند' }),
          el('p', { text: 'استقبال أعراض قبل زيارة الطبيب' }),
        ]),
        themeButton,
      ]),
      el('div', { class: 'disclaimer', role: 'note' }, [
        disclaimerToggle,
        el('p', {
          class: 'disclaimer-urgent',
          text: 'لو في أعراض خطيرة أو مقلقة، روح الطوارئ فورًا أو اتصل بالإسعاف (123 في مصر).',
        }),
        el('p', {
          class: 'en',
          lang: 'en',
          text: 'NOT MEDICAL ADVICE — a demo, not a diagnosis. In an emergency, go to the nearest emergency department.',
        }),
        disclaimerMore,
      ]),
      el('main', { class: 'app-main', id: 'main' }, [
        stream,
        announcer,
        status,
        composer,
        composerHint,
      ]),
    ]),
  );

  streamInner.append(summarySection);

  disclaimerMore.hidden = true;
  disclaimerToggle.addEventListener('click', () => {
    const expanded = disclaimerToggle.getAttribute('aria-expanded') === 'true';
    disclaimerToggle.setAttribute('aria-expanded', String(!expanded));
    disclaimerMore.hidden = expanded;
  });

  // ---- theme --------------------------------------------------------
  const theme = createThemeController({
    root: options.themeRoot ?? document.documentElement,
    storage: options.storage === undefined ? safeLocalStorage() : options.storage,
    darkModeQuery: options.darkModeQuery ?? systemDarkQuery(),
    onChange: (preference) => {
      // The button shows a glyph and *says* the label: the text that used to
      // sit in the header now lives in the accessible name and the tooltip,
      // so nothing is lost to a screen reader or a long-press.
      themeIcon.firstChild?.remove();
      themeIcon.append(svgPath(THEME_ICON_PATH[preference]));
      const label = `المظهر الحالي: ${PREFERENCE_LABEL_AR[preference]}. اضغط لتغييره.`;
      themeButton.setAttribute('aria-label', label);
      themeButton.setAttribute('title', label);
    },
  });
  themeButton.addEventListener('click', () => theme.cycle());


  // ---- conversation ---------------------------------------------------
  let conversation = new Conversation(provider);
  let busy = false;
  /** Whether the transcript is following the newest message. */
  let pinnedToEnd = true;

  /** Within this many px of the bottom still counts as "following". */
  const PIN_TOLERANCE = 24;
  stream.addEventListener('scroll', () => {
    pinnedToEnd = stream.scrollHeight - stream.scrollTop - stream.clientHeight <= PIN_TOLERANCE;
  });

  // ---- keyboard-aware height -----------------------------------------
  // Both paths re-pin the transcript, because either can be the one that
  // fires: on iOS the keyboard moves the visual viewport and leaves the
  // layout viewport alone, and `interactive-widget` does the reverse.
  const viewport = createViewportSizer({
    root: options.themeRoot ?? document.documentElement,
    viewport: options.visualViewport === undefined ? systemVisualViewport() : options.visualViewport,
    onResize: () => repinStream(),
  });
  globalThis.addEventListener?.('resize', () => repinStream());

  function appendMessage(message: ConversationMessage): void {
    const isEscalation = message.kind === 'escalation';
    const classes = ['msg', `msg-${message.role}`];
    if (message.kind === 'disclaimer') classes.push('msg-disclaimer');
    if (isEscalation) classes.push('msg-escalation');

    // No `role` here, on any message: an explicit role would replace the
    // implicit listitem one. The escalation interrupts via `announcer`.
    const item = el('li', { class: classes.join(' ') });
    item.append(el('span', { class: 'msg-role', text: ROLE_LABEL_AR[message.role] }));
    if (isEscalation) {
      item.append(el('strong', { class: 'escalation-head', text: ESCALATION_HEAD }));
    }
    item.append(el('span', { class: 'msg-text', dir: 'auto', text: message.textAr }));
    transcript.append(item);
    if (isEscalation) announcer.textContent = `${ESCALATION_HEAD}. ${message.textAr}`;
    scrollStreamToEnd();
  }

  /**
   * Pin the stream to its newest message. `scrollIntoView` was doing this
   * before, but with the whole document scrolling it moved the *page* — and
   * on a phone that pushed the composer around under the patient's thumb.
   * Now there is one scroll container and it is scrolled explicitly.
   */
  function scrollStreamToEnd(): void {
    stream.scrollTop = stream.scrollHeight;
    pinnedToEnd = true;
  }

  /**
   * Re-pin after the visible area changes — opening the keyboard halves the
   * screen, and without this the question you are answering is left scrolled
   * off the top. Someone who has deliberately scrolled back through the
   * transcript is left where they are.
   */
  function repinStream(): void {
    if (pinnedToEnd) scrollStreamToEnd();
  }

  /**
   * Grow the composer with its content instead of showing a drag handle:
   * a resize grip is a mouse affordance and does nothing useful on a phone.
   */
  function autosizeComposer(): void {
    input.style.height = 'auto';
    // jsdom reports 0 for every layout measurement; leaving the height unset
    // there keeps the stylesheet's min-block-size in charge.
    if (input.scrollHeight > 0) {
      input.style.height = `${Math.min(input.scrollHeight, COMPOSER_MAX_BLOCK_SIZE)}px`;
    } else {
      input.style.removeProperty('height');
    }
  }

  function setBusy(next: boolean): void {
    busy = next;
    input.disabled = next;
    sendButton.disabled = next;
    status.textContent = next ? STATUS_THINKING : '';
  }

  function showSummary(): void {
    const summary = conversation.summary();
    summarySection.replaceChildren(renderSummary(summary, SUMMARY_HEADING_ID), summaryActions);
    summarySection.hidden = false;
    // Hidden *and* inert: if a stylesheet regression ever leaves the
    // composer on screen after an escalation, it must still be dead rather
    // than silently swallowing what the patient types.
    composer.hidden = true;
    input.disabled = true;
    sendButton.disabled = true;
    status.textContent =
      summary.status === 'escalated' ? STATUS_ENDED_ESCALATED : STATUS_ENDED_COMPLETE;
    // Bring the summary to the *top* of the stream rather than letting focus
    // scroll it just barely into view: at the end of an intake the summary is
    // the content, and on a 390px screen "just barely in view" is a heading
    // and two clipped lines.
    scrollSummaryIntoView();
    summarySection
      .querySelector<HTMLElement>(`#${SUMMARY_HEADING_ID}`)
      ?.focus({ preventScroll: true });
  }

  function scrollSummaryIntoView(): void {
    const delta =
      summarySection.getBoundingClientRect().top - stream.getBoundingClientRect().top;
    stream.scrollTop += delta;
  }

  async function runTurn(action: () => Promise<ConversationMessage[]>): Promise<void> {
    setBusy(true);
    try {
      for (const message of await action()) appendMessage(message);
    } finally {
      setBusy(false);
    }
    if (conversation.isOver()) showSummary();
    else input.focus();
  }

  async function send(text: string): Promise<void> {
    if (conversation.isOver()) return;
    if (text.trim().length === 0) return;
    appendMessage({ role: 'patient', textAr: text });
    await runTurn(() => conversation.send(text));
  }

  composer.addEventListener('submit', (event) => {
    event.preventDefault();
    if (busy) return;
    const text = input.value;
    input.value = '';
    autosizeComposer();
    void send(text);
  });

  input.addEventListener('input', autosizeComposer);

  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      // jsdom (and older Safari) lack requestSubmit.
      if (typeof composer.requestSubmit === 'function') composer.requestSubmit();
      else composer.dispatchEvent(new Event('submit', { cancelable: true }));
    }
  });

  copyButton.addEventListener('click', () => {
    const text = renderSummaryText(conversation.summary());
    const write = options.writeClipboard ?? defaultClipboardWrite;
    void write(text).then(
      () => {
        status.textContent = 'اتنسخ الملخص.';
      },
      () => {
        status.textContent = 'المتصفح مش سامح بالنسخ — حدد النص وانسخه يدويًا.';
      },
    );
  });

  async function restart(): Promise<void> {
    conversation = new Conversation(provider);
    transcript.replaceChildren();
    // Leaving the old emergency text in the announcer would let a screen
    // reader re-read it over the first question of the new intake.
    announcer.textContent = '';
    summarySection.hidden = true;
    summarySection.replaceChildren();
    composer.hidden = false;
    input.value = '';
    autosizeComposer();
    await runTurn(() => conversation.start());
  }

  restartButton.addEventListener('click', () => void restart());

  // `send` pushes the patient message itself, so the controller's transcript
  // and the DOM stay in step; start() only ever yields assistant messages.
  const ready = runTurn(() => conversation.start());

  return { theme, viewport, ready, send, restart };
}

/** `<svg>` wrapper for the theme glyphs; stroked, so it follows currentColor. */
function svgIcon(d: string): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '22');
  svg.setAttribute('height', '22');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  // The button carries the accessible name; the glyph must not be announced.
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  svg.append(svgPath(d));
  return svg;
}

function svgPath(d: string): SVGPathElement {
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', d);
  return path;
}

function safeLocalStorage(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

function systemDarkQuery(): DarkModeQuery | null {
  if (typeof globalThis.matchMedia !== 'function') return null;
  return globalThis.matchMedia('(prefers-color-scheme: dark)');
}

async function defaultClipboardWrite(text: string): Promise<void> {
  const clipboard = globalThis.navigator?.clipboard;
  if (clipboard === undefined) throw new Error('clipboard unavailable');
  await clipboard.writeText(text);
}
