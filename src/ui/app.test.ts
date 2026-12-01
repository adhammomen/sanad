// @vitest-environment jsdom
/**
 * Drives the real UI the way a patient does: type into the composer,
 * submit the form, read what appears. Nothing is stubbed except the
 * clipboard — the offline provider and the real engine run underneath.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mountApp, type MountedApp } from './app';
import { offlineProvider } from '../providers/offline';

let root: HTMLElement;

function mount(overrides: Partial<Parameters<typeof mountApp>[1]> = {}): MountedApp {
  root = document.createElement('div');
  document.body.replaceChildren(root);
  return mountApp(root, {
    provider: offlineProvider,
    themeRoot: document.documentElement,
    storage: null,
    darkModeQuery: null,
    ...overrides,
  });
}

const $ = <T extends HTMLElement>(selector: string): T => {
  const found = root.querySelector<T>(selector);
  if (found === null) throw new Error(`missing element: ${selector}`);
  return found;
};

const bubbles = (): string[] =>
  [...root.querySelectorAll('.transcript li')].map((li) => li.textContent ?? '');

/**
 * Type and submit, exactly as the patient would. Waits on transcript
 * growth rather than on the input re-enabling, because an escalation ends
 * the turn with the composer permanently disabled.
 */
async function type(text: string): Promise<void> {
  const before = bubbles().length;
  const input = $<HTMLTextAreaElement>('#composer-input');
  input.value = text;
  $<HTMLFormElement>('#composer').dispatchEvent(new Event('submit', { cancelable: true }));
  if (text.trim().length === 0) {
    await Promise.resolve();
    return;
  }
  await vi.waitFor(() => expect(bubbles().length).toBe(before + 2));
}

/** The six scripted answers of a benign intake. */
const BENIGN_INTAKE = [
  'عندي صداع من ناحية واحدة',
  'بقالي يومين',
  '٦ من ١٠',
  'شوية غثيان',
  'مفيش أمراض مزمنة',
  'مش بآخد أدوية',
];

beforeEach(() => {
  document.documentElement.removeAttribute('data-theme');
});

describe('opening turn', () => {
  it('shows the standing not-medical-advice banner before anything else', async () => {
    const app = mount();
    const banner = $('.disclaimer');
    expect(banner.textContent).toContain('مش تشخيص ومش نصيحة طبية');
    expect(banner.textContent).toContain('NOT MEDICAL ADVICE');
    await app.ready;
  });

  it('keeps the safety-critical half of the banner out of the disclosure', async () => {
    const app = mount();
    await app.ready;
    const more = $('.disclaimer-more');
    const toggle = $<HTMLButtonElement>('.disclaimer-toggle');

    // Collapsed by default — the banner cost a third of a 390×844 screen
    // before this. What stays visible is what a patient must not have to tap
    // for: "this is not a diagnosis", and what to do in an emergency.
    expect(more.hidden).toBe(true);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(toggle.textContent).toContain('مش تشخيص ومش نصيحة طبية');
    expect($('.disclaimer-urgent').textContent).toContain('روح الطوارئ فورًا');
    expect($('.disclaimer .en').textContent).toContain('NOT MEDICAL ADVICE');

    toggle.click();
    expect(more.hidden).toBe(false);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(more.textContent).toContain('مش بيشخّص ومش بيوصف علاج');
    // Provenance moved here from a page footer: on a fixed-height shell a
    // permanent footer row is height taken from the conversation.
    expect(more.textContent).toContain('Offline deterministic engine');
    expect(more.textContent).toContain('مفيش أي بيانات بتتبعت لسيرفر');

    toggle.click();
    expect(more.hidden).toBe(true);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
  });

  it('wires the disclosure button to the region it controls', async () => {
    const app = mount();
    await app.ready;
    const controls = $<HTMLButtonElement>('.disclaimer-toggle').getAttribute('aria-controls');
    expect(controls).toBe('disclaimer-more');
    expect(root.querySelector(`#${controls}`)).toBe($('.disclaimer-more'));
  });

  it('puts the transcript in a scrolling stream with the composer outside it', async () => {
    const app = mount();
    await app.ready;
    // The shell docks the composer as a sibling of the scroll container. If
    // the composer ever ends up *inside* the stream it scrolls away with the
    // conversation, which is exactly the bug this layout exists to fix.
    const stream = $('#stream');
    expect(stream.contains($('.transcript'))).toBe(true);
    expect(stream.contains($('#composer'))).toBe(false);
    expect($('.app-main').contains($('#composer'))).toBe(true);
  });

  it('opens with the disclaimer message then the first question', async () => {
    const app = mount();
    await app.ready;
    const messages = bubbles();
    expect(messages).toHaveLength(2);
    expect(messages[0]).toContain('مش بديل عن الاستشارة الطبية');
    expect(messages[1]).toContain('إيه اللي تاعبك');
  });

  it('is RTL-first and labels the transcript as a log', async () => {
    const app = mount();
    await app.ready;
    // The live region wraps the list rather than being the list: role="log"
    // on the <ol> would override its implicit list role and orphan every
    // <li>, so the messages stop being announced with list position.
    expect($('.transcript-region').getAttribute('role')).toBe('log');
    expect($('.transcript-region').getAttribute('aria-live')).toBe('polite');
    expect($('.transcript').tagName).toBe('OL');
    expect($('.transcript').hasAttribute('role')).toBe(false);
    expect($('#composer-input').getAttribute('dir')).toBe('auto');
    expect(root.querySelector('label[for="composer-input"]')).not.toBeNull();
  });
});

