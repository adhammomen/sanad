import { describe, expect, it } from 'vitest';
import { advance, createSession, type IntakeSession, type PertinentNegative } from './intake';
import { NEGATION_SWEEP_ALL } from './negation-sweep.data';
import { QUOTE_MAX_LENGTH } from './quote';
import { scanRedFlags, type RedFlagHit } from './redflags';
import { buildSummary, renderSummaryText, type ClinicalSummary } from './summary';

/*
 * The hard rule for pertinent negatives: a denial prints only together with
 * the patient's own words that produced it, byte for byte, and a denial
 * with no such words does not print at all. Pinned here for the plain-text
 * summary and in src/ui/summary-view.test.ts for the on-screen one.
 */

function run(answers: string[]): IntakeSession {
  let session = createSession();
  for (const answer of answers) session = advance(session, answer).session;
  return session;
}

/** Three neutral answers, so the fourth lands on "associated symptoms". */
const LEAD = ['عندي كحة ناشفة', 'بقالي يومين', '٤ من ١٠'];

const same = (a: string, b: string) => Buffer.from(a, 'utf8').equals(Buffer.from(b, 'utf8'));

interface PrintedDenial {
  line: string;
  quotes: Array<{ words: string; cutStart: boolean; cutEnd: boolean }>;
}

/**
 * Read the pertinent-negatives block back out of the rendered text. It is
 * the last block, and a quote may span lines when the answer does.
 */
function printedDenials(text: string): PrintedDenial[] {
  const HEAD = 'نفي صريح من المريض · Pertinent negatives (explicitly denied):\n';
  const at = text.indexOf(HEAD);
  const out: PrintedDenial[] = [];
  // A denial line anywhere before the block would break the rule too.
  for (const line of (at === -1 ? text : text.slice(0, at)).split('\n')) {
    if (line.includes('— denied')) out.push({ line, quotes: [] });
  }
  if (at === -1) return out;
  const block = text.slice(at + HEAD.length).replace(/\n$/, '');
  for (const item of block.split(/^(?= {2}• )/m)) {
    const nl = item.indexOf('\n');
    const line = nl === -1 ? item : item.slice(0, nl);
    const denial: PrintedDenial = { line, quotes: [] };
    out.push(denial);
    if (nl === -1) continue;
    for (const raw of item.slice(nl + 1).replace(/\n$/, '').split(/\n(?= {6}«)/)) {
      const m = /^ {6}«(… )?([\s\S]*?)( …)?»$/.exec(raw);
      if (m === null) throw new Error(`unexpected line under ${line}: ${raw}`);
      denial.quotes.push({ words: m[2]!, cutStart: m[1] !== undefined, cutEnd: m[3] !== undefined });
    }
  }
  return out;
}

/**
 * Every printed denial carries at least one quote, and every quote is the
 * patient's answer byte for byte, or, when marked as cut, an unaltered
 * slice of it that still denies the same flag on its own.
 */
function expectEveryDenialQuoted(session: IntakeSession, text: string): PrintedDenial[] {
  const denials = printedDenials(text);
  for (const denial of denials) {
    const neg = session.pertinentNegatives.find((n) => denial.line.includes(`${n.labelEn} — denied`));
    expect(neg, `printed denial with no record: ${denial.line}`).toBeDefined();
    expect(denial.quotes.length, `denial printed without a quote: ${denial.line}`).toBeGreaterThan(0);
    const answers = neg!.sources.map((s) => s.answer);
    for (const q of denial.quotes) {
      if (!q.cutStart && !q.cutEnd) {
        expect(answers.some((a) => same(a, q.words)), `quote is not the answer: «${q.words}»`).toBe(true);
        continue;
      }
      const source = answers.find((a) => a.includes(q.words));
      expect(source, `cut quote is not a slice of the answer: «${q.words}»`).toBeDefined();
      expect(source!.length).toBeGreaterThan(QUOTE_MAX_LENGTH);
      expect(source!.startsWith(q.words)).toBe(!q.cutStart);
      expect(source!.endsWith(q.words)).toBe(!q.cutEnd);
      expect(scanRedFlags(q.words).some((h) => h.ruleId === neg!.ruleId && h.negated)).toBe(true);
    }
  }
  return denials;
}

const chestPain = (): RedFlagHit => {
  const hit = scanRedFlags('مفيش ألم في الصدر')[0];
  if (hit === undefined) throw new Error('lexicon changed');
  return hit;
};

/** A summary built from a session the engine did not produce. */
function sessionWith(negatives: PertinentNegative[], answers: IntakeSession['answers']): IntakeSession {
  return { ...run(LEAD), answers: { ...run(LEAD).answers, ...answers }, pertinentNegatives: negatives };
}

