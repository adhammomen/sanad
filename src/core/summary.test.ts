import { describe, expect, it } from 'vitest';
import { advance, createSession } from './intake';
import {
  buildSummary,
  formatDuration,
  formatSeverity,
  renderSummaryText,
} from './summary';

/** Walk answers through the intake machine and return the final session. */
function runIntake(answers: string[]) {
  let session = createSession();
  for (const answer of answers) {
    session = advance(session, answer).session;
  }
  return session;
}

const BENIGN_ANSWERS = [
  'عندي كحة ناشفة ومزعجة',
  'بقالي يومين',
  '4 من 10',
  'عندي رشح، ومفيش ألم في الصدر',
  'لا مفيش أمراض مزمنة',
  'مش باخد أدوية ومفيش حساسية',
];

describe('formatDuration', () => {
  it('handles singular, dual, 3–10 plural, and 11+ Arabic agreement', () => {
    expect(formatDuration({ value: 1, unit: 'day' })).toEqual({
      en: '1 day',
      ar: 'يوم واحد',
    });
    expect(formatDuration({ value: 2, unit: 'week' })).toEqual({
      en: '2 weeks',
      ar: 'أسبوعين',
    });
    expect(formatDuration({ value: 5, unit: 'day' })).toEqual({
      en: '5 days',
      ar: '٥ أيام',
    });
    expect(formatDuration({ value: 12, unit: 'hour' })).toEqual({
      en: '12 hours',
      ar: '١٢ ساعة',
    });
  });

  it('uses feminine agreement for hour and year singulars', () => {
    expect(formatDuration({ value: 1, unit: 'hour' }).ar).toBe('ساعة واحدة');
    expect(formatDuration({ value: 1, unit: 'year' }).ar).toBe('سنة واحدة');
  });
});

describe('formatSeverity', () => {
  it('renders the score out of ten in both scripts', () => {
    expect(formatSeverity(7)).toEqual({ en: '7/10', ar: '٧ من ١٠' });
    expect(formatSeverity(10)).toEqual({ en: '10/10', ar: '١٠ من ١٠' });
  });
});

describe('buildSummary — completed intake', () => {
  const summary = buildSummary(runIntake(BENIGN_ANSWERS));

  it('carries the session status and one field per intake step', () => {
    expect(summary.status).toBe('complete');
    expect(summary.fields.map((f) => f.id)).toEqual([
      'chief-complaint',
      'onset',
      'severity',
      'associated',
      'history',
      'medications',
    ]);
  });

  it('quotes every answer verbatim', () => {
    const byId = new Map(summary.fields.map((f) => [f.id, f]));
    expect(byId.get('chief-complaint')?.answer).toBe('عندي كحة ناشفة ومزعجة');
    expect(byId.get('medications')?.answer).toBe('مش باخد أدوية ومفيش حساسية');
  });

  it('attaches parsed values only to the fields that have them', () => {
    const byId = new Map(summary.fields.map((f) => [f.id, f]));
    expect(byId.get('onset')?.parsedEn).toBe('2 days');
    expect(byId.get('onset')?.parsedAr).toBe('يومين');
    expect(byId.get('severity')?.parsedEn).toBe('4/10');
    expect(byId.get('chief-complaint')?.parsedEn).toBeNull();
    expect(byId.get('associated')?.parsedEn).toBeNull();
  });

  it('surfaces the pertinent negative recorded mid-intake', () => {
    expect(summary.redFlags).toEqual([]);
    expect(summary.pertinentNegatives.map((h) => h.ruleId)).toContain('chest-pain');
  });
});

describe('buildSummary — escalated intake', () => {
  const summary = buildSummary(
    runIntake(['عندي صداع فظيع', 'من امبارح', 'حاسس بألم في الصدر كمان']),
  );

  it('marks the session escalated and lists the red flag', () => {
    expect(summary.status).toBe('escalated');
    expect(summary.redFlags.map((h) => h.ruleId)).toEqual(['chest-pain']);
  });

  it('keeps the answers given before escalation and nulls the rest', () => {
    const byId = new Map(summary.fields.map((f) => [f.id, f]));
    expect(byId.get('chief-complaint')?.answer).toBe('عندي صداع فظيع');
    expect(byId.get('severity')?.answer).toBe('حاسس بألم في الصدر كمان');
    expect(byId.get('associated')?.answer).toBeNull();
    expect(byId.get('medications')?.answer).toBeNull();
  });
});

describe('buildSummary — unparsed answers', () => {
  it('keeps the raw wording with no parsed value', () => {
    const summary = buildSummary(
      runIntake(['كحة', 'مش فاكر بصراحة', 'مش عارف أقيمه']),
    );
    const byId = new Map(summary.fields.map((f) => [f.id, f]));
    expect(byId.get('onset')?.answer).toBe('مش فاكر بصراحة');
    expect(byId.get('onset')?.parsedEn).toBeNull();
    expect(byId.get('severity')?.answer).toBe('مش عارف أقيمه');
    expect(byId.get('severity')?.parsedAr).toBeNull();
  });
});

describe('renderSummaryText', () => {
  it('renders a complete intake with header, framing, quotes, and negatives', () => {
    const text = renderSummaryText(buildSummary(runIntake(BENIGN_ANSWERS)));

    expect(text).toContain('SYMPTOM INTAKE SUMMARY');
    expect(text).toContain('Not a diagnosis. Not medical advice.');
    expect(text).toContain('ليس تشخيصًا وليس نصيحة طبية');
    expect(text).toContain('«عندي كحة ناشفة ومزعجة»');
    expect(text).toContain('= يومين · 2 days');
    expect(text).toContain('= ٤ من ١٠ · 4/10');
    expect(text).toContain('Pertinent negatives');
    expect(text).toContain('Chest pain or pressure — denied');
    expect(text).not.toContain('RED FLAGS');
    expect(text).not.toContain('undefined');
    expect(text).not.toContain('null');
  });

  it('renders an escalated intake with the red-flag block and not-reached markers', () => {
    const text = renderSummaryText(
      buildSummary(runIntake(['صداع', 'من امبارح', 'ألم في الصدر'])),
    );

    expect(text).toContain('RED FLAGS — intake escalated');
    expect(text).toContain('[emergency]');
    expect(text).toContain('not reached — intake escalated first');
    expect(text).not.toContain('undefined');
  });

  it('ends with exactly one trailing newline', () => {
    const text = renderSummaryText(buildSummary(runIntake(BENIGN_ANSWERS)));
    expect(text.endsWith('\n')).toBe(true);
    expect(text.endsWith('\n\n')).toBe(false);
  });
});
