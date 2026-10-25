import { describe, expect, it } from 'vitest';
import { Conversation } from './conversation';
import { DISCLAIMER_AR, INTAKE_STEPS } from './intake';
import type { ModelProvider, ProviderContext } from './provider';
import { offlineProvider } from '../providers/offline';

const BENIGN_ANSWERS = [
  'عندي كحة ناشفة ومزعجة',
  'بقالي يومين',
  '4 من 10',
  'شوية تعب عام بس',
  'لا مفيش أمراض مزمنة',
  'مش باخد أدوية ومفيش حساسية',
];

/** A provider that answers every phrasable reply with a fixed string. */
function fixedProvider(text: string, calls?: ProviderContext[]): ModelProvider {
  return {
    id: 'fixed',
    labelEn: 'Fixed test provider',
    offline: true,
    async phrase(ctx) {
      calls?.push(ctx);
      return text;
    },
  };
}

describe('Conversation with the offline provider', () => {
  it('opens with the disclaimer followed by the first question', async () => {
    const conv = new Conversation(offlineProvider);
    const turn = await conv.start();

    expect(turn.map((m) => m.kind)).toEqual(['disclaimer', 'question']);
    expect(turn[0]?.textAr).toBe(DISCLAIMER_AR);
    expect(turn[1]?.textAr).toBe(INTAKE_STEPS[0]?.promptAr);
  });

  it('walks the full intake to a complete session and summary', async () => {
    const conv = new Conversation(offlineProvider);
    await conv.start();

    const kinds: string[] = [];
    for (const answer of BENIGN_ANSWERS) {
      const [reply] = await conv.send(answer);
      kinds.push(reply?.kind ?? '');
    }

    expect(kinds).toEqual([
      'question',
      'question',
      'question',
      'question',
      'question',
      'closing',
    ]);
    expect(conv.isOver()).toBe(true);
    expect(conv.getSession().status).toBe('complete');

    const summary = conv.summary();
    expect(summary.status).toBe('complete');
    expect(summary.fields.every((f) => f.answer !== null)).toBe(true);

    // Transcript: disclaimer + opening question, then 6 patient/assistant pairs.
    expect(conv.messages).toHaveLength(2 + BENIGN_ANSWERS.length * 2);
    expect(conv.messages.filter((m) => m.role === 'patient')).toHaveLength(6);
  });

  it('renders an escalation and keeps replying with the closing afterwards', async () => {
    const conv = new Conversation(offlineProvider);
    await conv.start();

    const [reply] = await conv.send('حاسس بألم جامد في صدري ومش قادر أتنفس');
    expect(reply?.kind).toBe('escalation');
    expect(conv.getSession().status).toBe('escalated');

    const [after] = await conv.send('طيب وبعدين؟');
    expect(after?.kind).toBe('closing');
  });

  it('reprompts on an empty patient message', async () => {
    const conv = new Conversation(offlineProvider);
    await conv.start();
    const [reply] = await conv.send('   ');
    expect(reply?.kind).toBe('reprompt');
    expect(conv.getSession().stepIndex).toBe(0);
  });

  it('refuses to start twice or to send before starting', async () => {
    const conv = new Conversation(offlineProvider);
    await expect(conv.send('أهلا')).rejects.toThrow('not started');
    await conv.start();
    await expect(conv.start()).rejects.toThrow('already started');
  });
});

describe('safety invariants against misbehaving providers', () => {
  it('never lets a provider phrase an escalation message', async () => {
    const calls: ProviderContext[] = [];
    const conv = new Conversation(fixedProvider('INJECTED', calls));
    await conv.start();

    const [reply] = await conv.send('حاسس بألم جامد في صدري ومش قادر أتنفس');
    expect(reply?.kind).toBe('escalation');
    expect(reply?.textAr).not.toBe('INJECTED');
    expect(reply?.textAr).toContain('123');
    // The provider was consulted for the opening question only.
    expect(calls.map((c) => c.engineReply.kind)).toEqual(['question']);
  });

  it('lets a provider re-phrase questions, and passes it the context', async () => {
    const calls: ProviderContext[] = [];
    const conv = new Conversation(fixedProvider('  سؤال مصاغ  ', calls));
    const turn = await conv.start();
    expect(turn[1]?.textAr).toBe('سؤال مصاغ');

    const [reply] = await conv.send('عندي كحة');
    expect(reply?.textAr).toBe('سؤال مصاغ');
    expect(calls[1]?.patientText).toBe('عندي كحة');
    expect(calls[1]?.session.answers['chief-complaint']).toBe('عندي كحة');
  });

  it('falls back to the engine text when the provider throws', async () => {
    const broken: ModelProvider = {
      id: 'broken',
      labelEn: 'Broken test provider',
      offline: true,
      async phrase() {
        throw new Error('backend down');
      },
    };
    const conv = new Conversation(broken);
    const turn = await conv.start();
    expect(turn[1]?.textAr).toBe(INTAKE_STEPS[0]?.promptAr);

    const [reply] = await conv.send('عندي كحة');
    expect(reply?.textAr).toBe(INTAKE_STEPS[1]?.promptAr);
  });

  it('falls back to the engine text when the provider returns blank', async () => {
    const conv = new Conversation(fixedProvider('   '));
    const turn = await conv.start();
    expect(turn[1]?.textAr).toBe(INTAKE_STEPS[0]?.promptAr);
  });
});