describe('safety invariants: a denial prints only with the patient\'s own words', () => {
  it('never prints a denial without a quote, across every genuine denial in the negation sweep', () => {
    const denials = NEGATION_SWEEP_ALL.filter((c) => c.expect === 'negate');
    expect(denials.length).toBeGreaterThanOrEqual(50);
    for (const c of denials) {
      const session = run([...LEAD, c.text]);
      expect(session.status, c.text).toBe('active');
      const printed = expectEveryDenialQuoted(session, renderSummaryText(buildSummary(session)));
      const neg = session.pertinentNegatives.find((n) => n.ruleId === c.ruleId);
      expect(printed.some((d) => d.line.includes(`${neg?.labelEn} — denied`)), c.text).toBe(true);
    }
  });

  it('never prints a quote that differs from the Arabic answer by a byte', () => {
    // Diacritics, tatweel, hamza and shadda all differ from the matching
    // form the scan reads ("لا مفيش الم في الصدر والحمد لله").
    const answer = 'لا، مفيـــش أَلَم في الصّدر والحمد لله';
    const session = run([...LEAD, answer]);
    const summary = buildSummary(session);
    const quote = summary.pertinentNegatives[0]?.quotes[0];
    expect(quote?.stepId).toBe('associated');
    expect(same(quote?.text ?? '', answer)).toBe(true);

    const text = renderSummaryText(summary);
    const lines = text.split('\n');
    const at = lines.indexOf('  • ألم أو ضغط في الصدر · Chest pain or pressure — denied');
    expect(at).toBeGreaterThan(-1);
    expect(same(lines[at + 1] ?? '', `      «${answer}»`)).toBe(true);
    expect(text).not.toContain('«لا مفيش الم في الصدر');
    expectEveryDenialQuoted(session, text);
  });

  it('quotes an English answer byte for byte', () => {
    // The engine cannot produce this today: any Latin word in the message
    // escalates the denial.
    const typed = run([...LEAD, 'No chest pain. مفيش ألم في الصدر']);
    expect(typed.status).toBe('escalated');
    expect(renderSummaryText(buildSummary(typed))).not.toContain('— denied');

    // The renderer still has to quote one exactly if it ever does.
    const answer = 'No chest pain at all — none, ever.';
    const session = sessionWith([{ ...chestPain(), sources: [{ stepId: 'associated', answer }] }], {
      associated: answer,
    });
    const text = renderSummaryText(buildSummary(session));
    expect(text).toContain(`Chest pain or pressure — denied\n      «${answer}»\n`);
    expectEveryDenialQuoted(session, text);
  });

  it('shows each answer that denied the same flag, once per distinct answer, in order', () => {
    const first = 'عندي رشح، ومفيش ألم في الصدر';
    const second = 'لا، مفيش ألم في الصدر';
    const session = run([...LEAD, first, second, second]);
    expect(session.status).toBe('complete');
    expect(session.pertinentNegatives).toHaveLength(1);
    expect(session.pertinentNegatives[0]?.sources.map((s) => s.stepId)).toEqual([
      'associated',
      'history',
      'medications',
    ]);

    const summary = buildSummary(session);
    expect(summary.pertinentNegatives[0]?.quotes.map((q) => [q.stepId, q.text])).toEqual([
      ['associated', first],
      ['history', second],
    ]);
    const printed = expectEveryDenialQuoted(session, renderSummaryText(summary));
    expect(printed).toHaveLength(1);
    expect(printed[0]?.quotes.map((q) => q.words)).toEqual([first, second]);
  });

  it('suppresses a denial whose source answer is missing', () => {
    const cases: Array<[string, IntakeSession]> = [
      ['no source at all', sessionWith([{ ...chestPain(), sources: [] }], {})],
      [
        'the source step was never answered',
        sessionWith([{ ...chestPain(), sources: [{ stepId: 'history', answer: 'مفيش ألم في الصدر' }] }], {}),
      ],
      [
        'the stored answer is not the source text',
        sessionWith(
          [{ ...chestPain(), sources: [{ stepId: 'associated', answer: 'مفيش الم في الصدر' }] }],
          { associated: 'مفيش ألم في الصدر' },
        ),
      ],
      [
        'an empty source answer',
        sessionWith([{ ...chestPain(), sources: [{ stepId: 'associated', answer: '' }] }], { associated: '' }),
      ],
    ];
    for (const [why, session] of cases) {
      const summary = buildSummary(session);
      expect(summary.pertinentNegatives, why).toEqual([]);
      const text = renderSummaryText(summary);
      expect(text, why).not.toContain('— denied');
      expect(text, why).not.toContain('Pertinent negatives');
    }
  });

  it('suppresses only the unquoted denial when another one is quoted', () => {
    const quoted = run([...LEAD, 'مفيش ضيق في النفس']).pertinentNegatives;
    const session = sessionWith([{ ...chestPain(), sources: [] }, ...quoted], {
      associated: 'مفيش ضيق في النفس',
    });
    const text = renderSummaryText(buildSummary(session));
    expect(text).not.toContain('Chest pain or pressure — denied');
    expect(text).toContain('— denied\n      «مفيش ضيق في النفس»\n');
    expectEveryDenialQuoted(session, text);
  });

  it('never lets a renderer print a denial assembled without a quote', () => {
    const summary: ClinicalSummary = {
      ...buildSummary(run(LEAD)),
      pertinentNegatives: [
        { ...chestPain(), quotes: [] },
        { ...chestPain(), quotes: [{ stepId: 'associated', text: '', cutStart: false, cutEnd: false }] },
      ],
    };
    const text = renderSummaryText(summary);
    expect(text).not.toContain('— denied');
    expect(text).not.toContain('Pertinent negatives');
  });
});

