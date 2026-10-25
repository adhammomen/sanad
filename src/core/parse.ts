/**
 * Answer parsers for the intake flow.
 *
 * These extract structured values (onset duration, severity score) from
 * free-text Arabic answers. They operate on normalized text (normalize.ts)
 * and are deliberately conservative: when nothing parses confidently they
 * return null, and the intake keeps the raw answer text — the clinical
 * summary always shows the patient's own words alongside parsed values.
 */

import { normalizeArabic } from './normalize';

export type DurationUnit = 'hour' | 'day' | 'week' | 'month' | 'year';

export interface ParsedDuration {
  value: number;
  unit: DurationUnit;
}

/** Build a lookup whose keys are pre-normalized like user input will be. */
function normalizedMap<T>(entries: Record<string, T>): Map<string, T> {
  const m = new Map<string, T>();
  for (const [k, v] of Object.entries(entries)) m.set(normalizeArabic(k), v);
  return m;
}

const NUMBER_WORDS = normalizedMap<number>({
  واحد: 1,
  واحدة: 1,
  اتنين: 2,
  اثنين: 2,
  تلاتة: 3,
  تلات: 3,
  ثلاثة: 3,
  ثلاث: 3,
  أربعة: 4,
  أربع: 4,
  خمسة: 5,
  خمس: 5,
  ستة: 6,
  ست: 6,
  سبعة: 7,
  سبع: 7,
  تمانية: 8,
  تمن: 8,
  ثمانية: 8,
  تسعة: 9,
  تسع: 9,
  عشرة: 10,
  عشر: 10,
});

const DURATION_UNITS = normalizedMap<DurationUnit>({
  ساعة: 'hour',
  ساعات: 'hour',
  يوم: 'day',
  أيام: 'day',
  ايام: 'day',
  أسبوع: 'week',
  اسبوع: 'week',
  أسابيع: 'week',
  اسابيع: 'week',
  شهر: 'month',
  شهور: 'month',
  أشهر: 'month',
  سنة: 'year',
  سنين: 'year',
  سنوات: 'year',
});

/** Arabic dual forms carry the count in the word itself. */
const DUAL_DURATIONS = normalizedMap<ParsedDuration>({
  ساعتين: { value: 2, unit: 'hour' },
  يومين: { value: 2, unit: 'day' },
  أسبوعين: { value: 2, unit: 'week' },
  اسبوعين: { value: 2, unit: 'week' },
  شهرين: { value: 2, unit: 'month' },
  سنتين: { value: 2, unit: 'year' },
});

const RELATIVE_DURATIONS = normalizedMap<ParsedDuration>({
  امبارح: { value: 1, unit: 'day' },
  مبارح: { value: 1, unit: 'day' },
  إمبارح: { value: 1, unit: 'day' },
});

/** Numeric value of a token: digits or a number word, else null. */
function tokenNumber(token: string): number | null {
  if (/^\d+$/.test(token)) {
    const n = Number.parseInt(token, 10);
    return n > 0 && n < 1000 ? n : null;
  }
  return NUMBER_WORDS.get(token) ?? null;
}

/**
 * Extract an onset duration from a normalized answer, e.g.
 * "من يومين" → 2 days, "بقالي 3 ايام" → 3 days, "من امبارح" → 1 day.
 * Returns null when no confident match is found.
 */
export function parseDuration(normalized: string): ParsedDuration | null {
  const tokens = normalized.split(' ').filter((t) => t.length > 0);

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (token === undefined) continue;
    const dual = DUAL_DURATIONS.get(token);
    if (dual) return dual;
    const relative = RELATIVE_DURATIONS.get(token);
    if (relative) return relative;
    const n = tokenNumber(token);
    const next = tokens[i + 1];
    if (n !== null && next !== undefined) {
      const unit = DURATION_UNITS.get(next);
      if (unit) return { value: n, unit };
    }
  }

  // A bare unit with no count means one: "من أسبوع" → 1 week.
  for (const token of tokens) {
    const unit = DURATION_UNITS.get(token);
    if (unit) return { value: 1, unit };
  }
  return null;
}

/** Phrase-level severity descriptions checked against the whole answer. */
const SEVERITY_PHRASES: Array<[string, number]> = (
  [
    ['لا يحتمل', 10],
    ['مش مستحمل', 10],
    ['مش قادر أستحمل', 10],
    ['مش قادرة أستحمل', 10],
  ] as Array<[string, number]>
).map(([p, n]) => [normalizeArabic(p), n]);

const SEVERITY_WORDS = normalizedMap<number>({
  بسيط: 2,
  بسيطة: 2,
  خفيف: 3,
  خفيفة: 3,
  متوسط: 5,
  متوسطة: 5,
  قوي: 7,
  قوية: 7,
  شديد: 8,
  شديدة: 8,
  جامد: 8,
  جامدة: 8,
});

/**
 * Extract a 1–10 severity score from a normalized answer: an explicit
 * "N من 10" wins, then a bare in-range number, then descriptive words.
 *
 * 1–10, not 0–10: `tokenNumber` rejects zero, so a patient who answers "٠"
 * leaves this null and the summary quotes their words instead. That matches
 * the question the app actually asks ("من ١ لـ ١٠") — a 0 answer is far more
 * likely to be a mis-type than a considered rating of no pain at all, in
 * someone who came here to describe a symptom.
 */
export function parseSeverity(normalized: string): number | null {
  const tokens = normalized.split(' ').filter((t) => t.length > 0);

  let bare: number | null = null;
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (token === undefined) continue;
    const n = tokenNumber(token);
    if (n === null || n > 10) continue;
    if (tokens[i + 1] === 'من' && tokens[i + 2] === '10') return n;
    if (bare === null) bare = n;
  }
  if (bare !== null) return bare;

  for (const [phrase, score] of SEVERITY_PHRASES) {
    if (normalized.includes(phrase)) return score;
  }
  for (const token of tokens) {
    const score = SEVERITY_WORDS.get(token);
    if (score !== undefined) return score;
  }
  return null;
}
