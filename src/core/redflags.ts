/**
 * Red-flag detection engine.
 *
 * Scans free-text patient input (MSA or Egyptian dialect) for symptom
 * presentations that require escalation instead of continued intake.
 * Matching runs over normalized text (see normalize.ts) with:
 *   - token-sequence matching against the lexicon phrases, tolerating
 *     intensifier tokens inside the phrase ("ألم جامد في صدري"),
 *   - tolerance for the و/ف/ب clitics on the first matched token,
 *   - clause-scoped negation, so "مفيش ألم في الصدر" is recorded as a
 *     pertinent negative rather than an escalation, while "لا، عندي ألم في
 *     الصدر" (No, I have chest pain) escalates.
 *
 * Safety bias: only an explicit negator that governs the phrase inside
 * the same clause suppresses escalation. Anything ambiguous escalates —
 * a false escalation costs a phone call, a false negation can cost a life.
 */

import { normalizeArabic, tokenize, tokenizeClauses } from './normalize';
import { RED_FLAG_RULES, type RedFlagRule, type RedFlagSeverity } from './redflags.data';

export interface RedFlagHit {
  ruleId: string;
  category: RedFlagRule['category'];
  severity: RedFlagSeverity;
  labelAr: string;
  labelEn: string;
  /** The lexicon phrase (normalized form) that fired. */
  matchedPhrase: string;
  /** True when every occurrence was governed by an explicit negator. */
  negated: boolean;
}

/*
 * ── Negation ────────────────────────────────────────────────────────────
 *
 * A red flag is recorded as a pertinent negative only when the clause that
 * contains it is a clean denial, read left to right:
 *
 *   [lead-in]  NEGATOR  [filler …]  PHRASE  [closer …]
 *
 * and nothing after that clause takes it back. Every slot is a closed
 * list; a word that fits none of them means the sentence is saying
 * something the engine cannot read, and the phrase escalates. Concretely,
 * each of these escalates (the negation tests and the adversarial sweep):
 *   - a negator in another clause: "لا، عندي ألم في الصدر"
 *   - bare ما / لا: "كل ما أمشي بيجيلي ألم", "لا أشعر بألم" (see below)
 *   - anything before the negator: "مين قال مفيش …", "لو مفيش …",
 *     "مقدرش أطلع السلم بدون …", "قلت مفيش …"
 *   - anything after the phrase: "… غير لما بطلع السلم", "… زي النهارده",
 *     "… قبل كده", "… دلوقتي"
 *   - a later clause that is not itself a denial: "مفيش ألم في الصدر بس
 *     من ساعة كان جامد", "… ده ألم في قلبي"
 *   - a ولا-list item that is not a known symptom noun: "… ولا فيه" (or
 *     is there?), "… ولا يمكن عندي" (or maybe I do), "… ولا بختنق"
 *   - someone else's words anywhere earlier: "الدكتور قال كده، مفيش …"
 *   - a question, a double negation, a phrase with a negator inside it.
 *
 * Safety is asymmetric: a false escalation costs a phone call, a false
 * negation can cost a life. The accepted over-escalations are listed in
 * the README and marked in negation-sweep.data.ts.
 */

/**
 * Negators that can head a denial. Every entry is unambiguous in Egyptian
 * and MSA. Bare "ما" is absent (relative "كل ما / أول ما", emphatic "ما أنا
 * عندي" = but I DO have), and so is bare "لا" (an answer: "لا، عندي …";
 * without the comma "لا أشعر" and "لا، أشعر" are the same keystrokes).
 */
