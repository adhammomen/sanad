/**
 * Hedged, qualified and unfinished denials.
 *
 * Every sentence here reached the doctor summary as "explicitly denied"
 * while the patient was hedging, time-framing, qualifying or trailing off.
 * The rule under test is the clause rule: only an explicit negator that
 * governs the phrase inside the same clause suppresses escalation, and
 * anything the engine cannot read as a clean denial escalates.
 *
 * Assertions run through the path the UI uses — `Conversation` with the
 * offline provider — not through scanRedFlags alone.
 */
import { describe, expect, it } from 'vitest';
import { Conversation } from './conversation';
import { scanRedFlags } from './redflags';
import { offlineProvider } from '../providers/offline';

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

/**
 * A hedge or time word before the negator, with and without a و
 * clitic. Before the fix the clitic alone flipped each of these to a denial.
 */
const HEDGED: string[] = [
  'يمكن مفيش ألم في الصدر',
  'ويمكن مفيش ألم في الصدر',
  'امبارح مفيش ألم في الصدر',
  'وامبارح مفيش ألم في الصدر',
  'الأول مفيش ألم في الصدر',
  'والأول مفيش ألم في الصدر',
  'ياريت مفيش ألم في الصدر',
  'وياريت مفيش ألم في الصدر',
  'افتكرت مفيش ألم في الصدر',
  'وافتكرت مفيش ألم في الصدر',
  'شكلي مفيش ألم في الصدر',
  'وشكلي مفيش ألم في الصدر',
  'ساعتها مفيش ألم في الصدر',
  'وساعتها مفيش ألم في الصدر',
  'زمان مفيش ألم في الصدر',
  'وزمان مفيش ألم في الصدر',
  'غالبا مفيش ألم في الصدر',
  'وغالبا مفيش ألم في الصدر',
  'وقتها مفيش ألم في الصدر',
  'ووقتها مفيش ألم في الصدر',
  // the hedge in its own clause, or before a negator that carries the clitic
  'يمكن، مفيش ألم في الصدر',
  'وقتها، مفيش ألم في الصدر',
  'يمكن ومفيش ألم في الصدر',
  'امبارح ومفيش ألم في الصدر',
];

describe('a hedge or time word before the negator escalates', () => {
  for (const text of HEDGED) {
    it(`escalates: ${text}`, async () => {
      await expectEscalates(text, 'chest-pain');
    });
  }

  it('still records the clitic-negator denial after an assertion', async () => {
    await expectDenied('عندي كحة ومفيش ألم في الصدر', 'chest-pain');
  });

  it('still records an oath-led denial', async () => {
    await expectDenied('والله مفيش ألم في الصدر', 'chest-pain');
  });
});

/** A denial of the *qualified* symptom is not a denial of the symptom. */
const QUALIFIED: Array<[string, string]> = [
  ['مفيش ألم شديد في الصدر', 'chest-pain'],
  ['ما عنديش ألم شديد في الصدر', 'chest-pain'],
  ['مبحسش بألم جامد في صدري', 'chest-pain'],
  ['مفيش سخونية ولا ألم جامد في الصدر', 'chest-pain'],
];

describe('an intensifier skipped inside a denied phrase escalates', () => {
  for (const [text, ruleId] of QUALIFIED) {
    it(`escalates: ${text}`, async () => {
      await expectEscalates(text, ruleId);
    });
  }

  // A phrase that carries its own qualifier is not denied either: "no
  // sudden severe headache" says there is a headache.
  it('escalates a denial whose lexicon phrase itself carries the intensifier', async () => {
    await expectEscalates('معنديش صداع مفاجئ شديد', 'thunderclap-headache');
  });
});

/** A trailing "but…" after a denial is an unfinished retraction. */
const TRAILING: string[] = [
  'مفيش ألم في الصدر بس',
  'مفيش ألم في الصدر لكن',
  'مفيش ألم في الصدر خالص بس',
  'مفيش ألم في الصدر ولكن',
  'مفيش ألم في الصدر بس…',
];

describe('a trailing بس / لكن after a denial escalates', () => {
  for (const text of TRAILING) {
    it(`escalates: ${text}`, async () => {
      await expectEscalates(text, 'chest-pain');
    });
  }

  it('still records a denial led by بس', async () => {
    await expectDenied('عندي كحة بس مفيش ألم في الصدر', 'chest-pain');
  });

  it('still records a denial closed by "بس الحمد لله"', async () => {
    await expectDenied('مفيش ألم في الصدر بس الحمد لله', 'chest-pain');
  });
});

/**
 * A lexicon phrase that ends in an intensifier ("خفقان شديد", "مغص جامد")
 * accepts any other intensifier from the closed list in that slot.
 */
const SIBLING_INTENSIFIER: Array<[string, string]> = [
  ['خفقان جامد', 'severe-palpitations'],
  ['مغص فظيع', 'severe-abdominal-pain'],
  ['ألم رهيب في بطني', 'severe-abdominal-pain'],
  ['دقات قلبي سريعة أوي', 'severe-palpitations'],
  ['نزيف رهيب', 'severe-bleeding'],
];

describe('a sibling intensifier in a phrase that ends in one still matches', () => {
  for (const [text, ruleId] of SIBLING_INTENSIFIER) {
    it(`escalates: ${text}`, async () => {
      await expectEscalates(text, ruleId);
    });
  }

  it('escalates a denial of the phrase with a sibling intensifier', async () => {
    await expectEscalates('معنديش خفقان جامد', 'severe-palpitations');
  });

  it('does not let "خالص" (at all) stand in for an intensifier', () => {
    expect(scanRedFlags('معنديش خفقان خالص').find((h) => h.ruleId === 'severe-palpitations')).toBeUndefined();
  });
});