describe('a long answer behind a denial', () => {
  const statement = 'عندي كحة، '.repeat(15);
  const denialLast = `${statement}ومفيش ألم في الصدر`;
  const denialFirst = `لا، مفيش ألم في الصدر، ${'ومفيش سخونية، ومفيش كحة، ومفيش رشح، '.repeat(4)}الحمد لله`;

  it('the fixtures are real denials longer than the limit', () => {
    for (const answer of [denialLast, denialFirst]) {
      expect(answer.length).toBeGreaterThan(QUOTE_MAX_LENGTH);
      expect(run([...LEAD, answer]).pertinentNegatives.map((n) => n.ruleId)).toEqual(['chest-pain']);
    }
  });

  it('is cut before the denial, keeping the denial clause and the words unaltered', () => {
    const session = run([...LEAD, denialLast]);
    const quote = buildSummary(session).pertinentNegatives[0]?.quotes[0];
    expect(quote?.cutStart).toBe(true);
    expect(quote?.cutEnd).toBe(false);
    expect(quote?.text.length).toBeLessThanOrEqual(QUOTE_MAX_LENGTH);
    expect(denialLast.endsWith(quote?.text ?? '∅')).toBe(true);
    expect(quote?.text).toContain('ومفيش ألم في الصدر');
    const text = renderSummaryText(buildSummary(session));
    expect(text).toContain(`      «… ${quote?.text}»\n`);
    expectEveryDenialQuoted(session, text);
  });

  it('is cut after the denial, keeping the negator with the symptom', () => {
    const session = run([...LEAD, denialFirst]);
    const quote = buildSummary(session).pertinentNegatives[0]?.quotes[0];
    expect(quote?.cutStart).toBe(false);
    expect(quote?.cutEnd).toBe(true);
    expect(denialFirst.startsWith(quote?.text ?? '∅')).toBe(true);
    expect(quote?.text).toContain('لا، مفيش ألم في الصدر');
    expectEveryDenialQuoted(session, renderSummaryText(buildSummary(session)));
  });

  it('is never cut at or under the limit', () => {
    const answer = 'عندي كحة، '.repeat(10) + 'ومفيش ألم في الصدر';
    expect(answer.length).toBeLessThanOrEqual(QUOTE_MAX_LENGTH);
    const quote = buildSummary(run([...LEAD, answer])).pertinentNegatives[0]?.quotes[0];
    expect(quote).toEqual({ stepId: 'associated', text: answer, cutStart: false, cutEnd: false });
  });
});

describe('the escalation layer is untouched', () => {
  it('escalating hits are exactly what the scan returns, with no quote attached', () => {
    const text = 'حاسس بألم في الصدر ومش قادر أتنفس';
    const session = run([text]);
    expect(session.status).toBe('escalated');
    expect(session.redFlags).toEqual(scanRedFlags(text).filter((h) => !h.negated));
    expect(session.redFlags.every((h) => !('sources' in h))).toBe(true);
  });

  it('a denied hit is the scan\'s hit plus its source, nothing else changed', () => {
    const text = 'عندي كحة بس مفيش ألم في الصدر';
    const [neg] = run([text]).pertinentNegatives;
    const { sources, ...hit } = neg!;
    expect(hit).toEqual(scanRedFlags(text).find((h) => h.negated));
    expect(sources).toEqual([{ stepId: 'chief-complaint', answer: text }]);
  });
});
