/**
 * Arabic text normalization for matching purposes only.
 * The original user text is always preserved for display; this module
 * produces a canonical form so that lexicon matching is robust to
 * orthographic variation (hamza seats, taa marbuta, diacritics, tatweel)
 * and to common Egyptian-dialect spellings.
 */

const DIACRITICS = /[ؐ-ًؚ-ٰٟۖ-ۜ۟-۪ۨ-ۭ]/g;
const TATWEEL = /ـ/g;
/** Every punctuation mark stripped before matching. */
const PUNCTUATION = /[،؛؟.!,;:?()\[\]{}"'«»“”‘’\-–—_/\\…۔]+/g;
/**
 * The subset of punctuation that ends a clause. Negation never reaches
 * across one of these: in "لا، عندي ألم في الصدر" the comma is the whole
 * difference between a denial and a complaint.
 */
const CLAUSE_PUNCTUATION = /[،؛؟.!,;:?\n\r\u2028\u2029–—…۔﹖︖？❓❔⁇⁈⁉‽¿⸮❗❕！]|\s-\s/;
const QUESTION_MARK = /[؟?﹖︖？❓❔⁇⁈⁉‽¿⸮]/;
/**
 * An emoji says how the words are meant (doubt, irony, a shrug), and the
 * engine cannot read which. A clause that carries one is treated like a
 * question: nothing in it is a clean denial.
 */
const EMOJI = /\p{Extended_Pictographic}/u;

/** Normalize a single Arabic string into canonical matching form. */
export function normalizeArabic(input: string): string {
  return input
    .replace(DIACRITICS, '')
    .replace(TATWEEL, '')
    // hamza/alef variants → bare alef
    .replace(/[أإآٱ]/g, 'ا')
    // alef maqsura → yaa
    .replace(/ى/g, 'ي')
    // taa marbuta → haa (matches how it is often typed informally)
    .replace(/ة/g, 'ه')
    // standalone hamza forms on waw/yaa → base letter
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    // Arabic-Indic and extended digits → Latin digits
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    // unify punctuation/whitespace noise into single spaces
    .replace(PUNCTUATION, ' ')
    // any other symbol or emoji ("ألم في الصدر❗") separates words too
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase(); // no-op for Arabic, keeps Latin fragments consistent
}

/** Tokenize a normalized string into words. */
export function tokenize(normalized: string): string[] {
  return normalized.length === 0 ? [] : normalized.split(' ');
}

/**
 * Conjunctions (normalized form) that open a new clause. A negator before
 * one of these does not govern anything after it: "مفيش سخونية بس عايز أموت".
 */
const CLAUSE_OPENERS = new Set([
  'و',
  'ف',
  'او',
  'بس',
  'لكن',
  'لاكن',
  'ولكن',
  'بل',
  'انما',
  'بينما',
  'ثم',
  'بعدين',
  'وبعدين',
]);

export interface ClauseTokens {
  /** Identical to tokenize(normalizeArabic(input)) — matching is unchanged. */
  tokens: string[];
  /** Clause number of each token; a new clause starts at punctuation or a conjunction. */
  clause: number[];
  /** Per clause: true when the clause is closed by a question mark. */
  questionClause: boolean[];
}

/**
 * Tokenize while remembering where the clauses were. Normalization strips
 * punctuation, so the boundaries are read off the raw text first and
 * carried alongside the token stream.
 */
export function tokenizeClauses(input: string): ClauseTokens {
  const tokens: string[] = [];
  const clause: number[] = [];
  const questionClause: boolean[] = [];
  let current = -1;
  let leadingQuestion = false;
  let rest = input;
  while (rest.length > 0) {
    const m = CLAUSE_PUNCTUATION.exec(rest);
    const segment = m ? rest.slice(0, m.index) : rest;
    const closedByQuestion = (m ? QUESTION_MARK.test(m[0]) : false) || EMOJI.test(m ? rest.slice(0, m.index) : rest);
    rest = m ? rest.slice(m.index + m[0].length) : '';
    const segTokens = tokenize(normalizeArabic(segment));
    if (segTokens.length === 0) {
      // "?" after an empty segment still marks the clause before it.
      if (closedByQuestion && current >= 0) questionClause[current] = true;
      // "؟" before any words (typed or pasted the other way round) marks
      // the first clause.
      if (closedByQuestion && current < 0) leadingQuestion = true;
      continue;
    }
    current++;
    questionClause[current] = current === 0 && leadingQuestion;
    for (const t of segTokens) {
      if (CLAUSE_OPENERS.has(t) && tokens.length > 0 && clause[clause.length - 1] === current) {
        current++;
        questionClause[current] = false;
      }
      tokens.push(t);
      clause.push(current);
    }
    if (closedByQuestion) questionClause[current] = true;
  }
  return { tokens, clause, questionClause };
}