const NEGATORS = new Set([
  'مفيش',
  'مافيش',
  'معنديش',
  'ماعنديش',
  'عنديش',
  'فيش',
  'مالوش',
  'ماليش',
  'مليش',
  'مفيهوش',
  'مفيهاش',
  'مبحسش',
  'بحسش',
  'ماحسيتش',
  'محسيتش',
  'حسيتش',
  'محستش',
  'ماحستش',
  'حستش',
  // Not ليس / ليست: MSA "ليس ألم في الصدر" is "it is not chest pain", a
  // correction. Not لم: without vowels it is also لِمَ (why), and ما لم is
  // "unless".
  'بدون',
  'بلا',
  // مش only with a filler between it and the phrase: "مش حاسس بألم".
  // "مش ألم في الصدر، ده …" is a correction, not a denial.
  'مش',
]);

/** Negators that deny existence/possession and can head a ولا-list. */
const EXISTENTIAL_NEGATORS = new Set([
  'مفيش',
  'مافيش',
  'معنديش',
  'ماعنديش',
  'عنديش',
  'فيش',
]);

/**
 * Words allowed between a negator and the phrase: "مش حاسس بألم",
 * "مفيش أي ألم", "لم أشعر بألم". At most NEGATION_WINDOW of them.
 */
const NEGATION_FILLERS = new Set([
  'عندي',
  'عنده',
  'عندها',
  'فيه',
  'اي',
  'حاسس',
  'حاسه',
  'بحس',
  'احس',
  'اشعر',
  'حسيت',
  'شعرت',
]);
const NEGATION_WINDOW = 3;

/**
 * Words allowed before the negator inside the denial clause. This is the
 * whole list: any other word there (a hedge, a time frame, a verb) makes
 * the clause something other than a plain denial, and it escalates.
 */
const LEAD_INS = new Set(['لا', 'انا', 'الحمد', 'لله', 'الحمدلله', 'والله', 'بس', 'لكن', 'لاكن', 'ولكن', 'و', 'ف']);

/**
 * Hedge and time words (normalized; matched with or without a و/ف clitic).
 * None of them is in LEAD_INS, so inside the denial's own clause they
 * already escalate. This list screens every clause before a denial
 * ("يمكن، مفيش …", "من يومين، مفيش …"): a hedge, condition or time frame
 * anywhere earlier escalates, even when it belongs to an earlier symptom
 * ("عندي كحة من يومين، مفيش …" is an accepted over-escalation). "وقتها" and "وارد"
 * start with و themselves, so they are listed as written.
 */
const HEDGES = new Set([
  'يمكن', 'ممكن', 'جايز', 'يجوز', 'ربما', 'لعل', 'احتمال', 'محتمل', 'غالبا', 'تقريبا',
  'وارد', 'ياريت', 'يارب', 'شكلي', 'شكله', 'شكلها', 'افتكرت', 'افتكر', 'ظنيت', 'حسيت',
  'امبارح', 'امبارحه', 'الاول', 'اول', 'ساعتها', 'وقتها', 'زمان', 'قبل', 'ساعات',
  'احيانا', 'النهارده', 'انهارده', 'دلوقتي', 'حاليا', 'لسه', 'كان', 'كانت',
  // time frames and hedges that limit the denial to a moment or an opinion
  'اظن', 'بظن', 'الظاهر', 'الصبح', 'صباحا', 'بالليل', 'الليل', 'بليل', 'مرات',
  'لما', 'بعد', 'يوم', 'يومين', 'ايام', 'اسبوع', 'الاسبوع', 'شهر', 'الشهر',
  'لو', 'اذا', 'دايما',
]);

/** Words allowed after the phrase inside the denial clause. */
const CLOSERS = new Set([
  'خالص',
  'ابدا',
  'اصلا',
  'نهائي',
  'نهائيا',
  'بتاتا',
  // not تماما: after مش it reads "not completely" ("مش حاسس حلقي قافل تماما")
  'الحمد',
  'لله',
  'الحمدلله',
  'والحمد',
  'والحمدلله',
  'لا',
]);

/**
 * Words that may stand alone as an item in a ولا-list ("مفيش ألم في الصدر
 * ولا سخونية"), besides any positive-form lexicon phrase. A closed list:
 * after a statement, Egyptian ولا is just as often "or" — "… ولا فيه"
 * (or is there?), "… ولا يمكن عندي" (or maybe I do) — so an item the
 * engine does not recognise as a symptom noun ends the denial.
 */
