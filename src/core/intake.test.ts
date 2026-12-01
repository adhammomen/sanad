import { describe, expect, it } from 'vitest';
import {
  advance,
  createSession,
  currentQuestion,
  INTAKE_STEPS,
  type IntakeSession,
} from './intake';

/** Walk answers through the machine, returning every intermediate result. */
function run(answers: string[]) {
  let session = createSession();
  const replies = [];
  for (const answer of answers) {
    const result = advance(session, answer);
    session = result.session;
    replies.push(result.reply);
  }
  return { session, replies };
}

const BENIGN_ANSWERS = [
  'عندي كحة ناشفة ومزعجة',
  'بقالي يومين',
  '4 من 10',
  'شوية تعب عام بس',
  'لا مفيش أمراض مزمنة',
  'مش باخد أدوية ومفيش حساسية',
];

describe('createSession / currentQuestion', () => {
  it('starts active at the chief complaint', () => {
    const session = createSession();
    expect(session.status).toBe('active');
    expect(currentQuestion(session)?.id).toBe('chief-complaint');
  });
});

describe('advance — happy path', () => {
  it('walks all steps and completes with a structured record', () => {
    const { session, replies } = run(BENIGN_ANSWERS);

    expect(session.status).toBe('complete');
    expect(replies.slice(0, -1).every((r) => r.kind === 'question')).toBe(true);
    expect(replies.at(-1)?.kind).toBe('closing');

    expect(session.answers['chief-complaint']).toBe('عندي كحة ناشفة ومزعجة');
    expect(session.answers['medications']).toBe('مش باخد أدوية ومفيش حساسية');
    expect(session.onset).toEqual({ value: 2, unit: 'day' });
    expect(session.severityScore).toBe(4);
    expect(session.redFlags).toEqual([]);
  });

  it('asks the steps in the declared order', () => {
    const { replies } = run(BENIGN_ANSWERS.slice(0, 3));
    expect(replies.map((r) => r.textAr)).toEqual([
      INTAKE_STEPS[1]?.promptAr,
      INTAKE_STEPS[2]?.promptAr,
      INTAKE_STEPS[3]?.promptAr,
    ]);
  });

  it('does not mutate the session it is given', () => {
    const before = createSession();
    const frozen = JSON.stringify(before);
    advance(before, 'عندي صداع خفيف');
    expect(JSON.stringify(before)).toBe(frozen);
  });
});

describe('advance — red-flag escalation', () => {
  it('escalates immediately on a red flag in the chief complaint', () => {
    const { session, replies } = run(['حاسس بألم في الصدر ومش قادر أتنفس']);
    expect(session.status).toBe('escalated');
    expect(replies[0]?.kind).toBe('escalation');
    expect(session.redFlags.map((h) => h.ruleId)).toContain('chest-pain');
    expect(replies[0]?.textAr).toContain('123');
  });

  it('escalates mid-flow and keeps earlier answers', () => {
    const { session, replies } = run([
      'عندي صداع من امبارح',
      'من امبارح',
      '5',
      'وكمان رجعت دم',
    ]);
    expect(session.status).toBe('escalated');
    expect(replies.at(-1)?.kind).toBe('escalation');
    expect(session.redFlags.map((h) => h.ruleId)).toContain('gi-bleeding');
    expect(session.answers['chief-complaint']).toBe('عندي صداع من امبارح');
    expect(session.severityScore).toBe(5);
  });

  it('uses the self-harm-specific message for mental-health flags', () => {
    const { replies } = run(['مش عايز أعيش']);
    expect(replies[0]?.kind).toBe('escalation');
    expect(replies[0]?.textAr).toContain('متفضلش لوحدك');
    expect(replies[0]?.textAr).not.toContain('123');
  });
});

describe('advance — pertinent negatives', () => {
  it('records a negated red flag and continues the intake', () => {
    const { session, replies } = run(['عندي كحة بس مفيش ألم في الصدر']);
    expect(session.status).toBe('active');
    expect(replies[0]?.kind).toBe('question');
    expect(session.pertinentNegatives.map((h) => h.ruleId)).toEqual(['chest-pain']);
  });

  it('does not duplicate the same negative across answers', () => {
    const { session } = run([
      'كحة ومفيش ألم في الصدر',
      'لا، مفيش ألم في الصدر',
    ]);
    expect(session.status).toBe('active');
    expect(
      session.pertinentNegatives.filter((h) => h.ruleId === 'chest-pain'),
    ).toHaveLength(1);
  });

  it('remembers every answer that denied it, exactly as typed', () => {
    const { session } = run([
      'كحة ومفيش ألم في الصدر',
      '  لا، مفيش ألم في الصدر  ',
    ]);
    expect(session.pertinentNegatives[0]?.sources).toEqual([
      { stepId: 'chief-complaint', answer: 'كحة ومفيش ألم في الصدر' },
      // The stored answer, which is the string the scan read.
      { stepId: 'onset', answer: 'لا، مفيش ألم في الصدر' },
    ]);
    expect(session.pertinentNegatives[0]?.sources[1]?.answer).toBe(session.answers['onset']);
  });
});

describe('advance — edge cases', () => {
  it('re-asks on an empty answer without advancing', () => {
    const session = createSession();
    const { session: after, reply } = advance(session, '   ');
    expect(reply.kind).toBe('reprompt');
    expect(after.stepIndex).toBe(0);
    expect(after.status).toBe('active');
  });

  it('keeps severity null when the answer does not parse', () => {
    const { session } = run(['صداع', 'من يومين', 'مش عارف أقيمه']);
    expect(session.severityScore).toBeNull();
    expect(session.answers['severity']).toBe('مش عارف أقيمه');
    expect(session.status).toBe('active');
  });

  it('returns the closing message when advanced after completion', () => {
    const { session } = run(BENIGN_ANSWERS);
    const { session: after, reply } = advance(session, 'وبعدين؟');
    expect(reply.kind).toBe('closing');
    expect(after).toBe(session);
  });

  it('currentQuestion is null once escalated or complete', () => {
    const escalated = run(['ألم في الصدر']).session;
    const complete = run(BENIGN_ANSWERS).session;
    expect(currentQuestion(escalated)).toBeNull();
    expect(currentQuestion(complete)).toBeNull();
  });
});

describe('session shape', () => {
  it('exposes the fields the summary layer will need', () => {
    const session: IntakeSession = run(BENIGN_ANSWERS).session;
    expect(Object.keys(session).sort()).toEqual(
      [
        'answers',
        'onset',
        'pertinentNegatives',
        'redFlags',
        'severityScore',
        'status',
        'stepIndex',
      ].sort(),
    );
  });
});
