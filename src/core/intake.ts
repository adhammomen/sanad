/**
 * Deterministic intake state machine.
 *
 * Drives the structured symptom-intake conversation: a fixed sequence of
 * questions (chief complaint → onset → severity → associated symptoms →
 * history → medications) producing the structured record the clinical
 * summary is built from.
 *
 * Every patient answer is scanned for red flags first. An escalating hit
 * ends the intake immediately with an escalation message — the system
 * never continues normal questioning over a possible emergency. Negated
 * matches are kept as pertinent negatives for the summary.
 *
 * `advance` is a pure function: it never mutates the session it receives,
 * which keeps the engine trivially testable and lets the UI treat sessions
 * as immutable state.
 */

import { normalizeArabic } from './normalize';
import { parseDuration, parseSeverity, type ParsedDuration } from './parse';
import { scanRedFlags, type RedFlagHit } from './redflags';

export type IntakeStepId =
  | 'chief-complaint'
  | 'onset'
  | 'severity'
  | 'associated'
  | 'history'
  | 'medications';

export interface IntakeStep {
  id: IntakeStepId;
  promptAr: string;
  /** English section label used in the doctor-facing summary. */
  labelEn: string;
  /** Arabic section label used in the doctor-facing summary. */
  labelAr: string;
}

export const INTAKE_STEPS: IntakeStep[] = [
  {
    id: 'chief-complaint',
    promptAr: 'إيه اللي تاعبك ومحتاج تشوف الدكتور عشانه؟ احكيلي بكلماتك.',
    labelEn: 'Chief complaint',
    labelAr: 'الشكوى الأساسية',
  },
  {
    id: 'onset',
    promptAr: 'من إمتى والأعراض دي معاك؟ (مثلاً: من يومين، من أسبوع)',
    labelEn: 'Onset / duration',
    labelAr: 'بداية الأعراض ومدتها',
  },
  {
    id: 'severity',
    promptAr: 'لو هتقيّم شدة الأعراض من ١ لـ ١٠، هتديها كام؟',
    labelEn: 'Severity (1–10)',
    labelAr: 'شدة الأعراض (١–١٠)',
  },
  {
    id: 'associated',
    promptAr: 'في أعراض تانية حاسس بيها مع الشكوى الأساسية؟ زي سخونية أو ترجيع أو دوخة.',
    labelEn: 'Associated symptoms',
    labelAr: 'أعراض مصاحبة',
  },
  {
    id: 'history',
    promptAr: 'عندك أمراض مزمنة أو عمليات سابقة؟ زي الضغط أو السكر.',
    labelEn: 'Past medical history',
    labelAr: 'التاريخ المرضي',
  },
  {
    id: 'medications',
    promptAr: 'بتاخد أدوية بانتظام؟ وهل عندك حساسية من أي دواء؟',
    labelEn: 'Medications & allergies',
    labelAr: 'الأدوية والحساسية',
  },
];

/** Shown by the UI before the first question and repeated at closing. */
export const DISCLAIMER_AR =
  'سند أداة لتنظيم شكواك قبل زيارة الطبيب — مش بديل عن الاستشارة الطبية، ' +
  'ومش بيقدم تشخيص أو علاج. لو الأعراض شديدة أو مقلقة، توجه للطوارئ فورًا.';

const CLOSING_AR =
  'شكرًا، خلّصنا الأسئلة. جهزتلك ملخص منظم تقدر توريه للدكتور. ' +
  'افتكر: الملخص ده مش تشخيص ومش نصيحة طبية.';

const REPROMPT_AR = 'معلش، مش وصلتني إجابة. ممكن تكتب تاني؟';

export type SessionStatus = 'active' | 'escalated' | 'complete';

/** One answer that denied a red flag: the step it answered and its exact text. */
export interface DenialSource {
  stepId: IntakeStepId;
  /**
   * The answer exactly as stored in `answers` — the string the red-flag
   * scan read, never its normalized form.
   */
  answer: string;
}

/**
 * A red flag the patient denied, with every answer that denied it, in the
 * order given. The summary prints a denial only together with these words.
 */
export interface PertinentNegative extends RedFlagHit {
  sources: DenialSource[];
}

export interface IntakeSession {
  status: SessionStatus;
  /** Index into INTAKE_STEPS while status is 'active'. */
  stepIndex: number;
  /** Raw patient answers, keyed by step. */
  answers: Partial<Record<IntakeStepId, string>>;
  onset: ParsedDuration | null;
  severityScore: number | null;
  /** Escalating hits that ended the intake (empty unless escalated). */
  redFlags: RedFlagHit[];
  /** Explicitly denied red-flag symptoms, for the summary. */
  pertinentNegatives: PertinentNegative[];
}