const LIST_NOUNS = new Set([
  'سخونيه', 'سخونه', 'حراره', 'حمي', 'كحه', 'سعال', 'دوخه', 'ترجيع', 'قيء',
  'استفراغ', 'غثيان', 'اسهال', 'امساك', 'صداع', 'رشح', 'زكام', 'برد', 'عطس',
  'بلغم', 'مغص', 'حرقان', 'حموضه', 'حكه', 'طفح', 'تعب', 'ارهاق', 'هبوط',
  'الم', 'وجع', 'ورم', 'تورم', 'نزيف', 'دم', 'تنميل', 'حاجه', 'حساسيه',
  // nominal heads of lexicon phrases ("ولا ضيق في التنفس")
  'ضغط', 'ضغطه', 'نغزه', 'ضيق', 'صعوبه', 'ضعف', 'اعوجاج', 'شلل', 'فقدان',
  'اغماء', 'براز', 'افكار', 'انتحار', 'تصلب', 'تيبس', 'خفقان', 'دقات',
]);

/**
 * Last words of a clause that make the NEXT clause reported, hypothetical
 * or disputed rather than asserted: "الدكتور قال: مفيش ألم …",
 * "كنت فاكر، مفيش ألم …". A denial right after one of these escalates.
 */
const FRAMING_TAILS = new Set([
  'قال', 'قالي', 'قالت', 'قالوا', 'قالك', 'بيقول', 'بيقولوا', 'يقول', 'يقولوا',
  'قلت', 'قلتلهم', 'قلتله', 'قلتلها', 'بقول', 'اقول', 'فاكر', 'فاكره', 'كنت', 'لو',
  'ان', 'اني', 'انه', 'انها', 'مين', 'ازاي', 'يعني', 'صحيح', 'متاكد', 'عارف',
]);

/**
 * Speech and belief words that make any LATER clause someone else's
 * account, wherever they sit in an earlier clause: "الدكتور قال كده، مفيش
 * ألم …", "بيقولوا إني كويس، مفيش …", "مراتي بتقول: مفيش …".
 */
const SPEECH_WORDS = new Set([
  'قال', 'قالي', 'قالت', 'قالتلي', 'قالوا', 'قالولي', 'قالك', 'قاله', 'قالها',
  'بيقول', 'بيقولي', 'بيقولوا', 'بيقولولي', 'بتقول', 'بتقولي', 'بتقوله',
  'يقول', 'يقولوا', 'تقول', 'بقول', 'اقول', 'قلت', 'قولت', 'قلتله', 'قلتلها',
  'قلتلهم', 'قولتله', 'قولتلها', 'قولتلهم', 'فاكر', 'فاكره', 'حسب', 'المفروض',
  'اعتقد', 'بعتقد', 'متخيل', 'ظني',
]);

/** Membership in a set, for the token as written or without a و/ف clitic. */
function inSet(set: Set<string>, token: string): boolean {
  return set.has(token) || set.has(stripConjunction(token));
}

interface CompiledRule {
  rule: RedFlagRule;
  phraseTokens: string[][];
}

function compile(rules: RedFlagRule[]): CompiledRule[] {
  return rules.map((rule) => ({
    rule,
    phraseTokens: rule.phrases.map((p) => tokenize(normalizeArabic(p))),
  }));
}

const COMPILED: CompiledRule[] = compile(RED_FLAG_RULES);

/**
 * Match one token against a lexicon word. The first word of a phrase
 * tolerates a و/ف/ب/ل clitic and the article (ال، وال، بال، فال، لل);
 * later words tolerate the article only ("النزيف الشديد").
 */
