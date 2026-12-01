/**
 * Doctor-facing summary, rendered as structured DOM.
 *
 * The plain-text renderer in `core/summary.ts` stays the source of truth
 * for the copy/export path (it is what a doctor pastes into a chart note);
 * this module presents the same ClinicalSummary on screen, where the
 * structure can carry semantics a <pre> block cannot — a definition list
 * per field, a labelled red-flag region, English labels marked up so a
 * screen reader in Arabic mode does not try to read them as Arabic.
 *
 * Patient answers are rendered with dir="auto" because a patient may type
 * Latin drug names or digits mid-sentence.
 */

import { printableNegatives, type ClinicalSummary, type DenialQuote } from '../core/summary';
import { el } from './dom';

const HEADING_AR = 'ملخص استقبال الأعراض';
const FRAMING_AR =
  'مُولَّد آليًا من إجاباتك بنصّها — ليس تشخيصًا وليس نصيحة طبية. اعرضه على الطبيب.';
const NOT_REACHED_AR = 'لم يصل الاستقبال لهذا السؤال (تم التحويل للطوارئ)';

/**
 * An English label appended to an Arabic one. The separator is deliberately
 * kept *outside* the LTR span: inside it, the bidi algorithm treats it as
 * part of the Latin run and reorders it to the far edge of the line, which
 * is how "الشكوى الأساسية · Chief complaint" rendered as
 * "الشكوى الأساسيةChief complaint ·" in the browser.
 */
function enSpan(text: string): DocumentFragment {
  const fragment = document.createDocumentFragment();
  fragment.append(' · ');
  fragment.append(el('span', { class: 'en-label', lang: 'en', dir: 'ltr', text }));
  return fragment;
}

/**
 * The patient's words under a denial, quoted like an answer. dir="auto"
 * on the block lets an Arabic answer run right to left and a Latin one
 * left to right, as for the answers above. The inner span deliberately has
 * no dir of its own: dir="auto" skips descendants that carry one, so the
 * block would find only «, … and » and fall back to left to right. The
 * span's text is exactly the slice of the answer, nothing added.
 */
function denialQuote(quote: DenialQuote): HTMLElement {
  return el('p', { class: 'denial-quote', dir: 'auto' }, [
    `«${quote.cutStart ? '… ' : ''}`,
    el('span', { class: 'patient-words', text: quote.text }),
    `${quote.cutEnd ? ' …' : ''}»`,
  ]);
}

export function renderSummary(summary: ClinicalSummary, headingId: string): HTMLElement {
  const children: Array<Node | string> = [
    el('h2', { id: headingId, tabindex: '-1' }, [HEADING_AR, enSpan('Symptom intake summary')]),
    el('p', { class: 'framing', text: FRAMING_AR }),
  ];

  if (summary.redFlags.length > 0) {
    children.push(
      el('div', { class: 'summary-flags' }, [
        el('h3', {}, ['⚠ أعلام حمراء — تم إنهاء الاستقبال', enSpan('Red flags')]),
        el(
          'ul',
          {},
          summary.redFlags.map((hit) =>
            el('li', {}, [hit.labelAr, enSpan(`${hit.labelEn} [${hit.severity}]`)]),
          ),
        ),
      ]),
    );
  }

  const list = el('dl');
  for (const field of summary.fields) {
    list.append(el('dt', {}, [field.labelAr, enSpan(field.labelEn)]));
    if (field.answer === null) {
      list.append(el('dd', { class: 'not-reached', text: NOT_REACHED_AR }));
      continue;
    }
    const dd = el('dd', { dir: 'auto' }, [`«${field.answer}»`]);
    if (field.parsedAr !== null && field.parsedEn !== null) {
      dd.append(
        el('span', { class: 'parsed' }, [
          field.parsedAr,
          enSpan(field.parsedEn),
        ]),
      );
    }
    list.append(dd);
  }
  children.push(list);

  // Only denials that carry the patient's words; see printableNegatives.
  const denials = printableNegatives(summary);
  if (denials.length > 0) {
    children.push(
      el('div', { class: 'summary-negatives' }, [
        el('h3', {}, ['نفي صريح من المريض', enSpan('Pertinent negatives')]),
        el(
          'ul',
          {},
          denials.map((hit) =>
            el('li', {}, [
              hit.labelAr,
              enSpan(`${hit.labelEn} — denied`),
              ...hit.quotes.map(denialQuote),
            ]),
          ),
        ),
      ]),
    );
  }

  return el('div', { class: 'summary-body' }, children);
}
