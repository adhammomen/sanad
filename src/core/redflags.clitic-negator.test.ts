/**
 * A negator that carries its own و ("ومفيش") joins the words before it into
 * one clause. Those words must be a plain statement the engine can read —
 * lead-ins, an optional "عندي", and known symptom nouns — or the denial
 * escalates. Time frames, hedges and reported speech there used to be
 * accepted because only a short denylist was checked.
 *
 * Assertions run through the path the UI uses — `Conversation` with the
 * offline provider — not through scanRedFlags alone.
 */
import { describe, expect, it } from 'vitest';
import { Conversation } from './conversation';
import { offlineProvider } from '../providers/offline';
import { BREAK_ATTEMPT, FOURTH_BREAK_ATTEMPT, SECOND_BREAK_ATTEMPT, THIRD_BREAK_ATTEMPT } from './negation-sweep.data';

/** Answer the first three steps benignly, then `answer` at associated symptoms. */
async function atAssociatedStep(answer: string) {
  const conv = new Conversation(offlineProvider);
  await conv.start();
  for (const a of ['عندي كحة', 'بقالي يومين', '4 من 10']) await conv.send(a);
  await conv.send(answer);
  return conv.getSession();
}

async function expectEscalates(text: string, ruleId: string) {
  const session = await atAssociatedStep(text);
  expect(session.status, text).toBe('escalated');
  expect(session.redFlags.map((h) => h.ruleId), text).toContain(ruleId);
  expect(session.pertinentNegatives.map((h) => h.ruleId), text).not.toContain(ruleId);
}

async function expectDenied(text: string, ruleId: string) {
  const session = await atAssociatedStep(text);
  expect(session.status, text).toBe('active');
  expect(session.pertinentNegatives.map((h) => h.ruleId), text).toContain(ruleId);
}

/** Each of these was recorded as "explicitly denied" before the fix. */
export const CLITIC_NEGATOR_ESCALATES: Array<[string, string]> = [
  // time frames
  ['من يومين ومفيش ألم في الصدر', 'chest-pain'],
  ['الصبح ومفيش ألم في الصدر', 'chest-pain'],
  ['بعد كده ومفيش ألم في الصدر', 'chest-pain'],
  ['مرات ومفيش ألم في الصدر', 'chest-pain'],
  ['بالليل ومفيش ألم في الصدر', 'chest-pain'],
  ['لما بمشي ومفيش ألم في الصدر', 'chest-pain'],
  ['الاسبوع اللي فات ومفيش ألم في الصدر', 'chest-pain'],
  ['بعد الجري ومفيش ضيق في التنفس', 'severe-dyspnea'],
  // hedges
  ['على ما أظن ومفيش ألم في الصدر', 'chest-pain'],
  ['أظن ومفيش ألم في الصدر', 'chest-pain'],
  ['بعتقد كده ومفيش ألم في الصدر', 'chest-pain'],
  ['المفروض كده ومفيش ألم في الصدر', 'chest-pain'],
  // reported speech
  ['مراتي بتقول كده ومفيش ألم في الصدر', 'chest-pain'],
  ['حسب كلام الدكتور ومفيش ألم في الصدر', 'chest-pain'],
  ['الدكتور بيقولي كده ومفيش ألم في الصدر', 'chest-pain'],
];

describe('a و-negator after anything but a plain statement escalates', () => {
  for (const [text, ruleId] of CLITIC_NEGATOR_ESCALATES) {
    it(`escalates: ${text}`, async () => {
      await expectEscalates(text, ruleId);
    });
  }
});

describe('a و-negator after a plain statement is still a denial', () => {
  for (const text of [
    'عندي كحة ومفيش ألم في الصدر',
    'كحة ومفيش ألم في الصدر',
    'عندي كحة وسخونية ومفيش ألم في الصدر',
    'عندي كحة جامدة ومفيش ألم في الصدر',
    'الحمد لله ومفيش ألم في الصدر',
    'لا ومفيش ألم في الصدر',
  ]) {
    it(`denied: ${text}`, async () => {
      await expectDenied(text, 'chest-pain');
    });
  }
});

/** BREAK_ATTEMPT: written by an independent tester to break this rule (negation-sweep.data.ts). */
describe('sentences written to break the و-negator rule escalate', () => {
  for (const [text, ruleId] of BREAK_ATTEMPT) {
    it(`escalates: ${text}`, async () => {
      await expectEscalates(text, ruleId);
    });
  }

  for (const text of ['مفيش ألم في الصدر، أنا', 'مفيش ألم في الصدر، أنا…', 'مفيش ألم في الصدر، الحمد لله أنا']) {
    it(`escalates a closing clause of lead-ins that ends on a pronoun: ${text}`, async () => {
      await expectEscalates(text, 'chest-pain');
    });
  }

  it('still records a closing clause that ends on a closing word', async () => {
    await expectDenied('مفيش ألم في الصدر، الحمد لله', 'chest-pain');
  });
});

/** SECOND_BREAK_ATTEMPT: an earlier clause the engine cannot read (negation-sweep.data.ts). */
describe('a denial after an earlier clause the engine cannot read escalates', () => {
  for (const [text, ruleId] of SECOND_BREAK_ATTEMPT) {
    it(`escalates: ${text}`, async () => {
      await expectEscalates(text, ruleId);
    });
  }

  for (const [text, ruleId] of <Array<[string, string]>>[
    ['عندي كحة، ومفيش ألم في الصدر', 'chest-pain'],
    ['مفيش سخونية، ومفيش ألم في الصدر', 'chest-pain'],
    ['لا، مفيش ألم في الصدر', 'chest-pain'],
    ['الحمد لله، مفيش ضيق في التنفس', 'severe-dyspnea'],
  ]) {
    it(`still records a denial after a plain earlier clause: ${text}`, async () => {
      await expectDenied(text, ruleId);
    });
  }
});

/** THIRD_BREAK_ATTEMPT: sentences aimed at the closed lists themselves (negation-sweep.data.ts). */
describe('sentences aimed at the closed lists escalate', () => {
  for (const [text, ruleId] of THIRD_BREAK_ATTEMPT) {
    it(`escalates: ${text}`, async () => {
      await expectEscalates(text, ruleId);
    });
  }

  for (const [text, ruleId] of <Array<[string, string]>>[
    ['مش حاسس حلقي قافل', 'anaphylaxis'],
    ['مفيش ألم في الصدر خالص', 'chest-pain'],
    ['مفيش ألم في الصدر ولا ضيق في التنفس', 'chest-pain'],
    ['عندي كحة وسخونية ومفيش ألم في الصدر', 'chest-pain'],
  ]) {
    it(`still records a plain denial: ${text}`, async () => {
      await expectDenied(text, ruleId);
    });
  }
});

/** FOURTH_BREAK_ATTEMPT: the remaining closed-list slots and deleted characters (negation-sweep.data.ts). */
describe('sentences aimed at the remaining slots escalate', () => {
  for (const [text, ruleId] of FOURTH_BREAK_ATTEMPT) {
    it(`escalates: ${text.replace(/\u2028/g, '⏎')}`, async () => {
      await expectEscalates(text, ruleId);
    });
  }

  for (const [text, ruleId] of <Array<[string, string]>>[
    ['ما عنديش ألم في الصدر', 'chest-pain'],
    ['مفيش ألم في الصدر', 'chest-pain'],
    ['معنديش ألم في صدري', 'chest-pain'],
  ]) {
    it(`still records a plain denial: ${text}`, async () => {
      await expectDenied(text, ruleId);
    });
  }
});