export interface IntakeReply {
  kind: 'question' | 'reprompt' | 'escalation' | 'closing';
  textAr: string;
}

export function createSession(): IntakeSession {
  return {
    status: 'active',
    stepIndex: 0,
    answers: {},
    onset: null,
    severityScore: null,
    redFlags: [],
    pertinentNegatives: [],
  };
}

/** The question for the current step, or null when the intake is over. */
export function currentQuestion(session: IntakeSession): IntakeStep | null {
  if (session.status !== 'active') return null;
  return INTAKE_STEPS[session.stepIndex] ?? null;
}

function buildEscalationMessage(hits: RedFlagHit[]): string {
  if (hits.some((h) => h.category === 'mental-health')) {
    return (
      'كلامك وصلني، وسلامتك أهم حاجة دلوقتي. التطبيق ده مش الجهة المناسبة ' +
      'للمساعدة في اللحظة دي — من فضلك متفضلش لوحدك: كلم حد قريب تثق فيه ' +
      'فورًا، أو توجه لأقرب قسم طوارئ.'
    );
  }
  const labels = hits.map((h) => h.labelAr).join('، و');
  return (
    `الأعراض اللي ذكرتها ممكن تكون علامة خطورة (${labels}). ` +
    'التطبيق ده مش مصمم للحالات الطارئة — من فضلك توجه لأقرب قسم طوارئ ' +
    'فورًا أو اتصل بالإسعاف (123 في مصر).'
  );
}

/**
 * One entry per denied rule. A rule denied again in a later answer keeps its
 * first hit and gains that answer as a further source; nothing is mutated.
 */
function mergeNegatives(
  existing: PertinentNegative[],
  incoming: RedFlagHit[],
  source: DenialSource,
): PertinentNegative[] {
  const merged = [...existing];
  for (const hit of incoming) {
    const at = merged.findIndex((n) => n.ruleId === hit.ruleId);
    if (at === -1) {
      merged.push({ ...hit, sources: [source] });
      continue;
    }
    const known = merged[at]!;
    if (known.sources.some((s) => s.stepId === source.stepId && s.answer === source.answer)) continue;
    merged[at] = { ...known, sources: [...known.sources, source] };
  }
  return merged;
}

export interface AdvanceResult {
  session: IntakeSession;
  reply: IntakeReply;
}

/**
 * Feed one patient answer into the session. Returns the next session
 * state and the reply the UI should render.
 */
export function advance(session: IntakeSession, rawText: string): AdvanceResult {
  if (session.status !== 'active') {
    return { session, reply: { kind: 'closing', textAr: CLOSING_AR } };
  }

  const text = rawText.trim();
  if (text.length === 0) {
    return { session, reply: { kind: 'reprompt', textAr: REPROMPT_AR } };
  }

  const step = INTAKE_STEPS[session.stepIndex];
  if (step === undefined) {
    return { session, reply: { kind: 'closing', textAr: CLOSING_AR } };
  }

  const hits = scanRedFlags(text);
  const escalating = hits.filter((h) => !h.negated);
  const negated = hits.filter((h) => h.negated);

  const normalized = normalizeArabic(text);
  const next: IntakeSession = {
    ...session,
    answers: { ...session.answers, [step.id]: text },
    pertinentNegatives: mergeNegatives(session.pertinentNegatives, negated, {
      stepId: step.id,
      answer: text,
    }),
    onset: step.id === 'onset' ? parseDuration(normalized) : session.onset,
    severityScore:
      step.id === 'severity' ? parseSeverity(normalized) : session.severityScore,
  };

  if (escalating.length > 0) {
    next.status = 'escalated';
    next.redFlags = escalating;
    return { session: next, reply: { kind: 'escalation', textAr: buildEscalationMessage(escalating) } };
  }

  if (session.stepIndex + 1 >= INTAKE_STEPS.length) {
    next.status = 'complete';
    return { session: next, reply: { kind: 'closing', textAr: CLOSING_AR } };
  }

  next.stepIndex = session.stepIndex + 1;
  const nextStep = INTAKE_STEPS[next.stepIndex];
  return {
    session: next,
    reply: { kind: 'question', textAr: nextStep?.promptAr ?? CLOSING_AR },
  };
}