describe('answering', () => {
  it('echoes the patient message and asks the next question', async () => {
    const app = mount();
    await app.ready;
    await type('عندي صداع من ناحية واحدة');

    const messages = bubbles();
    expect(messages).toHaveLength(4);
    expect(messages[2]).toContain('عندي صداع من ناحية واحدة');
    expect(root.querySelectorAll('.msg-patient')).toHaveLength(1);
    expect(messages[3]).toContain('من إمتى');
  });

  it('ignores an empty submission instead of sending a blank turn', async () => {
    const app = mount();
    await app.ready;
    await type('   ');
    expect(bubbles()).toHaveLength(2);
  });

  it('clears the composer after sending', async () => {
    const app = mount();
    await app.ready;
    await type('عندي صداع');
    expect($<HTMLTextAreaElement>('#composer-input').value).toBe('');
  });
});

describe('red-flag escalation', () => {
  it('renders the escalation as an assertive alert and stops the intake', async () => {
    const app = mount();
    await app.ready;
    await type('حاسس بألم شديد في صدري ونفسي واقف');

    const last = [...root.querySelectorAll('.transcript li')].at(-1);
    expect(last?.classList.contains('msg-escalation')).toBe(true);
    expect(last?.textContent).toContain('توجه لأقرب قسم طوارئ');
    expect(last?.textContent).toContain('123');
    // The message itself carries no role: an explicit one would replace the
    // implicit listitem role and orphan it from the <ol>.
    expect(last?.hasAttribute('role')).toBe(false);
    // It interrupts through a dedicated assertive region instead, which is
    // outside the polite log so it is not queued behind it.
    const announcer = $('#escalation-announcer');
    expect(announcer.getAttribute('aria-live')).toBe('assertive');
    expect(announcer.closest('[role="log"]')).toBeNull();
    expect(announcer.textContent).toContain('توجه لأقرب قسم طوارئ');
    expect($('#composer').hidden).toBe(true);
    // Belt and braces: the input is inert too, not merely hidden.
    expect($<HTMLTextAreaElement>('#composer-input').disabled).toBe(true);
  });

  it('shows the summary with the red flag named and later steps marked not reached', async () => {
    const app = mount();
    await app.ready;
    await type('حاسس بألم شديد في صدري');

    const summary = $('#summary');
    expect(summary.hidden).toBe(false);
    expect(summary.querySelector('.summary-flags')?.textContent).toContain(
      'ألم أو ضغط في الصدر',
    );
    expect(summary.textContent).toContain('لم يصل الاستقبال لهذا السؤال');
    // The chief complaint the patient actually typed is quoted verbatim.
    expect(summary.textContent).toContain('«حاسس بألم شديد في صدري»');
  });
});

