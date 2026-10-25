/**
 * Negation scope — a negator outside the phrase's clause never suppresses it.
 *
 * A false escalation costs a phone call; a false negation can cost a
 * life. So the rule under test is asymmetric: only an explicit negator
 * that governs the phrase inside the same clause may suppress a red flag,
 * and every ambiguous phrasing must escalate.
 */
import { describe, expect, it } from 'vitest';
import { advance, createSession } from './intake';
import { detectEscalations, scanRedFlags } from './redflags';

function escalatesFor(text: string, ruleId: string): boolean {
  return detectEscalations(text).some((h) => h.ruleId === ruleId);
}

/** Every phrasing the first engine recorded as a false negation. */
const CLAUSE_REPRODUCTIONS: Array<[string, string]> = [
  ['لا، عندي ألم في الصدر', 'chest-pain'],
  ['لا بس عندي ألم في صدري', 'chest-pain'],
  ['لا مفيش سخونية بس عايز أموت', 'suicidal-ideation'],
  ['زي ما قلت، ألم في صدري', 'chest-pain'],
  ['كل ما أمشي بيجيلي ألم في الصدر', 'chest-pain'],
  ['أول ما صحيت لقيت بوقي اتعوج', 'stroke-signs'],
  ['بعد ما أكلت حسيت بألم في صدري', 'chest-pain'],
  ['قبل ما أنام حسيت بضيق في التنفس', 'severe-dyspnea'],
  ['الألم لا يزول وعندي ألم في الصدر', 'chest-pain'],
  ['لا، بس عندي ألم في صدري', 'chest-pain'],
];

describe('a negator outside the phrase clause never suppresses it', () => {
  for (const [text, ruleId] of CLAUSE_REPRODUCTIONS) {
    it(`escalates: ${text}`, () => {
      expect(escalatesFor(text, ruleId)).toBe(true);
    });
  }
});

/** Genuine denials — these must still be recorded as pertinent negatives. */
const GENUINE_NEGATIONS: Array<[string, string]> = [
  ['مفيش ألم في صدري', 'chest-pain'],
  ['ما عنديش ألم في الصدر', 'chest-pain'],
  ['لا، مفيش ألم في صدري', 'chest-pain'],
  ['لا مفيش ألم في صدري', 'chest-pain'],
  ['عندي كحة بس مفيش ألم في الصدر', 'chest-pain'],
  ['عندي كحة ومفيش ألم في الصدر', 'chest-pain'],
  ['مش حاسس بألم في الصدر', 'chest-pain'],
  ['لا يوجد ألم في الصدر', 'chest-pain'],
  ['مفيش سخونية ولا ألم في الصدر', 'chest-pain'],
];

describe('genuine negations still suppress (no over-correction)', () => {
  for (const [text, ruleId] of GENUINE_NEGATIONS) {
    it(`records a pertinent negative: ${text}`, () => {
      const hit = scanRedFlags(text).find((h) => h.ruleId === ruleId);
      expect(hit).toBeDefined();
      expect(hit?.negated).toBe(true);
      expect(escalatesFor(text, ruleId)).toBe(false);
    });
  }
});

describe('clause scope through the intake state machine', () => {
  /** Answer the first three steps benignly, then give `answer` at step 4. */
  function atAssociatedStep(answer: string) {
    let session = createSession();
    for (const a of ['عندي كحة', 'بقالي يومين', '4 من 10']) {
      session = advance(session, a).session;
    }
    return advance(session, answer);
  }

  it('escalates "لا، بس عندي ألم في صدري" instead of recording a denial', () => {
    const { session, reply } = atAssociatedStep('لا، بس عندي ألم في صدري');
    expect(reply.kind).toBe('escalation');
    expect(session.status).toBe('escalated');
    expect(session.redFlags.map((h) => h.ruleId)).toContain('chest-pain');
    expect(session.pertinentNegatives.map((h) => h.ruleId)).not.toContain('chest-pain');
  });

  it('escalates "لا مفيش سخونية بس عايز أموت"', () => {
    const { session } = atAssociatedStep('لا مفيش سخونية بس عايز أموت');
    expect(session.status).toBe('escalated');
    expect(session.redFlags.map((h) => h.ruleId)).toContain('suicidal-ideation');
  });

  it('still continues on a genuine denial', () => {
    const { session, reply } = atAssociatedStep('لا، مفيش ألم في صدري');
    expect(reply.kind).toBe('question');
    expect(session.status).toBe('active');
    expect(session.pertinentNegatives.map((h) => h.ruleId)).toEqual(['chest-pain']);
  });
});
