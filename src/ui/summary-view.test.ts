// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { advance, createSession, type IntakeSession } from '../core/intake';
import { NEGATION_SWEEP_ALL } from '../core/negation-sweep.data';
import { scanRedFlags } from '../core/redflags';
import { buildSummary, type ClinicalSummary } from '../core/summary';
import { renderSummary } from './summary-view';

/*
 * The on-screen half of the hard rule pinned in
 * src/core/summary.denial-quote.test.ts: every denial on screen carries the
 * patient's own words, byte for byte, and one without them is not shown.
 * jsdom applies no bidi, so direction is pinned by markup; the browser
 * rendering is checked by `npm run shots`.
 */

function run(answers: string[]): IntakeSession {
  let session = createSession();
  for (const answer of answers) session = advance(session, answer).session;
  return session;
}

const LEAD = ['عندي كحة ناشفة', 'بقالي يومين', '٤ من ١٠'];

const same = (a: string, b: string) => Buffer.from(a, 'utf8').equals(Buffer.from(b, 'utf8'));

function render(summary: ClinicalSummary): HTMLElement {
  return renderSummary(summary, 'summary-heading');
}

/** Each denial on screen: its list item and the patient's words under it. */
function shownDenials(root: HTMLElement) {
  return [...root.querySelectorAll<HTMLLIElement>('.summary-negatives li')].map((li) => ({
    li,
    quotes: [...li.querySelectorAll<HTMLElement>('.denial-quote')].map((p) => ({
      p,
      words: p.querySelector('.patient-words')?.textContent ?? null,
    })),
  }));
}

/**
 * Every denial shown has at least one quote; every quote's words are the
 * answer byte for byte, or, when marked cut with an ellipsis, an unaltered
 * slice of it; «» and the ellipsis sit outside the words.
 */
function expectEveryDenialQuoted(session: IntakeSession, root: HTMLElement) {
  const shown = shownDenials(root);
  for (const { li, quotes } of shown) {
    const neg = session.pertinentNegatives.find((n) => li.textContent?.includes(`${n.labelEn} — denied`));
    expect(neg, `shown denial with no record: ${li.textContent}`).toBeDefined();
    expect(quotes.length, `denial shown without a quote: ${li.textContent}`).toBeGreaterThan(0);
    const answers = neg!.sources.map((s) => s.answer);
    for (const { p, words } of quotes) {
      expect(words).not.toBeNull();
      expect(p.getAttribute('dir')).toBe('auto');
      const cutStart = p.textContent!.startsWith('«… ');
      const cutEnd = p.textContent!.endsWith(' …»');
      expect(same(p.textContent!, `«${cutStart ? '… ' : ''}${words}${cutEnd ? ' …' : ''}»`)).toBe(true);
      if (!cutStart && !cutEnd) {
        expect(answers.some((a) => same(a, words!)), `quote is not the answer: «${words}»`).toBe(true);
      } else {
        const source = answers.find((a) => a.includes(words!));
        expect(source, `cut quote is not a slice of the answer: «${words}»`).toBeDefined();
        expect(source!.startsWith(words!)).toBe(!cutStart);
        expect(source!.endsWith(words!)).toBe(!cutEnd);
      }
    }
  }
  return shown;
}

const chestPain = () => scanRedFlags('مفيش ألم في الصدر')[0]!;

describe('safety invariants: a denial is shown only with the patient\'s own words', () => {
  it('never shows a denial without a quote, across every genuine denial in the negation sweep', () => {
    const denials = NEGATION_SWEEP_ALL.filter((c) => c.expect === 'negate');
    expect(denials.length).toBeGreaterThanOrEqual(50);
    for (const c of denials) {
      const session = run([...LEAD, c.text]);
      const shown = expectEveryDenialQuoted(session, render(buildSummary(session)));
      expect(shown.length, c.text).toBeGreaterThan(0);
    }
  });

  it('shows an Arabic denial byte for byte, right to left by its own words', () => {
    const answer = 'لا، مفيـــش أَلَم في الصّدر والحمد لله';
    const session = run([...LEAD, answer]);
    const root = render(buildSummary(session));
    const [denial] = expectEveryDenialQuoted(session, root);
    expect(denial?.li.textContent).toContain('ألم أو ضغط في الصدر');
    const [quote] = denial!.quotes;
    expect(same(quote!.words!, answer)).toBe(true);
    // The block resolves its direction from the words: the span must carry
    // no dir, or dir="auto" on the block skips it and falls back to LTR.
    expect(quote!.p.querySelector('.patient-words')?.hasAttribute('dir')).toBe(false);
    expect(quote!.p.firstChild?.textContent).toBe('«');
    expect(quote!.p.lastChild?.textContent).toBe('»');
  });

  it('shows an English answer byte for byte', () => {
    const answer = 'No chest pain at all — none, ever.';
    const session: IntakeSession = {
      ...run(LEAD),
      answers: { ...run(LEAD).answers, associated: answer },
      pertinentNegatives: [{ ...chestPain(), sources: [{ stepId: 'associated', answer }] }],
    };
    const [denial] = expectEveryDenialQuoted(session, render(buildSummary(session)));
    expect(denial?.quotes.map((q) => q.words)).toEqual([answer]);
    expect(denial?.quotes[0]?.p.getAttribute('dir')).toBe('auto');
  });

  it('shows each answer that denied the same flag once, in order, under one denial', () => {
    const first = 'عندي رشح، ومفيش ألم في الصدر';
    const second = 'لا، مفيش ألم في الصدر';
    const session = run([...LEAD, first, second, second]);
    const shown = expectEveryDenialQuoted(session, render(buildSummary(session)));
    expect(shown).toHaveLength(1);
    expect(shown[0]?.quotes.map((q) => q.words)).toEqual([first, second]);
  });

  it('does not show a denial whose source answer is missing', () => {
    const base = run(LEAD);
    for (const sources of [[], [{ stepId: 'history' as const, answer: 'مفيش ألم في الصدر' }]]) {
      const session: IntakeSession = { ...base, pertinentNegatives: [{ ...chestPain(), sources }] };
      const root = render(buildSummary(session));
      expect(root.querySelector('.summary-negatives')).toBeNull();
      expect(root.textContent).not.toContain('denied');
    }
  });

  it('never shows a denial assembled without a quote', () => {
    const summary: ClinicalSummary = {
      ...buildSummary(run(LEAD)),
      pertinentNegatives: [{ ...chestPain(), quotes: [] }],
    };
    const root = render(summary);
    expect(root.querySelector('.summary-negatives')).toBeNull();
  });

  it('marks a shortened quote with an ellipsis outside the patient\'s words', () => {
    const answer = `${'عندي كحة، '.repeat(15)}ومفيش ألم في الصدر`;
    const session = run([...LEAD, answer]);
    const [denial] = expectEveryDenialQuoted(session, render(buildSummary(session)));
    const quote = denial!.quotes[0]!;
    expect(quote.p.textContent?.startsWith('«… ')).toBe(true);
    expect(quote.words?.startsWith('…')).toBe(false);
    expect(answer.endsWith(quote.words!)).toBe(true);
  });
});