describe('completing the intake', () => {
  it('produces a summary carrying every answer and the parsed values', async () => {
    const app = mount();
    await app.ready;
    for (const answer of BENIGN_INTAKE) await type(answer);

    expect(bubbles().at(-1)).toContain('خلّصنا الأسئلة');
    const summary = $('#summary');
    expect(summary.hidden).toBe(false);
    expect(summary.querySelector('.summary-flags')).toBeNull();
    for (const answer of BENIGN_INTAKE) {
      expect(summary.textContent).toContain(`«${answer}»`);
    }
    expect(summary.textContent).toContain('يومين');
    expect(summary.textContent).toContain('٦ من ١٠');
  });

  it('prints each denial with the words the patient typed, on screen and in the copy', async () => {
    const writeClipboard = vi.fn(async (_text: string) => {});
    const app = mount({ writeClipboard });
    await app.ready;
    const denial = 'عندي غثيان، ومفيش ألم في الصدر';
    const answers = [...BENIGN_INTAKE.slice(0, 3), denial, ...BENIGN_INTAKE.slice(4)];
    for (const answer of answers) await type(answer);

    const item = $('#summary .summary-negatives li');
    expect(item.textContent).toContain('ألم أو ضغط في الصدر');
    expect(item.querySelector('.denial-quote .patient-words')?.textContent).toBe(denial);

    [...root.querySelectorAll<HTMLButtonElement>('.summary-actions .btn')]
      .find((b) => b.textContent?.includes('انسخ'))
      ?.click();
    await vi.waitFor(() => expect(writeClipboard).toHaveBeenCalledTimes(1));
    expect(writeClipboard.mock.calls[0]?.[0]).toContain(
      `Chest pain or pressure — denied\n      «${denial}»\n`,
    );
  });

  it('copies the plain-text summary for pasting into a chart note', async () => {
    const writeClipboard = vi.fn(async (_text: string) => {});
    const app = mount({ writeClipboard });
    await app.ready;
    for (const answer of BENIGN_INTAKE) await type(answer);

    const copy = [...root.querySelectorAll<HTMLButtonElement>('.summary-actions .btn')].find(
      (b) => b.textContent?.includes('انسخ'),
    );
    copy?.click();

    await vi.waitFor(() => expect(writeClipboard).toHaveBeenCalledTimes(1));
    const copied = writeClipboard.mock.calls[0]?.[0] ?? '';
    expect(copied).toContain('SYMPTOM INTAKE SUMMARY');
    expect(copied).toContain('«بقالي يومين»');
  });

  it('reports a copy failure instead of silently doing nothing', async () => {
    const app = mount({ writeClipboard: () => Promise.reject(new Error('denied')) });
    await app.ready;
    for (const answer of BENIGN_INTAKE) await type(answer);

    [...root.querySelectorAll<HTMLButtonElement>('.summary-actions .btn')]
      .find((b) => b.textContent?.includes('انسخ'))
      ?.click();

    await vi.waitFor(() => expect($('#status').textContent).toContain('انسخه يدويًا'));
  });

  it('restarts into a fresh conversation', async () => {
    const app = mount();
    await app.ready;
    await type('حاسس بألم شديد في صدري');
    expect($('#summary').hidden).toBe(false);

    await app.restart();

    expect($('#summary').hidden).toBe(true);
    expect($('#composer').hidden).toBe(false);
    expect(bubbles()).toHaveLength(2);
    expect(root.querySelector('.msg-escalation')).toBeNull();
    // Otherwise the old emergency text is re-announced over the new intake's
    // first question.
    expect($('#escalation-announcer').textContent).toBe('');
  });
});

describe('theme toggle', () => {
  it('cycles the theme and keeps its accessible label in step', async () => {
    const app = mount();
    await app.ready;
    const button = $<HTMLButtonElement>('#theme-toggle');
    expect(document.documentElement.dataset['theme']).toBe('light');
    // The button shows a glyph, so the label it used to print is now its
    // accessible name — that is the thing that has to stay in step.
    expect(button.getAttribute('aria-label')).toContain('حسب النظام');
    expect(button.getAttribute('title')).toContain('حسب النظام');

    button.click();
    expect(button.getAttribute('aria-label')).toContain('فاتح');

    button.click();
    expect(document.documentElement.dataset['theme']).toBe('dark');
    expect(app.theme.preference()).toBe('dark');
  });

  it('keeps the glyph decorative so the name is announced once', async () => {
    const app = mount();
    await app.ready;
    const icon = $<HTMLElement>('#theme-toggle svg');
    expect(icon.getAttribute('aria-hidden')).toBe('true');
    expect(icon.getAttribute('focusable')).toBe('false');
    expect($<HTMLButtonElement>('#theme-toggle').textContent).toBe('');
  });
});
