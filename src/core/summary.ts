/**
 * Clinical summary model.
 *
 * Turns a finished (or escalated) IntakeSession into the structured,
 * doctor-facing summary that is the whole point of the intake: every
 * section carries the patient's own words verbatim, with parsed values
 * (onset, severity) shown alongside — never instead of — the raw answer.
 *
 * Labels are bilingual (Arabic + English) so the same summary reads for
 * an Arabic-speaking patient showing their phone to a doctor and for a
 * clinician skimming in English. The renderer output is plain text.
 */

import {
  INTAKE_STEPS,
  type IntakeSession,
  type IntakeStepId,
  type SessionStatus,
} from './intake';
import type { ParsedDuration } from './parse';
import { quoteExcerpt, type QuoteExcerpt } from './quote';
import type { RedFlagHit } from './redflags';

export interface SummaryField {
  id: IntakeStepId;
  labelEn: string;
  labelAr: string;
  /** Patient's own words, or null when the intake ended before this step. */
  answer: string | null;
  /** Human-readable parsed value when a parser extracted one. */
  parsedEn: string | null;
  parsedAr: string | null;
}

/** The patient's words behind a denial, from one answer. */
export interface DenialQuote extends QuoteExcerpt {
  stepId: IntakeStepId;
}

/** A denied red flag, with the words that denied it. Never empty. */
export interface SummaryNegative extends RedFlagHit {
  quotes: DenialQuote[];
}

export interface ClinicalSummary {
  status: SessionStatus;
  fields: SummaryField[];
  /** Escalating hits that ended the intake (empty unless escalated). */
  redFlags: RedFlagHit[];
  /**
   * Red-flag symptoms the patient explicitly denied, each with at least one
   * quote. A denial with no quote on record is left out.
   */
  pertinentNegatives: SummaryNegative[];
}

const ARABIC_INDIC = '٠١٢٣٤٥٦٧٨٩';

/** Render a number with Arabic-Indic digits for the Arabic strings. */
function arabicDigits(n: number): string {
  return String(n)
    .split('')
    .map((c) => (/\d/.test(c) ? ARABIC_INDIC[Number(c)] : c))
    .join('');
}

interface UnitForms {
  en: string;
  /** [singular phrase for 1, dual, plural for 3–10, singular noun for 11+] */
  ar: [string, string, string, string];
}

const DURATION_FORMS: Record<ParsedDuration['unit'], UnitForms> = {
  hour: { en: 'hour', ar: ['ساعة واحدة', 'ساعتين', 'ساعات', 'ساعة'] },
  day: { en: 'day', ar: ['يوم واحد', 'يومين', 'أيام', 'يوم'] },
  week: { en: 'week', ar: ['أسبوع واحد', 'أسبوعين', 'أسابيع', 'أسبوع'] },
  month: { en: 'month', ar: ['شهر واحد', 'شهرين', 'شهور', 'شهر'] },
  year: { en: 'year', ar: ['سنة واحدة', 'سنتين', 'سنين', 'سنة'] },
};

/** "2 days" / "يومين" — Arabic follows number–noun agreement. */
export function formatDuration(d: ParsedDuration): { en: string; ar: string } {
  const forms = DURATION_FORMS[d.unit];
  const en = `${d.value} ${forms.en}${d.value === 1 ? '' : 's'}`;
  const [one, two, few, many] = forms.ar;
  let ar: string;
  if (d.value === 1) ar = one;
  else if (d.value === 2) ar = two;
  else if (d.value <= 10) ar = `${arabicDigits(d.value)} ${few}`;
  else ar = `${arabicDigits(d.value)} ${many}`;
  return { en, ar };
}

export function formatSeverity(score: number): { en: string; ar: string } {
  return { en: `${score}/10`, ar: `${arabicDigits(score)} من ١٠` };
}

/**
 * The hard rule for pertinent negatives: a denial is shown only with the
 * patient's own words that produced it. A source counts only when the
 * session still holds that answer, byte for byte, under the same step;
 * the quote is then cut from that stored answer (see quote.ts), never from
 * the hit. Identical answers are quoted once. A denial left with no quote
 * is dropped from the summary entirely.
 */