function tokenMatches(token: string, word: string, first: boolean): boolean {
  if (token === word) return true;
  if (token === 'ال' + word) return true;
  if (!first) return false;
  const rest = token.slice(1);
  if ('وفبل'.includes(token[0] ?? '') && (rest === word || rest === 'ال' + word)) return true;
  return token === 'لل' + word;
}

/**
 * Intensifier tokens (normalized forms) that may sit inside a symptom
 * phrase without breaking the match: "ألم جامد في صدري" must still fire
 * the "ألم في صدري" pattern. A closed set, so skipping any run of them
 * cannot swallow arbitrary words.
 */
const INTENSIFIERS = new Set([
  'جامد',
  'جامده',
  'جدا',
  'اوي',
  'قوي',
  'قويه',
  'شديد',
  'شديده',
  'فظيع',
  'فظيعه',
  'رهيب',
  'رهيبه',
  'خالص',
  'موت',
  'كتير',
  'مره',
]);

/**
 * Words that narrow a phrase by onset, amount, duration or place. A denial
 * of a phrase containing one (or an intensifier) escalates.
 */
const QUALIFIERS = new Set([
  'مفاجي', 'مفاجيء', 'مفاجئ', 'فجاه', 'فجأه', 'مستمر', 'مستمره', 'غزير', 'غزيره',
  'منتصف', 'نص', 'نصف', 'وسط', 'الشمال', 'اليمين', 'سريع', 'سريعه', 'بسرعه',
]);

/**
 * Match the phrase at `start`, skipping intensifiers between words.
 * Returns the index just past the match, or -1.
 */
function matchesAt(tokens: string[], phrase: string[], start: number): number {
  let ti = start;
  for (let j = 0; j < phrase.length; j++) {
    const word = phrase[j];
    if (word === undefined) return -1;
    if (j > 0 && !INTENSIFIERS.has(word)) {
      // Skip intensifiers — unless the expected phrase word IS one
      // (lexicon phrases like "خفقان شديد" end in an intensifier).
      while (
        ti < tokens.length &&
        tokens[ti] !== word &&
        INTENSIFIERS.has(tokens[ti] ?? '')
      ) {
        ti++;
      }
    }
    const token = tokens[ti];
    if (token === undefined) return -1;
    // A phrase word that is itself an intensifier accepts any other one
    // ("خفقان شديد" matches "خفقان جامد"), except خالص, which is "at all".
    const sibling = j > 0 && INTENSIFIERS.has(word) && INTENSIFIERS.has(token) && token !== 'خالص';
    if (!sibling && !tokenMatches(token, word, j === 0)) return -1;
    ti++;
  }
  return ti;
}

interface Occurrence {
  start: number;
  end: number;
}

/** Every place a phrase matches within tokens. */
function findPhrase(tokens: string[], phrase: string[]): Occurrence[] {
  const found: Occurrence[] = [];
  if (phrase.length === 0) return found;
  for (let i = 0; i < tokens.length; i++) {
    const end = matchesAt(tokens, phrase, i);
    if (end !== -1) found.push({ start: i, end });
  }
  return found;
}

/**
 * Every index at which one ولا-list item starting at `i` can end, within
 * [i, to): an optional أي, then a LIST_NOUNS word (with or without the
 * article) or a lexicon phrase headed by one, then intensifiers. Verbal
 * phrases are never items: "… ولا عايز أموت" and "… ولا بختنق" read as
 * "or I want to die" / "or I'm choking" as easily as "nor". Nor is any
 * phrase with a negator inside it ("مش قادر أتنفس", "نزيف مش بيقف").
 */
function itemEnds(tokens: string[], i: number, to: number): number[] {
  const ends: number[] = [];
  const s = tokens[i] === 'اي' ? i + 1 : i;
  const t = tokens[s];
  if (t === undefined || s >= to) return ends;
  const isNoun = (w: string) => LIST_NOUNS.has(w) || (w.startsWith('ال') && LIST_NOUNS.has(w.slice(2)));
  for (const { phraseTokens } of COMPILED) {
    for (const phrase of phraseTokens) {
      if (!isNoun(phrase[0] ?? '') || phrase.some(isNegatorToken)) continue;
      const e = matchesAt(tokens, phrase, s);
      if (e !== -1 && e <= to) ends.push(e);
    }
  }
  if (isNoun(t)) ends.push(s + 1);
  // No intensifier after an item: "ولا ضغط جامد" (nor *bad* pressure)
  // leaves mild pressure standing.
  return ends;
}

