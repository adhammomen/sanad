/**
 * Terminal walkthrough of the full stack: conversation controller +
 * offline provider + summary renderer. Run with `npm run demo`.
 *
 * Plays two scripted patients: a benign cough (full intake) and a chest
 * pain presentation (escalated on the first answer).
 */

import { Conversation, type ConversationMessage } from '../src/core/conversation';
import { renderSummaryText } from '../src/core/summary';
import { DEFAULT_PROVIDER_ID, getProvider } from '../src/providers';

function show(messages: ConversationMessage[]) {
  for (const m of messages) {
    const who = m.role === 'patient' ? 'المريض' : 'سند';
    console.log(`  ${who}: ${m.textAr}`);
  }
}

async function play(title: string, answers: string[]) {
  console.log(`\n=== ${title} ===`);
  const conv = new Conversation(getProvider(DEFAULT_PROVIDER_ID));
  show(await conv.start());
  for (const answer of answers) {
    if (conv.isOver()) break;
    console.log(`  المريض: ${answer}`);
    show(await conv.send(answer));
  }
  console.log('\n--- doctor-facing summary ---');
  console.log(renderSummaryText(conv.summary()));
}

await play('benign cough — full intake', [
  'عندي كحة ناشفة ومزعجة',
  'بقالي يومين',
  '4 من 10',
  'شوية تعب عام بس، ومفيش سخونية',
  'لا مفيش أمراض مزمنة',
  'مش باخد أدوية ومفيش حساسية',
]);

await play('chest pain — escalates immediately', [
  'حاسس بألم جامد في صدري ومش قادر أتنفس',
]);