function quotedNegatives(session: IntakeSession): SummaryNegative[] {
  const out: SummaryNegative[] = [];
  for (const { sources, ...hit } of session.pertinentNegatives) {
    const quotes: DenialQuote[] = [];
    const seen = new Set<string>();
    for (const source of sources ?? []) {
      const stored = session.answers[source.stepId];
      if (typeof stored !== 'string' || stored.length === 0 || stored !== source.answer) continue;
      if (seen.has(stored)) continue;
      seen.add(stored);
      quotes.push({ stepId: source.stepId, ...quoteExcerpt(stored, hit.ruleId) });
    }
    if (quotes.length > 0) out.push({ ...hit, quotes });
  }
  return out;
}

/** Build the structured summary from a session in any state. */
export function buildSummary(session: IntakeSession): ClinicalSummary {
  const fields: SummaryField[] = INTAKE_STEPS.map((step) => {
    const answer = session.answers[step.id] ?? null;
    let parsedEn: string | null = null;
    let parsedAr: string | null = null;
    if (step.id === 'onset' && session.onset !== null) {
      ({ en: parsedEn, ar: parsedAr } = formatDuration(session.onset));
    }
    if (step.id === 'severity' && session.severityScore !== null) {
      ({ en: parsedEn, ar: parsedAr } = formatSeverity(session.severityScore));
    }
    return {
      id: step.id,
      labelEn: step.labelEn,
      labelAr: step.labelAr,
      answer,
      parsedEn,
      parsedAr,
    };
  });

  return {
    status: session.status,
    fields,
    redFlags: session.redFlags,
    pertinentNegatives: quotedNegatives(session),
  };
}

/**
 * A quote as printed: the patient's words in «», with an ellipsis outside
 * them wherever words were left out. Shared by both renderers.
 */
export function formatQuote(quote: QuoteExcerpt): string {
  return `«${quote.cutStart ? '… ' : ''}${quote.text}${quote.cutEnd ? ' …' : ''}»`;
}

/** The denials a renderer may print: those carrying at least one non-empty quote. */
export function printableNegatives(summary: ClinicalSummary): SummaryNegative[] {
  return summary.pertinentNegatives
    .map((hit) => ({ ...hit, quotes: (hit.quotes ?? []).filter((q) => q.text.length > 0) }))
    .filter((hit) => hit.quotes.length > 0);
}

const HEADER_AR = 'ملخص استقبال الأعراض';
const HEADER_EN = 'SYMPTOM INTAKE SUMMARY';

const FRAMING_AR = 'مُولَّد آليًا من إجابات المريض بنصّها — ليس تشخيصًا وليس نصيحة طبية.';
const FRAMING_EN =
  'Auto-generated from patient-reported answers, quoted verbatim. Not a diagnosis. Not medical advice.';

const NOT_REACHED_AR = 'لم يصل الاستقبال لهذا السؤال';
const NOT_REACHED_EN = 'not reached — intake escalated first';

/**
 * Render the summary as plain bilingual text, suitable for a <pre> block,
 * a printout, or copy-paste into a chart note.
 */
export function renderSummaryText(summary: ClinicalSummary): string {
  const lines: string[] = [];
  lines.push(`${HEADER_AR} · ${HEADER_EN}`);
  lines.push(FRAMING_AR);
  lines.push(FRAMING_EN);
  lines.push('');

  if (summary.redFlags.length > 0) {
    lines.push('⚠ أعلام حمراء — تم إنهاء الاستقبال · RED FLAGS — intake escalated:');
    for (const hit of summary.redFlags) {
      lines.push(`  • ${hit.labelAr} · ${hit.labelEn} [${hit.severity}]`);
    }
    lines.push('');
  }

  for (const field of summary.fields) {
    lines.push(`${field.labelAr} · ${field.labelEn}:`);
    if (field.answer === null) {
      lines.push(`  — ${NOT_REACHED_AR} · ${NOT_REACHED_EN}`);
    } else {
      lines.push(`  «${field.answer}»`);
      if (field.parsedEn !== null && field.parsedAr !== null) {
        lines.push(`  = ${field.parsedAr} · ${field.parsedEn}`);
      }
    }
    lines.push('');
  }

  // Checked again here, not only in buildSummary: a summary assembled any
  // other way still cannot print a denial without the patient's words.
  const denials = printableNegatives(summary);
  if (denials.length > 0) {
    lines.push('نفي صريح من المريض · Pertinent negatives (explicitly denied):');
    for (const hit of denials) {
      lines.push(`  • ${hit.labelAr} · ${hit.labelEn} — denied`);
      for (const quote of hit.quotes) lines.push(`      ${formatQuote(quote)}`);
    }
    lines.push('');
  }

  return lines.join('\n').trimEnd() + '\n';
}