/** True when tokens[r, to) is only closers and (ولا item)* — nothing else. */
function tailIsDenialList(tokens: string[], r: number, to: number): boolean {
  while (r < to && CLOSERS.has(tokens[r] ?? '')) r++;
  if (r === to) return true;
  if (tokens[r] !== 'ولا') return false;
  return itemEnds(tokens, r + 1, to).some((e) => tailIsDenialList(tokens, e, to));
}

/**
 * Walking left from the ولا at `w`: every index just before the first
 * item of a well-formed "item ولا item ولا …" run, where the negator
 * that heads the list must end.
 */
function listHeads(tokens: string[], w: number, from: number): number[] {
  const heads: number[] = [];
  for (let s = w - 1; s >= from; s--) {
    if (!itemEnds(tokens, s, w).includes(w)) continue;
    if (tokens[s - 1] === 'ولا') heads.push(...listHeads(tokens, s - 1, from));
    else heads.push(s - 1);
  }
  return heads;
}

/** Strip one و/ف conjunction clitic ("ومفيش" → "مفيش"). */
function stripConjunction(token: string): string {
  return (token.startsWith('و') || token.startsWith('ف')) && token.length > 2
    ? token.slice(1)
    : token;
}

/** A single-token negator, tolerating the و/ف clitics ("ومفيش", "فمفيش"). */
function isNegatorToken(token: string): boolean {
  return NEGATORS.has(token) || NEGATORS.has(stripConjunction(token));
}

type Scan = { tokens: string[]; clause: number[]; questionClause: boolean[] };

/** Index range [from, to) of clause `c`. */
function clauseRange(scan: Scan, c: number): [number, number] {
  let from = scan.clause.indexOf(c);
  let to = from;
  while (to < scan.clause.length && scan.clause[to] === c) to++;
  if (from === -1) from = to = 0;
  return [from, to];
}

/**
 * Where does the negator that heads a denial start, walking left from
 * `j` (the token just before the fillers)? Returns the negator's first
 * index and whether it may head a ولا-list, or null when there is none.
 */
function negatorEndingAt(
  tokens: string[],
  j: number,
  from: number,
  fillers: number,
): { at: number; existential: boolean } | null {
  const t = tokens[j];
  if (t === undefined || j < from) return null;
  const bare = stripConjunction(t);
  // "لا يوجد" / "لا توجد" — the only reading of لا before يوجد.
  if ((t === 'يوجد' || t === 'توجد') && j - 1 >= from && stripConjunction(tokens[j - 1] ?? '') === 'لا') {
    return { at: j - 1, existential: true };
  }
  // "عمري ما" (never) — the only negating ما accepted.
  if (t === 'ما' && j - 1 >= from && tokens[j - 1] === 'عمري') return { at: j - 1, existential: false };
  if (!isNegatorToken(t)) return null;
  if (bare === 'مش' && fillers === 0) return null;
  // "مش أي ألم" is "not just any pain", which affirms it; "مش فيه ألم؟"
  // is a leading question. Egyptian denies existence with مفيش.
  if (bare === 'مش' && (tokens[j + 1] === 'اي' || tokens[j + 1] === 'فيه')) return null;
  // "ما عنديش" / "ما فيش" / "ما حسيتش" — ما is part of the circumfix, but
  // only when the negator lacks its own م: "ما مفيش" is a rhetorical ما.
  const circumfix = j - 1 >= from && tokens[j - 1] === 'ما';
  if (circumfix && bare.startsWith('م')) return null;
  const at = circumfix ? j - 1 : j;
  return { at, existential: EXISTENTIAL_NEGATORS.has(bare) };
}

