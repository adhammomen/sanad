/**
 * The patient's words behind a denial, for the summary.
 *
 * A pertinent negative is printed only together with the answer that
 * produced it, quoted exactly as typed. An answer longer than
 * QUOTE_MAX_LENGTH may be shortened, and only this way:
 *
 *   - the shown text is one unbroken slice of the answer made of whole
 *     clauses (as the red-flag scan splits them) — no word or clause is
 *     cut, no character is changed, nothing inside the slice is left out;
 *   - the slice always holds the whole clause that carries the denial
 *     (negator, fillers, phrase, any ولا-list), so the reader sees the
 *     negator and the symptom together, never the symptom alone;
 *   - read on its own, the slice must still be a clean denial of the same
 *     rule. If it is not, or the clause cannot be found, nothing is cut and
 *     the full answer is shown;
 *   - the cut is flagged (cutStart / cutEnd), and the renderers mark it
 *     with an ellipsis outside the patient's words.
 *
 * A clause longer than the limit is shown whole: the limit is a reading
 * aid, never a reason to drop part of a denial.
 */

import { normalizeArabic, tokenizeClauses } from './normalize';
import { scanRedFlags } from './redflags';

/** Answers up to this many UTF-16 code units are always quoted whole. */
export const QUOTE_MAX_LENGTH = 120;

export interface QuoteExcerpt {
  /** An exact slice of the answer. */
  text: string;
  /** True when words before `text` were left out. */
  cutStart: boolean;
  /** True when words after `text` were left out. */
  cutEnd: boolean;
}

interface WordSpan {
  start: number;
  end: number;
}

/**
 * Where each matching token sits in the raw answer, as [start, end) offsets.
 * Each character is classified by the real normalizer, between two letters,
 * so this cannot drift from it: a character that normalizes to a space
 * separates words, one that disappears (a diacritic, tatweel) stays inside
 * its word. Returns null unless the spans normalize to exactly the token
 * stream the red-flag scan read.
 */
function wordSpans(text: string, tokens: string[]): WordSpan[] | null {
  const spans: WordSpan[] = [];
  let start = -1;
  let hasContent = false;
  let i = 0;
  const close = (end: number) => {
    if (start !== -1 && hasContent) spans.push({ start, end });
    start = -1;
    hasContent = false;
  };
  for (const ch of text) {
    const inner = normalizeArabic(`ا${ch}ا`).slice(1, -1);
    if (inner === ' ') {
      close(i);
    } else {
      if (start === -1) start = i;
      if (inner !== '') hasContent = true;
    }
    i += ch.length;
  }
  close(text.length);
  if (spans.length !== tokens.length) return null;
  for (const [k, span] of spans.entries()) {
    if (normalizeArabic(text.slice(span.start, span.end)) !== tokens[k]) return null;
  }
  return spans;
}

/** Does `text`, read on its own, deny `ruleId`? */
function denies(text: string, ruleId: string): boolean {
  return scanRedFlags(text).some((h) => h.ruleId === ruleId && h.negated);
}

/**
 * The part of `answer` to show under a denial of `ruleId`. The answer is
 * the one the scan read when it recorded the denial.
 */
export function quoteExcerpt(answer: string, ruleId: string): QuoteExcerpt {
  const whole: QuoteExcerpt = { text: answer, cutStart: false, cutEnd: false };
  if (answer.length <= QUOTE_MAX_LENGTH) return whole;

  const scan = tokenizeClauses(answer);
  const spans = wordSpans(answer, scan.tokens);
  if (spans === null || spans.length === 0) return whole;

  // Clauses as [first token, last token]. Cuts fall only between clauses,
  // so every clause shown is shown whole.
  const clauses: Array<[number, number]> = [];
  for (let k = 0; k < scan.tokens.length; ) {
    let end = k;
    while (end < scan.tokens.length && scan.clause[end] === scan.clause[k]) end++;
    clauses.push([k, end - 1]);
    k = end;
  }
  const slice = (f: number, l: number): [number, number] => [
    f === 0 ? 0 : spans[clauses[f]![0]]!.start,
    l === clauses.length - 1 ? answer.length : spans[clauses[l]![1]]!.end,
  ];
  const width = (f: number, l: number) => {
    const [a, b] = slice(f, l);
    return b - a;
  };

  // The first clause that, read alone, denies the rule. Every occurrence
  // in a denied answer is a clean denial, so any such clause will do.
  const denial = clauses.findIndex((_, c) => denies(answer.slice(...slice(c, c)), ruleId));
  if (denial === -1) return whole;

  // Grow clause by clause, one side then the other, while it fits.
  let first = denial;
  let last = denial;
  for (let grew = true; grew; ) {
    grew = false;
    if (first > 0 && width(first - 1, last) <= QUOTE_MAX_LENGTH) {
      first--;
      grew = true;
    }
    if (last < clauses.length - 1 && width(first, last + 1) <= QUOTE_MAX_LENGTH) {
      last++;
      grew = true;
    }
  }

  // The widest window that still reads as the same denial on its own.
  for (const [f, l] of [
    [first, last],
    [denial, last],
    [first, denial],
    [denial, denial],
  ] as const) {
    const [from, to] = slice(f, l);
    if (from === 0 && to === answer.length) return whole;
    const text = answer.slice(from, to);
    if (denies(text, ruleId)) return { text, cutStart: from > 0, cutEnd: to < answer.length };
  }
  return whole;
}