/**
 * True when tokens[from, to) is a clean denial of *something* — used to
 * decide whether a later clause leaves an earlier denial standing
 * ("مفيش ألم في الصدر، ومفيش سخونية") or takes it back.
 */
function isClosingOrDenialClause(scan: Scan, from: number, to: number): boolean {
  const { tokens } = scan;
  // "مفيش ألم في صدري، ولا ضغط" — after a pause, ولا is "or rather".
  if (tokens[from] === 'ولا') return false;
  let i = from;
  while (i < to && LEAD_INS.has(tokens[i] ?? '')) i++;
  // A clause of lead-ins alone is closing only if it ends on a closing
  // word ("الحمد لله", "لا"). "… بس", "… لكن", "، أنا" with nothing after
  // are an unfinished retraction.
  if (i === to && !CLOSERS.has(tokens[to - 1] ?? '') && tokens[to - 1] !== 'والله') return false;
  if (tailIsDenialList(tokens, i, to)) return true; // "لا", "الحمد لله", "ولا سخونية"
  // An existential denial of listed items: "ومفيش سخونية", "معنديش أي كحة".
  if (!EXISTENTIAL_NEGATORS.has(stripConjunction(tokens[i] ?? ''))) return false;
  return itemEnds(tokens, i + 1, to).some((e) => tailIsDenialList(tokens, e, to));
}

/**
 * Is the occurrence at [start, end) a clean denial? See the block comment
 * at the top of this section for the shape and the reasons.
 */
function isCleanDenial(scan: Scan, occ: Occurrence, phrase: string[]): boolean {
  const { tokens, clause, questionClause } = scan;
  const c = clause[occ.start];
  if (c === undefined || clause[occ.end - 1] !== c) return false;
  if (questionClause[c]) return false;
  // A phrase negative in form is never denied: "لا مش قادر أتنفس",
  // "مفيش نزيف مش بيقف" (no bleeding that won't stop?).
  if (phrase.some(isNegatorToken)) return false;
  // A match that skipped an intensifier denies the *qualified* symptom:
  // "مفيش ألم شديد في الصدر" is no severe chest pain, not no chest pain.
  // Phrases whose lexicon entry carries the intensifier ("صداع مفاجئ
  // شديد") consume it as a phrase word, so their span is unchanged.
  if (occ.end - occ.start !== phrase.length) return false;
  // A lexicon phrase that carries its own qualifier ("نزيف مستمر", "خفقان
  // شديد", "ألم في منتصف الصدر") is never denied either: "no *continuous*
  // bleeding" says there is bleeding.
  if (phrase.some((w) => QUALIFIERS.has(w) || INTENSIFIERS.has(w))) return false;
  const [from, to] = clauseRange(scan, c);

  // ── right of the phrase: closers and a ولا-list of known items only
  if (!tailIsDenialList(tokens, occ.end, to)) return false;

  // ── left of the phrase: fillers then the negator, or a ولا-list whose
  // head is an existential negator ("مفيش كحة ولا ألم في الصدر")
  let j = occ.start - 1;
  let fillers = 0;
  while (j >= from && NEGATION_FILLERS.has(tokens[j] ?? '')) {
    fillers++;
    j--;
  }
  if (fillers > NEGATION_WINDOW) return false;
  const heads: Array<{ at: number; existential: boolean }> = [];
  if (tokens[j] === 'ولا' && fillers === 0) {
    // The phrase is the list's last item, so it must be one: "مفيش ألم في
    // الصدر ولا بختنق" is "or I'm choking" as easily as "nor".
    if (!itemEnds(tokens, occ.start, to).includes(occ.end)) return false;
    for (const h of listHeads(tokens, j, from)) {
      const head = negatorEndingAt(tokens, h, from, 1);
      if (head !== null && head.existential) heads.push(head);
    }
  } else {
    const head = negatorEndingAt(tokens, j, from, fillers);
    if (head !== null) heads.push(head);
  }
  const lead = heads.find((head) => leadInClean(tokens, head.at, from, phrase));
  if (lead === undefined) return false;

  // ── no earlier clause may frame this one as reported or hypothetical,
  // or hedge or time-limit it ("يمكن، مفيش …", "امبارح بالليل، عندي كحة،
  // ومفيش …")
  const prev = tokens[from - 1];
  if (prev !== undefined && inSet(FRAMING_TAILS, prev)) return false;
  for (let k = 0; k < from; k++) if (inSet(HEDGES, tokens[k] ?? '')) return false;
  // someone else's words, in an earlier clause or earlier in this one
  for (let k = 0; k < lead.at; k++) if (inSet(SPEECH_WORDS, tokens[k] ?? '')) return false;
  // ── every earlier clause must itself be readable from closed lists
  for (let c0 = 0; c0 < c; c0++) {
    if (!isPlainEarlierClause(scan, c0, phrase)) return false;
  }

  // ── nothing after may take it back, or turn it into a question
  for (let c2 = c + 1; c2 <= (clause[clause.length - 1] ?? c); c2++) {
    if (questionClause[c2]) return false;
    const [f2, t2] = clauseRange(scan, c2);
    if (!isClosingOrDenialClause(scan, f2, t2)) return false;
  }
  return true;
}

/**
 * Can a clause before a denial be read from closed lists? Only lead-ins
 * ("لا،", "الحمد لله،"), a plain statement of listed complaints ("عندي
 * كحة،"), or a denial of listed items ("مفيش سخونية،"). Anything else —
 * an episode that resolved ("رجعت طبيعي، ومفيش …"), a treatment ("خدت
 * البخاخة، ومفيش …"), a condition, a description the lexicon lacks, a
 * hope — may be what the denial depends on, so the denial escalates.
 */
function isPlainEarlierClause(scan: Scan, c0: number, phrase: string[]): boolean {
  if (scan.questionClause[c0]) return false;
  const { tokens } = scan;
  const [f, t] = clauseRange(scan, c0);
  let k = f;
  while (k < t && LEAD_INS.has(tokens[k] ?? '')) k++;
  if (k === t) return true;
  return plainStatement(tokens, k, t, phrase) || isClosingOrDenialClause(scan, f, t);
}

/**
 * Before the negator at `at`: every token back to the clause start must
 * be in LEAD_INS, a closed list. A و or ف on any other word does not
 * restart the clause ("ويمكن مفيش …" is "and maybe there's none").
 *
 * A negator carrying the clitic itself ("عندي كحة ومفيش …") may also
 * follow a plain statement of symptoms, and nothing else: LEAD_INS, then
 * an optional possessive ("عندي"), then complaints from the closed
 * STATEMENT_NOUNS list joined by و — see plainStatement. A time frame, a hedge or someone else's words
 * there ("من يومين ومفيش …", "مراتي بتقول كده ومفيش …") escalates.
 */
function leadInClean(tokens: string[], at: number, from: number, phrase: string[]): boolean {
  let k = from;
  while (k < at && LEAD_INS.has(tokens[k] ?? '')) k++;
  if (k === at) return true;
  const t0 = tokens[at] ?? '';
  return stripConjunction(t0) !== t0 && plainStatement(tokens, k, at, phrase);
}

/** Possessives that may open a plain statement before a و-negator. */
const POSSESSIVES = new Set(['عندي', 'عنده', 'عندها', 'فيه']);

/**
 * Complaints that may be stated before a و-negator ("عندي كحة ومفيش ألم في
 * الصدر"). A closed list of symptoms that are not part of any red flag, so
 * stating one says nothing about the denied phrase. Deliberately absent:
 * every noun that is itself half a red flag or points at one — ألم، وجع،
 * ضغط، ضيق، صعوبه، نغزه، دم، نزيف، ورم، تورم، ضعف، تنميل، هبوط، دوخه،
 * دقات، افكار، مغص، صداع، ترجيع — the chest descriptors حرقان، حموضه
 * and تعب ("تعب في القلب"), and the placeholder حاجه. After those,
 * "ومفيش …" may deny only the textbook phrase while the patient has just
 * reported the symptom ("عندي ضغط جامد ومفيش ألم في الصدر"), so it escalates.
 */
const STATEMENT_NOUNS = new Set([
  'كحه', 'سعال', 'سخونيه', 'سخونه', 'حراره', 'حمي', 'رشح', 'زكام', 'برد', 'عطس',
  'بلغم', 'اسهال', 'امساك', 'حكه', 'غثيان', 'ارهاق',
]);

/**
 * True when tokens[i, to) is "[possessive] noun [intensifier…] (وnoun
 * [intensifier…])*" with every noun in STATEMENT_NOUNS (with or without the
 * article) and none of them a word of the denied phrase: "عندي كحة جامدة
 * وسخونية". Every slot is a closed list.
 */
function plainStatement(tokens: string[], i: number, to: number, phrase: string[]): boolean {
  if (POSSESSIVES.has(tokens[i] ?? '')) i++;
  if (i >= to) return false;
  const noun = (w: string) => {
    const bare = w.startsWith('ال') ? w.slice(2) : w;
    return STATEMENT_NOUNS.has(bare) && !phrase.includes(bare) && !phrase.includes(w);
  };
  for (let first = true; i < to; first = false) {
    const t = tokens[i] ?? '';
    const bare = stripConjunction(t);
    if (!first && bare === t) return false; // later items carry the و
    if (!noun(first ? t : bare)) return false;
    i++;
    while (i < to && INTENSIFIERS.has(tokens[i] ?? '') && !CLOSERS.has(tokens[i] ?? '')) i++;
  }
  return true;
}

/**
 * Scan free text for red flags. Returns every rule that matched, each
 * flagged as negated or not. At most one hit per rule; the rule is negated
 * only if every occurrence of every one of its phrases is a clean denial.
 *
 * `rules` exists for `npm run recall:sweep`, which re-measures recall
 * against a reduced lexicon. The app never passes it. ولا-list items are
 * always read against the full lexicon.
 */
export function scanRedFlags(text: string, rules?: RedFlagRule[]): RedFlagHit[] {
  const scan = tokenizeClauses(text);
  if (scan.tokens.length === 0) return [];

  const compiled = rules === undefined ? COMPILED : compile(rules);
  const hits: RedFlagHit[] = [];
  for (const { rule, phraseTokens } of compiled) {
    let first: string[] | null = null;
    let affirmed: string[] | null = null;
    for (const phrase of phraseTokens) {
      for (const occ of findPhrase(scan.tokens, phrase)) {
        first ??= phrase;
        if (!isCleanDenial(scan, occ, phrase)) {
          affirmed = phrase;
          break;
        }
      }
      if (affirmed !== null) break;
    }
    if (first === null) continue;
    hits.push({
      ruleId: rule.id,
      category: rule.category,
      severity: rule.severity,
      labelAr: rule.labelAr,
      labelEn: rule.labelEn,
      matchedPhrase: (affirmed ?? first).join(' '),
      negated: affirmed === null,
    });
  }
  return hits;
}

/** Only the hits that require escalation (matched and not negated). */
export function detectEscalations(text: string): RedFlagHit[] {
  return scanRedFlags(text).filter((h) => !h.negated);
}

/** Highest severity among escalating hits, or null when none. */
export function escalationLevel(hits: RedFlagHit[]): RedFlagSeverity | null {
  const active = hits.filter((h) => !h.negated);
  if (active.length === 0) return null;
  return active.some((h) => h.severity === 'emergency') ? 'emergency' : 'urgent';
}
